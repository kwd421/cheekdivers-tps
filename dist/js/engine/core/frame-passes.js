import * as THREE from "three";
import { BloomPipeline } from "./bloom-pipeline.js";
import { PostAntialias } from "./post-antialias.js";

// The main view's passes, their order and their targets, in one place
// (RenderSystem.renderPreparedScene draws through draw()).
// With SMAA on (graphics option; a canvas without MSAA), the main scene is
// drawn once into the frame target (colour + depth-stencil textures, drawn
// with the canvas's programs: screenPrograms, tools/three-webgl.mjs), and
// every later pass only reads it:
//   a. the scene into the frame target;
//   b. bloom (option): anime daylight reads the finished colour. FX layer
//      lights use the frame target's depth, adding their blur to its colour;
//   c. out to the canvas through SMAA (every pixel written).
// Otherwise (SMAA off, an MSAA canvas, another scene or target) the scene is
// drawn straight where it was asked; bloom then copies the canvas depth for
// its effect pass only when effects were drawn. Daylight copies the colour
// in the same blit when active (BloomPipeline.render). Bloom
// alone does not take the frame target: whether effects glow is known only
// after the scene draw, and without SMAA every frame would pay a full-screen
// copy out.
// Screen-size buffers are held only while their option is on: turning one off
// in a raid gives them back (1x1, on the next main draw); turning it on or a
// path change (SMAA off with bloom on needs bloom's canvas depth copy) sizes
// and allocates them in that frame. A new canvas size does too for the frame
// target and SMAA's, which every frame draws; bloom's follow at the next
// glowing effect (BloomPipeline.hold). With an option on at
// load, warm allocates its buffers. Only GPU storage changes in a raid;
// objects and programs are made and linked by warm.
export class FramePasses {
  // render: the RenderSystem (renderer, scene, canvasMsaa, bloomEnabled(),
  // postAntialias()).
  constructor(render) {
    this.render = render;
    this.renderer = render.renderer;
    const target = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: true, stencilBuffer: true });
    // The main scene's programs, fog and clear colour as for the canvas.
    target.screenPrograms = true;
    // The main scene uses the stencil (presentation passes, outlines).
    target.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedInt248Type);
    target.depthTexture.format = THREE.DepthStencilFormat;
    // Pass name in the profilers (light-gpu-timer.js, render-probe.js).
    target.texture.name = "본 화면";
    this.target = target;
    this.bloom = null;
    this.antialias = null;
    this.size = new THREE.Vector2();
    this.box = new THREE.Vector4();
  }
  bloomPipeline() { return (this.bloom ||= new BloomPipeline(this.renderer)); }
  smaa() { return (this.antialias ||= new PostAntialias(this.renderer)); }
  // Draw `scene` (prepared by renderPreparedScene) with this frame's passes.
  draw(scene, camera) {
    const render = this.render, r = this.renderer, main = scene === render.scene;
    const bloom = main && Boolean(render.bloomEnabled());
    const toCanvas = main && r.getRenderTarget() === null;
    const smaa = toCanvas && !render.canvasMsaa && Boolean(render.postAntialias?.());
    if (toCanvas) this.release(bloom, smaa);
    if (!smaa) {
      if (bloom) this.bloomPipeline().render(scene, camera);
      else r.render(scene, camera);
      return;
    }
    const target = this.fit();
    r.setRenderTarget(target);
    try {
      r.render(scene, camera);
      if (bloom) this.bloomPipeline().over(scene, camera, target);
    } finally {
      r.setRenderTarget(null);
    }
    this.smaa().present(target);
  }
  // Screen-size buffers of options now off back to 1x1 (a width check a frame).
  release(bloom, smaa) {
    if (!smaa && this.target.width !== 1) {
      this.target.setSize(1, 1);
      this.antialias?.setSize(1, 1);
    }
    if (!bloom) this.bloom?.release();
  }
  // The frame target at the drawing buffer's size, with the viewport and
  // scissor three gives the canvas (setRenderTarget(null): CSS pixels times
  // the pixel ratio, floored).
  fit() {
    const r = this.renderer, target = this.target, size = r.getDrawingBufferSize(this.size), ratio = r.getPixelRatio();
    if (target.width !== size.x || target.height !== size.y) target.setSize(size.x, size.y);
    target.viewport.copy(r.getViewport(this.box)).multiplyScalar(ratio).floor();
    target.scissor.copy(r.getScissor(this.box)).multiplyScalar(ratio).floor();
    target.scissorTest = r.getScissorTest();
    return target;
  }
  // Before a raid (view/core/raid-render-warmup.js): SMAA's lookup pictures.
  async ready() {
    if (!this.render.canvasMsaa) await this.smaa().ready();
  }
  // Under the loading screen: every pass's objects made and programs linked
  // (BloomPipeline.warm: the effect pass, the blur chain and its addition;
  // PostAntialias.warm: SMAA's edges, weights and blend), so turning an
  // option on in a raid makes and links nothing. Buffers are sized to the
  // canvas and allocated only for options on: the frame target and SMAA's
  // with SMAA on (else 1x1); bloom's (glow, blur chain, and the canvas depth
  // copy on the canvas path: SMAA off or an MSAA canvas) with bloom on (else
  // 1x1). On an MSAA canvas only bloom's.
  warm(scene, camera) {
    const render = this.render, r = this.renderer, canvas = r.getDrawingBufferSize(this.size);
    const bloom = Boolean(render.bloomEnabled?.()), smaa = !render.canvasMsaa && Boolean(render.postAntialias?.());
    if (bloom) this.bloomPipeline().hold(canvas.x, canvas.y, !smaa);
    if (render.canvasMsaa) {
      this.bloomPipeline().warm(scene, camera);
      return;
    }
    const target = this.target, size = smaa ? canvas : canvas.set(1, 1);
    if (target.width !== size.x || target.height !== size.y) target.setSize(size.x, size.y);
    r.initRenderTarget(target);
    this.bloomPipeline().warm(scene, camera, target.depthTexture);
    this.smaa().warm(target.texture, size);
  }
}
