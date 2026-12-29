import * as THREE from "three";
import { SHADER_BASICS } from "../../engine/render/shader-basics.js";
import { captureViewport, viewportPoint } from "../../engine/lib/geometry/viewport.js";
import { defineRuntimeWarmup } from "../core/raid-render-warmup.js";
import { acquireRuntimeObject, defineRuntimeObject, releaseRuntimeObject } from "../core/runtime-objects.js";

// Pseudo-fluid dissolve (after Niagara's 2D "fluid dissolve"): the object is
// drawn live into a padded screen-space window each frame; behind a noisy front
// sweeping along `direction`, its pixels stop following the object and are
// carried off by a curl-noise velocity field (backward advection), thinning out.
const SIZE = 256;
// Window around the object's screen rect: room for the fluid to travel.
const PAD = 2.6;
// Share of the duration the front takes to cross; the rest lets the fluid fade.
const SWEEP = 0.65;
const EMPTY = [];
const DEFAULT_DIRECTION = [0, 1];
// Clip space of the view through the engine's screen definition (lib/geometry/viewport.js).
const frame = {}, clip = {};
function atDepth(point, x, y, depth, view) {
  // NDC (x, y) on the near plane in the camera's own space.
  point.set(x, y, 0).applyMatrix4(view.projectionMatrixInverse);
  if (view.isPerspectiveCamera) point.multiplyScalar(depth / point.z);
  else point.z = depth;
  return point.applyMatrix4(view.matrixWorld);
}

const vertexShader = `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;
const fragmentShader = `${SHADER_BASICS}
  uniform sampler2D previous, live;
  uniform vec2 direction, extent, center;
  uniform float dt, time, progress, before, fade, span;
  uniform bool display;
  varying vec2 vUv;
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p), u = f * f * (3.0 - 2.0 * f);
    float a = reedHash(i), b = reedHash(i + vec2(1, 0)), c = reedHash(i + vec2(0, 1)), d = reedHash(i + vec2(1, 1));
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }
  float potential(vec2 p) {
    return noise(p * 2.5 - vec2(0.0, time * 0.8)) + 0.5 * noise(p * 6.0 + vec2(time * 1.1, 0.0));
  }
  void main() {
    // In object heights from the object's centre (square window pixels).
    vec2 p = (vUv - center) * extent / span;
    float e = 0.01;
    vec2 curl = vec2(potential(p + vec2(0.0, e)) - potential(p - vec2(0.0, e)),
                     potential(p - vec2(e, 0.0)) - potential(p + vec2(e, 0.0))) / (2.0 * e);
    vec2 velocity = (curl * 0.25 + direction * 0.9) * span / extent;
    // Front: 0 ahead (follows the object), 1 behind (released).
    float along = dot(p, direction) + (noise(p * 6.0) - 0.5) * 0.35;
    float released = smoothstep(-0.04, 0.04, progress * 1.5 - 0.75 - along);
    vec4 body = texture2D(live, vUv);
    if (display) {
      // The body ahead of the front over the fluid (premultiplied).
      vec4 front = body * (1.0 - released);
      gl_FragColor = front + texture2D(previous, vUv) * (1.0 - front.a);
      return;
    }
    // The fluid layer: advected, thinning, fed by the body as the front passes
    // (and drained again when it runs backwards).
    float was = smoothstep(-0.04, 0.04, before * 1.5 - 0.75 - along);
    vec4 fluid = texture2D(previous, vUv - velocity * dt) * fade;
    gl_FragColor = clamp(fluid + body * (released - was), 0.0, 1.0);
  }
`;
const uniformValues = () => ({
  previous: { value: null }, live: { value: null }, direction: { value: new THREE.Vector2(0, 1) },
  extent: { value: new THREE.Vector2(1, 1) }, center: { value: new THREE.Vector2(0.5, 0.5) }, span: { value: 0.4 }, dt: { value: 0 }, time: { value: 0 }, progress: { value: 0 },
  before: { value: 0 }, fade: { value: 1 }, display: { value: false },
});

const createSimulation = () => new THREE.Mesh(
  new THREE.PlaneGeometry(2, 2),
  new THREE.ShaderMaterial({ vertexShader, fragmentShader, depthTest: false, depthWrite: false, uniforms: uniformValues() }),
);
defineRuntimeWarmup(createSimulation, (simulation, render) => {
  // The pass runs in its own light-less scene, a variant the main scene lacks.
  const renderer = render.renderer;
  const parent = simulation.parent, scene = new THREE.Scene().add(simulation);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const target = new THREE.WebGLRenderTarget(SIZE, SIZE, { type: THREE.HalfFloatType });
  const previous = renderer.getRenderTarget();
  const face = renderer.getActiveCubeFace(), level = renderer.getActiveMipmapLevel();
  try {
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
  } finally {
    renderer.setRenderTarget(previous, face, level);
    target.dispose();
    parent.add(simulation);
  }
});
// Premultiplied: the capture clears to transparent black and the fluid is
// advected as is, so thinning edges do not darken.
const target = () => new THREE.WebGLRenderTarget(SIZE, SIZE, { type: THREE.HalfFloatType,
  format: THREE.RGBAFormat, depthBuffer: true, generateMipmaps: false });
const composites = defineRuntimeObject(8, () => {
  const shown = target(), plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: shown.texture, transparent: true, depthWrite: false,
      premultipliedAlpha: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor }));
  plane.userData.effect = { a: target(), b: target(), live: target(), shown, plane,
    shot: new THREE.PerspectiveCamera(), direction: new THREE.Vector2(), extent: new THREE.Vector2(), center: new THREE.Vector2(),
    object: null, duration: 0, sweep: 0, reverse: false, elapsed: 0, time: 0, front: 0, span: 0 };
  plane.userData.effect.shot.matrixWorldAutoUpdate = false;
  return plane;
}, {
  reset(plane) { plane.userData.effect.object = null; },
  dispose(plane) {
    const effect = plane.userData.effect;
    for (const t of [effect.a, effect.b, effect.live, effect.shown]) t.dispose();
    plane.geometry.dispose();
    plane.material.dispose();
  },
});

export function createFluidDissolve(render) {
  const renderer = render.renderer, active = [];
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const simulation = createSimulation();
  simulation.frustumCulled = false;
  scene.add(simulation);
  const uniforms = simulation.material.uniforms;
  // The capture's scene: the object and the lights, borrowed for the draw
  // (as engine/render/ground-projection-pass.js borrows its receivers), so
  // three walks those and not the whole map (9,000 objects a capture, and
  // twice more to put them on a layer; 780M, 2026-11-24).
  const alone = new THREE.Scene(), lights = [], drawn = [], part = new THREE.Box3();
  alone.matrixWorldAutoUpdate = false;
  const corner = new THREE.Vector3(), rect = new THREE.Box2(), pixels = new THREE.Vector2();
  const screen = new THREE.Vector2(), size = new THREE.Vector2(), color = new THREE.Color(), clear = new THREE.Color();
  const box = new THREE.Box3(), bounds = new THREE.Box2(), center = new THREE.Vector3(), mid = new THREE.Vector2();
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  // A mesh's own box (Box3.expandByObject walks the children again under
  // every mesh it is given).
  const expand = object => {
    if (!object.isMesh || !object.castShadow) return;
    const host = object.boundingBox !== undefined ? object : object.geometry;
    if (!host.boundingBox) host.computeBoundingBox();
    box.union(part.copy(host.boundingBox).applyMatrix4(object.matrixWorld));
  };
  const light = object => { if (object.isLight) lights.push(object); };
  const under = (object, root) => { for (let o = object; o; o = o.parent) if (o === root) return true; return false; };
  // The scene's lights as they are when an effect starts (those inside the
  // object come with it).
  function findLights() {
    lights.length = 0;
    render.scene.traverseVisible(light);
  }

  function finish(effect) {
    if (effect.reverse) effect.object.visible = true;
    active.splice(active.indexOf(effect), 1);
    releaseRuntimeObject(effect.plane);
  }

  // Screen rect of the window plane (fixed in the world) for this frame's view.
  function windowRect(effect, view) {
    rect.makeEmpty();
    captureViewport(view, 1, 1, frame);
    for (let i = 0; i < 4; i++) {
      const c = viewportPoint(frame, corner.set(i & 1 ? 0.5 : -0.5, i & 2 ? 0.5 : -0.5, 0).applyMatrix4(effect.plane.matrixWorld), clip);
      rect.expandByPoint(screen.set(c.ndcX, c.ndcY));
    }
    return rect;
  }

  // The object alone, as it is this frame, into the effect's live target.
  function capture(effect, view) {
    const r = windowRect(effect, view);
    r.getSize(size);
    renderer.getDrawingBufferSize(pixels);
    const shot = effect.shot;
    shot.matrixWorld.copy(view.matrixWorld);
    shot.matrixWorldInverse.copy(view.matrixWorldInverse);
    shot.fov = view.fov; shot.zoom = view.zoom; shot.near = view.near; shot.far = view.far;
    shot.filmGauge = view.filmGauge; shot.filmOffset = view.filmOffset; shot.focus = view.focus;
    shot.setViewOffset(pixels.x, pixels.y, (r.min.x + 1) * pixels.x / 2, (1 - r.max.y) * pixels.y / 2,
      size.x * pixels.x / 2, size.y * pixels.y / 2);
    shot.layers.mask = view.layers.mask;
    const visible = effect.object.visible, scene = render.scene;
    drawn.length = 0;
    drawn.push(effect.object);
    for (const light of lights) if (!under(light, effect.object)) drawn.push(light);
    alone.children = drawn;
    alone.fog = scene.fog;
    alone.environment = scene.environment;
    alone.environmentIntensity = scene.environmentIntensity;
    alone.environmentRotation.copy(scene.environmentRotation);
    renderer.getClearColor(color);
    const alpha = renderer.getClearAlpha();
    const autoClear = renderer.autoClear, shadows = renderer.shadowMap.autoUpdate;
    const previous = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace(), level = renderer.getActiveMipmapLevel();
    try {
      effect.object.visible = true;
      renderer.autoClear = true;
      renderer.shadowMap.autoUpdate = false;
      renderer.setClearColor(0, 0);
      renderer.setRenderTarget(effect.live);
      renderer.render(alone, shot);
    } finally {
      alone.children = EMPTY;
      effect.object.visible = visible;
      renderer.setClearColor(color, alpha);
      renderer.autoClear = autoClear;
      renderer.shadowMap.autoUpdate = shadows;
      renderer.setRenderTarget(previous, face, level);
    }
  }

  function draw(into) {
    const previous = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace(), level = renderer.getActiveMipmapLevel();
    try {
      renderer.setRenderTarget(into);
      renderer.render(scene, camera);
    } finally { renderer.setRenderTarget(previous, face, level); }
  }

  // One step of the fluid layer, then the shown image (body over fluid).
  function pass(effect, dt, progress) {
    uniforms.previous.value = effect.a.texture;
    uniforms.live.value = effect.live.texture;
    uniforms.direction.value.copy(effect.direction);
    uniforms.extent.value.copy(effect.extent);
    uniforms.center.value.copy(effect.center);
    uniforms.span.value = effect.span;
    uniforms.dt.value = dt;
    uniforms.time.value = effect.time;
    uniforms.progress.value = progress;
    uniforms.before.value = effect.front;
    // Reverse runs the flow backwards: the thinning becomes a gathering.
    uniforms.fade.value = Math.pow(0.5, dt);
    uniforms.display.value = false;
    draw(effect.b);
    const previous = effect.a;
    effect.a = effect.b; effect.b = previous;
    uniforms.previous.value = effect.a.texture;
    uniforms.display.value = true;
    draw(effect.shown);
    effect.front = progress;
  }

  const front = (effect, t = effect.elapsed) => Math.min(1, t / effect.sweep);

  return {
    start(object3D, { duration = 2.2, direction = DEFAULT_DIRECTION, reverse = false } = {}) {
      const view = render.camera;
      object3D.updateWorldMatrix(true, true);
      view.updateWorldMatrix(true, false);
      // The body: shadow casters only (aim lines and ground rings would inflate it).
      box.makeEmpty();
      object3D.traverseVisible(expand);
      // Hidden (a reverse starts on a dissolved object): its casters all the same.
      if (box.isEmpty()) object3D.traverse(expand);
      if (box.isEmpty()) box.setFromObject(object3D, true);
      if (box.isEmpty()) return;
      bounds.makeEmpty();
      captureViewport(view, 1, 1, frame);
      for (let i = 0; i < 8; i++) {
        const c = viewportPoint(frame, corner.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z), clip);
        bounds.expandByPoint(screen.set(c.ndcX, c.ndcY));
      }
      bounds.getSize(size);
      if (size.x <= 0 || size.y <= 0) return;
      if (active.length === 8) finish(active[0]);
      const plane = acquireRuntimeObject(render.scene, composites);
      if (!plane) return;
      const effect = plane.userData.effect, side = Math.max(size.x * view.aspect, size.y) * PAD;
      // The window is centred on the object; the front and flow scale with its height.
      effect.object = object3D;
      effect.duration = duration;
      effect.sweep = duration * SWEEP;
      effect.reverse = reverse;
      effect.elapsed = effect.time = effect.front = 0;
      effect.direction.set(direction[0], direction[1]).normalize();
      effect.extent.set(1, 1);
      effect.center.set(0.5, 0.5);
      effect.span = size.y / side;
      // A square window (in screen pixels) centred on the object.
      const depth = box.getCenter(center).applyMatrix4(view.matrixWorldInverse).z;
      bounds.getCenter(mid);
      const hx = side / view.aspect / 2, hy = side / 2;
      atDepth(effect.plane.position, mid.x, mid.y, depth, view);
      const width = atDepth(a, mid.x - hx, mid.y, depth, view).distanceTo(atDepth(b, mid.x + hx, mid.y, depth, view));
      const height = atDepth(a, mid.x, mid.y - hy, depth, view).distanceTo(atDepth(b, mid.x, mid.y + hy, depth, view));
      effect.plane.scale.set(width, height, 1);
      effect.plane.quaternion.copy(view.quaternion);
      effect.plane.updateMatrixWorld(true);
      active.push(effect);
      findLights();
      capture(effect, view);
      renderer.getClearColor(clear);
      const alpha = renderer.getClearAlpha();
      const previous = renderer.getRenderTarget();
      renderer.setClearColor(0, 0);
      renderer.setRenderTarget(effect.a); renderer.clear();
      renderer.setRenderTarget(effect.b); renderer.clear();
      renderer.setRenderTarget(effect.shown); renderer.clear();
      renderer.setRenderTarget(previous);
      renderer.setClearColor(clear, alpha);
      if (reverse) {
        // Seed the scattered state with the forward flow until just after the
        // front has crossed (still dense), then play it back from there.
        const seeded = duration * SWEEP + 0.2, steps = Math.round(seeded * 30);
        for (let i = 1; i <= steps; i++) {
          effect.elapsed = seeded * i / steps;
          effect.time = effect.elapsed;
          pass(effect, seeded / steps, front(effect));
        }
        effect.duration = seeded;
        effect.elapsed = 0;
      }
      object3D.visible = false;
      render.scene.add(effect.plane);
    },
    update(dt, view) {
      if (!active.length) return;
      for (let i = 0; i < active.length;) {
        const effect = active[i];
        effect.elapsed += dt;
        if (effect.elapsed >= effect.duration) { finish(effect); continue; }
        if (effect.reverse) {
          effect.time = effect.duration - effect.elapsed;
          capture(effect, view);
          pass(effect, -dt, front(effect, effect.time));
        } else {
          effect.time = effect.elapsed;
          capture(effect, view);
          pass(effect, dt, front(effect));
        }
        effect.object.visible = false;
        effect.plane.quaternion.copy(view.quaternion);
        i++;
      }
    },
    // One capture of an object the effect will be used on, under the loading
    // screen: its programs are linked by then, but the driver finishes a
    // program for the buffers it is really drawn with at its first draw (a
    // skinned body and its outline: two 48 ms compiles at the first
    // dissolve; 780M, 2026-11-24).
    warm(object3D) {
      const plane = acquireRuntimeObject(render.scene, composites);
      if (!plane) return;
      const effect = plane.userData.effect;
      effect.object = object3D;
      plane.scale.set(1, 1, 1);
      plane.position.copy(object3D.getWorldPosition(center));
      plane.updateMatrixWorld(true);
      render.camera.updateWorldMatrix(true, false);
      findLights();
      try { capture(effect, render.camera); }
      finally { releaseRuntimeObject(plane); }
    },
    dispose() {
      while (active.length) finish(active[0]);
      simulation.geometry.dispose();
      simulation.material.dispose();
    },
  };
}
