# Reusable rendering-device resources for either an isolated replay
# or the native camera. There is no submit, sync or readback here.
extends RefCounted
const Data := preload("data.gd")
const FORMATS := {
	"rgba8": RenderingDevice.DATA_FORMAT_R8G8B8A8_UNORM,
	"r16f": RenderingDevice.DATA_FORMAT_R16_SFLOAT,
	"rg16f": RenderingDevice.DATA_FORMAT_R16G16_SFLOAT,
	"rgba16f": RenderingDevice.DATA_FORMAT_R16G16B16A16_SFLOAT,
}
var gpu: RenderingDevice
var allocated: Array[RID] = []
var textures: Dictionary = {}
var samplers: Dictionary = {}
var programs: Array = []
var camera_buffer: RID
var vertices: Array[RID] = []
var vertex_count := 0

func _init(device: RenderingDevice) -> void:
	gpu = device

func own(rid: RID) -> RID:
	allocated.append(rid)
	return rid

func make_texture(key: String, spec: Dictionary, upload: bool) -> void:
	var format := RDTextureFormat.new()
	format.width = int(spec.width)
	format.height = int(spec.height)
	format.format = FORMATS[spec.format]
	format.mipmaps = int(spec.get("levels", 1))
	format.usage_bits = RenderingDevice.TEXTURE_USAGE_SAMPLING_BIT
	var data: Array[PackedByteArray] = []
	if upload:
		data.append(Data.read(spec.file))
	else:
		format.usage_bits |= RenderingDevice.TEXTURE_USAGE_COLOR_ATTACHMENT_BIT | RenderingDevice.TEXTURE_USAGE_CAN_COPY_FROM_BIT
	textures[key] = own(gpu.texture_create(format, RDTextureView.new(), data))
	_sampler(key, format.mipmaps, spec.get("repeat", false))

func link(key: String, spec: Dictionary, handle: RID) -> void:
	textures[key] = RenderingServer.texture_get_rd_texture(handle)
	_sampler(key, int(spec.levels), spec.repeat)

func _sampler(key: String, levels: int, wrap: bool) -> void:
	var state := RDSamplerState.new()
	state.mag_filter = RenderingDevice.SAMPLER_FILTER_LINEAR
	state.min_filter = RenderingDevice.SAMPLER_FILTER_LINEAR
	state.mip_filter = RenderingDevice.SAMPLER_FILTER_LINEAR
	state.max_lod = levels - 1
	state.repeat_u = RenderingDevice.SAMPLER_REPEAT_MODE_REPEAT if wrap else RenderingDevice.SAMPLER_REPEAT_MODE_CLAMP_TO_EDGE
	state.repeat_v = state.repeat_u
	samplers[key] = own(gpu.sampler_create(state))

# Unroll the demonstration's two triangles once. Larger strips can
# instead share an index buffer between their bank and layer draws.
func channel(positions: PackedVector3Array, uv: PackedVector2Array) -> void:
	camera_buffer = own(gpu.uniform_buffer_create(128))
	vertex_count = positions.size()
	for attr in [positions.to_byte_array(), uv.to_byte_array()]:
		vertices.append(own(gpu.vertex_buffer_create(attr.size(), attr)))

func _strip(desc: Dictionary) -> Dictionary:
	var attributes: Array[RDVertexAttribute] = []
	var buffers: Array[RID] = []
	for i in desc.attributes.size():
		var attr := RDVertexAttribute.new()
		attr.location = i
		attr.format = RenderingDevice.DATA_FORMAT_R32G32B32_SFLOAT if i == 0 else RenderingDevice.DATA_FORMAT_R32G32_SFLOAT
		attr.stride = 12 if i == 0 else 8
		attributes.append(attr)
		buffers.append(vertices[i])
	var layout := gpu.vertex_format_create(attributes)
	return {"format": layout, "handle": own(gpu.vertex_array_create(vertex_count, layout, buffers))}

func build(desc: Dictionary, strip := false) -> bool:
	var src := RDShaderSource.new()
	var source := "mesh/device/" if strip else "probe/device/"
	src.source_vertex = Data.text(source + (desc.name if strip else "full") + ".vert")
	src.source_fragment = Data.text(source + desc.name + ".frag")
	var spv := gpu.shader_compile_spirv_from_source(src)
	if not spv.compile_error_vertex.is_empty() or not spv.compile_error_fragment.is_empty():
		push_error(desc.name, spv.compile_error_vertex, spv.compile_error_fragment)
		return false
	var shader := own(gpu.shader_create_from_spirv(spv, desc.name))
	var attachments: Array[RID] = []
	var colors: Array[RDPipelineColorBlendStateAttachment] = []
	var clear := PackedColorArray()
	for key in desc.targets:
		var texture := {"width": desc.size[0], "height": desc.size[1], "format": desc.outputs[key]}
		make_texture(key, texture, false)
		attachments.append(textures[key])
		colors.append(RDPipelineColorBlendStateAttachment.new())
		clear.append(Color(0,0,0,0))
	var framebuffer := own(gpu.framebuffer_create(attachments))
	var blend := RDPipelineColorBlendState.new()
	blend.attachments = colors
	var geometry := _strip(desc) if strip else {"format": RenderingDevice.INVALID_ID}
	var pipe := own(gpu.render_pipeline_create(shader, gpu.framebuffer_get_format(framebuffer),
		geometry.format, RenderingDevice.RENDER_PRIMITIVE_TRIANGLES, RDPipelineRasterizationState.new(),
		RDPipelineMultisampleState.new(), RDPipelineDepthStencilState.new(), blend))
	if not pipe.is_valid() or not framebuffer.is_valid() or not shader.is_valid():
		return false
	var prog := {"pass": desc, "framebuffer": framebuffer, "clear": clear, "pipe": pipe, "shader": shader}
	if strip:
		prog.vertex_array = geometry.handle
		prog.camera = own(gpu.uniform_set_create([_block(camera_buffer)], shader, 1))
	programs.append(prog)
	return _bind(prog)

static func parameters(desc: Dictionary, values: Dictionary) -> PackedByteArray:
	var data := PackedByteArray()
	data.resize(int(desc.bytes))
	data.fill(0)
	for key in desc.uniforms:
		var spec: Dictionary = desc.uniforms[key]
		var value = desc.size if key == "targetSize" else values[key]
		if spec.type in ["bool", "int"]:
			data.encode_s32(int(spec.offset), int(value))
		elif spec.type == "float":
			data.encode_float(int(spec.offset), float(value))
		elif value is PackedVector4Array:
			for i in value.size():
				for j in 4:
					data.encode_float(int(spec.offset) + 16*i + 4*j, value[i][j])
		else:
			for i in value.size():
				data.encode_float(int(spec.offset) + 4*i, value[i])
	return data

func _block(buffer: RID) -> RDUniform:
	var block := RDUniform.new()
	block.uniform_type = RenderingDevice.UNIFORM_TYPE_UNIFORM_BUFFER
	block.binding = 0
	block.add_id(buffer)
	return block

func _bind(prog: Dictionary) -> bool:
	var desc: Dictionary = prog.pass
	prog.buffer = own(gpu.uniform_buffer_create(int(desc.bytes)))
	var uniforms: Array[RDUniform] = [_block(prog.buffer)]
	for key in desc.samplers:
		var spec: Dictionary = desc.samplers[key]
		var item := RDUniform.new()
		item.uniform_type = RenderingDevice.UNIFORM_TYPE_SAMPLER_WITH_TEXTURE
		item.binding = int(spec.binding)
		item.add_id(samplers[spec.source])
		item.add_id(textures[spec.source])
		uniforms.append(item)
	prog.bindings = own(gpu.uniform_set_create(uniforms, prog.shader, 0))
	return prog.bindings.is_valid()

func draw(prog: Dictionary, data: PackedByteArray) -> void:
	gpu.buffer_update(prog.buffer, 0, data.size(), data)
	var cmd := gpu.draw_list_begin(prog.framebuffer, RenderingDevice.DRAW_CLEAR_COLOR_ALL, prog.clear)
	gpu.draw_list_bind_render_pipeline(cmd, prog.pipe)
	gpu.draw_list_bind_uniform_set(cmd, prog.bindings, 0)
	if prog.has("vertex_array"):
		gpu.draw_list_bind_uniform_set(cmd, prog.camera, 1)
		gpu.draw_list_bind_vertex_array(cmd, prog.vertex_array)
		gpu.draw_list_draw(cmd, false, 1)
	else:
		gpu.draw_list_draw(cmd, false, 1, 3)
	gpu.draw_list_end()

func dispose() -> void:
	allocated.reverse()
	for rid in allocated:
		if rid.is_valid():
			gpu.free_rid(rid)
	allocated.clear()
	textures.clear()
	samplers.clear()
	programs.clear()
