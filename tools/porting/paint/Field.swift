// Build and run through metal.mjs. One draw per material group, including
// all instances. Save one reference image per camera.
import CoreGraphics
import Foundation
import ImageIO
import Metal

struct Texture: Decodable {
    let file, format: String
    let width, height, levels: Int
    let `repeat`: Bool
}
struct Sampler: Decodable { let binding: Int, source: String }
struct Vertex: Decodable { let samplers: [String:Sampler] }
struct Shader: Decodable { let vertex: Vertex, samplers: [String:Sampler], outputs: [String:String] }
struct Kit: Decodable { let mesh: [String:Shader], textures: [String:Texture], size: [Int] }
struct Shape: Decodable {
    let name: String, widths: [Int], count: Int, targets: [String], size: [Int]
    let offscreen: Bool, locations: [[Float]]?
}

let files = URL(fileURLWithPath: CommandLine.arguments[1])
let output = URL(fileURLWithPath: CommandLine.arguments[2])
func load(_ name: String) throws -> Data {
    try Data(contentsOf: URL(fileURLWithPath: name))
}
let kit = try JSONDecoder().decode(Kit.self, from: Data(contentsOf: files.appendingPathComponent("paint.json")))
let shapes = try JSONDecoder().decode([Shape].self, from: load("scene.json"))
guard let device = MTLCreateSystemDefaultDevice(), let queue = device.makeCommandQueue() else {
    fatalError("A Metal device is required")
}
print("Metal", device.name)
let library = try device.makeLibrary(URL: URL(fileURLWithPath: "field.metallib"))
var textures: [String:MTLTexture] = [:], states: [String:MTLSamplerState] = [:]
let formats: [String:MTLPixelFormat] = [
    "rgba16f": .rgba16Float, "rg16f": .rg16Float, "r16f": .r16Float, "rgba8": .rgba8Unorm
]

@discardableResult
func texture(_ name: String, _ size: [Int], _ format: MTLPixelFormat, _ source: Texture? = nil) -> MTLTexture {
    let levels = source?.levels ?? 1
    let descriptor = MTLTextureDescriptor.texture2DDescriptor(pixelFormat: format, width: size[0],
        height: size[1], mipmapped: levels > 1)
    descriptor.mipmapLevelCount = levels
    descriptor.usage = source == nil ? [.renderTarget, .shaderRead] : [.shaderRead]
    descriptor.storageMode = .shared
    let texture = device.makeTexture(descriptor: descriptor)!
    texture.label = name
    textures[name] = texture
    let sampler = MTLSamplerDescriptor()
    sampler.sAddressMode = source?.repeat == true ? .repeat : .clampToEdge
    sampler.tAddressMode = sampler.sAddressMode
    sampler.minFilter = .linear
    sampler.magFilter = .linear
    sampler.mipFilter = levels > 1 ? .linear : .notMipmapped
    sampler.lodMaxClamp = Float(levels - 1)
    states[name] = device.makeSamplerState(descriptor: sampler)!
    return texture
}

for (name,spec) in kit.textures {
    var w = spec.width, h = spec.height, offset = 0
    let t = texture(name, [w,h], formats[spec.format]!, spec)
    let bytes = try Data(contentsOf: files.appendingPathComponent(spec.file))
    bytes.withUnsafeBytes { p in
        for mip in 0..<spec.levels {
            let row = w * (spec.format == "rgba16f" ? 8 : spec.format == "r16f" ? 2 : 4)
            precondition(offset + row*h <= p.count)
            t.replace(region: MTLRegionMake2D(0,0,w,h), mipmapLevel: mip,
                withBytes: p.baseAddress! + offset, bytesPerRow: row)
            offset += row*h
            w = max(1,w>>1)
            h = max(1,h>>1)
        }
        precondition(offset == p.count)
    }
}

let result = texture("result", kit.size, .rgba8Unorm)
let depth = texture("depth", kit.size, .depth32Float)
func buffer(_ file: String) throws -> MTLBuffer {
    let data = try load(file)
    return data.withUnsafeBytes {
        device.makeBuffer(bytes: $0.baseAddress!, length: $0.count, options: .storageModeShared)!
    }
}

func pipeline(_ shape: Shape) throws -> MTLRenderPipelineState {
    let name = shape.name
    let pipe = MTLRenderPipelineDescriptor()
    pipe.label = name
    pipe.vertexFunction = library.makeFunction(name: "paint_\(name)_vert")!
    pipe.fragmentFunction = library.makeFunction(name: "paint_\(name)_frag")!
    let attr = MTLVertexDescriptor()
    var offset = 0
    for (i,n) in shape.widths.enumerated() {
        let a = attr.attributes[i]!
        a.bufferIndex = 1
        a.format = [MTLVertexFormat.invalid,.float,.float2,.float3,.float4][n]
        a.offset = offset
        offset += n*4
    }
    attr.layouts[1].stride = offset
    if shape.locations != nil {
        for i in 0..<4 {
            let column = attr.attributes[shape.widths.count+i]!
            column.bufferIndex = 2
            column.format = .float4
            column.offset = 16*i
        }
        attr.layouts[2].stride = 64
        attr.layouts[2].stepFunction = .perInstance
        attr.layouts[2].stepRate = 1
    }
    pipe.vertexDescriptor = attr
    if shape.offscreen {
        for (i,key) in shape.targets.enumerated() {
            let format = formats[kit.mesh[name]!.outputs[key]!]!
            texture(key, shape.size, format)
            pipe.colorAttachments[i].pixelFormat = format
        }
    } else {
        let a = pipe.colorAttachments[0]!
        a.pixelFormat = result.pixelFormat
        if name == "water" {
            a.isBlendingEnabled = true
            a.sourceRGBBlendFactor = .sourceAlpha
            a.destinationRGBBlendFactor = .oneMinusSourceAlpha
            a.sourceAlphaBlendFactor = .one
            a.destinationAlphaBlendFactor = .oneMinusSourceAlpha
        }
        pipe.depthAttachmentPixelFormat = depth.pixelFormat
    }
    return try device.makeRenderPipelineState(descriptor: pipe)
}

let test = MTLDepthStencilDescriptor()
test.depthCompareFunction = .lessEqual
test.isDepthWriteEnabled = true
let depthWrite = device.makeDepthStencilState(descriptor: test)!
test.isDepthWriteEnabled = false
let depthRead = device.makeDepthStencilState(descriptor: test)!
var pipelines: [String:MTLRenderPipelineState] = [:]
let geometry = try shapes.enumerated().map { i,shape in
    if pipelines[shape.name] == nil { pipelines[shape.name] = try pipeline(shape) }
    var stream: MTLBuffer?
    if let transforms = shape.locations {
        precondition(!transforms.isEmpty && transforms.allSatisfy { $0.count == 16 })
        stream = transforms.flatMap { $0 }.withUnsafeBytes {
            device.makeBuffer(bytes: $0.baseAddress!, length: $0.count, options: .storageModeShared)!
        }
    }
    return try (buffer("\(i).vertices"),buffer("\(i).indices"),stream)
}

func render(_ encoder: MTLRenderCommandEncoder, _ i: Int, _ frame: String) throws {
    let shape = shapes[i], name = shape.name, shader = kit.mesh[name]!
    let file = name + "-" + frame
    encoder.setRenderPipelineState(pipelines[name]!)
    if !shape.offscreen { encoder.setDepthStencilState(["sky","water"].contains(name) ? depthRead : depthWrite) }
    for (_,slot) in shader.vertex.samplers {
        encoder.setVertexTexture(textures[slot.source]!, index: slot.binding)
        encoder.setVertexSamplerState(states[slot.source]!, index: slot.binding)
    }
    for (_,slot) in shader.samplers {
        encoder.setFragmentTexture(textures[slot.source]!, index: slot.binding)
        encoder.setFragmentSamplerState(states[slot.source]!, index: slot.binding)
    }
    let (vertex,indices,stream) = geometry[i]
    encoder.setVertexBuffer(vertex, offset: 0, index: 1)
    if let stream { encoder.setVertexBuffer(stream, offset: 0, index: 2) }
    encoder.setFragmentBuffer(try buffer(file+".frag"), offset: 0, index: 0)
    encoder.setVertexBuffer(try buffer(file+".vert"), offset: 0, index: 0)
    encoder.drawIndexedPrimitives(type: .triangle, indexCount: shape.count, indexType: .uint32,
        indexBuffer: indices, indexBufferOffset: 0, instanceCount: shape.locations?.count ?? 1)
}

func save(_ frame: String) {
    // Intermediates share the bottom-up row order. Flip once for PNG.
    let w = result.width, h = result.height, stride = w*4
    var raw = Data(count: stride*h)
    raw.withUnsafeMutableBytes {
        result.getBytes($0.baseAddress!, bytesPerRow: stride, from: MTLRegionMake2D(0,0,w,h), mipmapLevel: 0)
    }
    var pixels = Data(capacity: stride*h)
    for y in (0..<h).reversed() { pixels.append(raw[(y*stride)..<((y+1)*stride)]) }
    let image = CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: stride,
        space: CGColorSpace(name: CGColorSpace.sRGB)!,
        bitmapInfo: CGBitmapInfo(rawValue: CGImageAlphaInfo.noneSkipLast.rawValue),
        provider: CGDataProvider(data: pixels as CFData)!, decode: nil, shouldInterpolate: false, intent: .defaultIntent)!
    let url = output.appendingPathComponent(frame+".png")
    let dest = CGImageDestinationCreateWithURL(url as CFURL, "public.png" as CFString, 1, nil)!
    CGImageDestinationAddImage(dest, image, nil)
    if !CGImageDestinationFinalize(dest) { fatalError("Cannot save \(url.path)") }
    print(frame,w,h)
}

let captures = shapes.indices.filter { shapes[$0].offscreen }.map { [$0] }
let main = shapes.indices.filter { !shapes[$0].offscreen }
for frame in ["noon","wade","sunset","direct"] {
    let commands = queue.makeCommandBuffer()!
    for group in frame == "direct" ? [main] : captures + [main] {
        let pass = MTLRenderPassDescriptor()
        let spec = shapes[group[0]]
        let targets = spec.offscreen ? spec.targets : ["result"]
        for (i,key) in targets.enumerated() {
            let c = pass.colorAttachments[i]!
            c.texture = textures[key]!
            c.loadAction = .clear
            c.storeAction = .store
            c.clearColor = MTLClearColorMake(0,0,0,0)
        }
        if !spec.offscreen {
            pass.depthAttachment.texture = depth
            pass.depthAttachment.loadAction = .clear
            pass.depthAttachment.storeAction = .dontCare
            pass.depthAttachment.clearDepth = 1
        }
        let encoder = commands.makeRenderCommandEncoder(descriptor: pass)!
        for i in group { try render(encoder,i,frame) }
        encoder.endEncoding()
    }
    commands.commit()
    commands.waitUntilCompleted()
    if let error = commands.error { throw error }
    save(frame)
}
