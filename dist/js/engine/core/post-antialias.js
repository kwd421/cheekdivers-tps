import * as THREE from "three";
import { SMAAPass } from "three/addons/postprocessing/SMAAPass.js";

// SMAA out of the frame (graphics option, docs/antialias.md): the frame
// target's colour (frame-passes.js; bloom included) goes to the canvas
// through SMAA (edges, weights, blend), read as it is, no copy. Switches
// live; only on a canvas without MSAA (a multisampled one needs none). The
// frame holds the final display colours (tone-mapped, sRGB): read and
// written as they are, as the shaders were made for.

export class PostAntialias {
  constructor(renderer) {
    this.renderer = renderer;
    this.smaa = new SMAAPass();
    const { _edgesRT: edges, _weightsRT: weights } = this.smaa;
    // Edges and weights fit in 8 bits (SMAA's reference formats): half the
    // memory traffic of three's half-float targets on the 780M.
    for (const target of [edges, weights]) target.texture.type = THREE.UnsignedByteType;
    // SMAA stores a horizontal and a vertical edge. The weight pass
    // samples only RG. Keep all four directional weights in its own RGBA.
    edges.texture.format = THREE.RGFormat;
    // Work only where there are edges: the edge pass marks its pixels in a
    // stencil both targets share, the weight pass runs on marked pixels only;
    // unmarked pixels keep no weight, and the blend writes them as the frame
    // has them (SMAA's own blend: no weight, the colour as it is).
    const stencil = new THREE.DepthTexture(1, 1, THREE.UnsignedInt248Type);
    stencil.format = THREE.DepthStencilFormat;
    for (const target of [edges, weights]) Object.assign(target, { depthBuffer: true, stencilBuffer: true, depthTexture: stencil });
    // Full-screen passes: no depth (the stencil target has one, never cleared).
    for (const material of [this.smaa._materialEdges, this.smaa._materialWeights, this.smaa._materialBlend])
      Object.assign(material, { depthTest: false, depthWrite: false });
    Object.assign(this.smaa._materialEdges, { stencilWrite: true, stencilRef: 1,
      stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp });
    Object.assign(this.smaa._materialWeights, { stencilWrite: true, stencilRef: 1, stencilWriteMask: 0,
      stencilFunc: THREE.EqualStencilFunc });
    // The blend writes every pixel of the canvas (it starts empty).
    this.blend = this.smaa._materialBlend;
    this.width = this.height = 0;
    this.size = new THREE.Vector2();
    this.clearColor = new THREE.Color();
  }
  setSize(width, height) {
    if (this.width === width && this.height === height) return;
    this.width = width;
    this.height = height;
    this.smaa.setSize(width, height);
  }
  // The frame target (frame-passes.js) out to the canvas through SMAA.
  present(frame) {
    const r = this.renderer, autoClear = r.autoClear;
    this.setSize(frame.width, frame.height);
    r.autoClear = false;
    try {
      this.pass(frame.texture, this.blend, null);
    } finally {
      r.setRenderTarget(null);
      r.autoClear = autoClear;
    }
  }
  // SMAAPass.render without its clears and with the stencil cleared each
  // frame: `source` through edges and weights, then `blend` into `target`.
  pass(source, blend, target) {
    const r = this.renderer, S = this.smaa, quad = S._fsQuad;
    const clearColor = r.getClearColor(this.clearColor), clearAlpha = r.getClearAlpha();
    S._uniformsEdges.tDiffuse.value = source;
    S._uniformsBlend.tColor.value = source;
    r.setClearColor(0x000000, 0); // no edge, no weight (the game's clear is opaque)
    try {
      quad.material = S._materialEdges;
      r.setRenderTarget(S._edgesRT); r.clear(true, false, true); quad.render(r);
      quad.material = S._materialWeights;
      r.setRenderTarget(S._weightsRT); r.clear(true, false, false); quad.render(r);
    } finally { r.setClearColor(clearColor, clearAlpha); }
    quad.material = blend;
    r.setRenderTarget(target); quad.render(r);
  }
  // SMAA's two lookup pictures decode asynchronously: awaited and uploaded
  // before the raid (view/core/raid-render-warmup.js), not in its first frame.
  async ready() {
    const r = this.renderer;
    if (this.uploaded) return;
    for (const texture of [this.smaa._areaTexture, this.smaa._searchTexture]) {
      await texture.image.decode();
      texture.image.onload = null; // SMAAPass's own late needsUpdate would upload it again
      texture.needsUpdate = true;
      r.initTexture(texture);
    }
    this.uploaded = true;
  }
  // Under the loading screen (frame-passes.js warm): the targets at `size`
  // (the canvas's with SMAA on, else 1x1) and the three passes drawn once, so
  // their programs are linked and the first SMAA frame (or turning the option
  // on in a raid) makes and links none. The blend program is the canvas's
  // (screenPrograms: tone mapping and colour space keyed as for the canvas,
  // tools/three-webgl.mjs), though drawn into a scratch target.
  // source: an initialised texture of the frame (the frame target's colour).
  warm(source, size) {
    const r = this.renderer, target = r.getRenderTarget(), autoClear = r.autoClear;
    this.setSize(size.x, size.y);
    for (const t of [this.smaa._edgesRT, this.smaa._weightsRT]) r.initRenderTarget(t);
    const scratch = this.scratch ||= Object.assign(new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false }), { screenPrograms: true });
    r.autoClear = false;
    try {
      this.pass(source, this.blend, scratch);
    } finally {
      r.setRenderTarget(target);
      r.autoClear = autoClear;
    }
  }
}
