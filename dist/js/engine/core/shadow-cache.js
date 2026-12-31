import * as THREE from "three";
import { freezeLateChild, updateStaticPlacement } from "./static-world.js";
import { onSettingsChange } from "./settings.js";
import { setFaceWorldShade, clearFaceWorldShade } from "../render/actors/face-light.js";
import { isInstanceCell } from "../render/model-lod.js";
import { SHADOW_LAYER } from "../render/shadow-proxy.js";
import { ridgeBounds } from "./actor-shadows.js";

// Static shadow cache. Three redrew the whole sun shadow map every frame:
// the static world (~130 draws and a walk over every node) for the sake of
// the few things that move. Fixed casters now sit in one group that is drawn
// into a cached map only when the sun steps (0.1 degree, setSunHour) or the
// player nears the edge of the cached area. Each frame the shadow pass first
// copies the cache in (one draw over the map, depth included, so moving
// casters behind a roof stay behind it) and then draws only what moves:
// actors, doors, animated parts. Roofs hide while the player is
// inside but never move, so the cache keeps a shadow-only copy of each: the
// interior stays in the roof's shade instead of taking the sun.
// The cache spans 1.5x the shadow box at the same texel size, so the copy is
// texel for texel (shadow quality "high" caps it at 4096 and resamples).
const MARGIN = 1.5, MAX_SIZE = 4096;
// The copy covers only the part of the shadow map the view can sample: the
// camera's frustum between the map's lowest and highest surfaces, projected
// into the shadow camera, plus FOOTPRINT_TEXELS for the PCF kernel and the
// normal offset. No visible pixel reads outside it; the copy was a pass over
// the whole map every frame (4096, high: ~2.2 ms GPU on a 780M).
const FOOTPRINT_TEXELS = 8;
// Where the cache's texels are the map's (its size is mapSize x MARGIN, under
// MAX_SIZE: shadow quality medium and low) the copy is a GPU depth blit of
// the footprint (Unreal's cached shadow maps copy depth the same way), not a
// shader pass: the shadow camera is moved along the light to the cache's
// depth origin first, so the depths match texel for texel.
// Frustum corners as NDC bits (x: 1, y: 2, z: 4) and its 12 edges.
const FRUSTUM_EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];

// cache: the bake's depth texture. (Three 0.187 draws shadow depth into the
// colour as 1 - depth in 8 bits, BasicDepthPacking: read as RGBA-packed it
// was inverted and coarse, and the cached shadows came out wrong.)
const COPY_FRAGMENT = `uniform sampler2D cache;
uniform mat4 toCache, fromCache;
varying vec2 vNdc;
void main(){
 vec4 k=toCache*vec4(vNdc,0.,1.);
 vec2 uv=k.xy*.5+.5;
 if(any(lessThan(uv,vec2(0.)))||any(greaterThan(uv,vec2(1.))))discard;
 float d=texture2D(cache,uv).r;
 if(d>.9999)discard;
 float depth=clamp((fromCache*vec4(k.xy,d*2.-1.,1.)).z*.5+.5,0.,1.);
 gl_FragDepth=depth;
 gl_FragColor=vec4(0.); // not written (colorWrite: false): three reads the depth texture
}`;

const shows = (o) => {
  for (; o; o = o.parent) if (!o.visible) return false;
  return true;
};

// Reserve shadow-only meshes alongside a reusable object's visible meshes.
export function prepareStaticShadow(root) {
  const copies = [];
  root.traverse(object => {
    if (!object.isMesh || !object.castShadow || outline(object)) return;
    const copy = new THREE.Mesh(object.geometry, object.material);
    copy.castShadow = true;
    copy.visible = false;
    copy.matrixAutoUpdate = false;
    copies.push({ object, copy, active: false });
  });
  root.staticShadow = { root, copies, shown: null };
}
function outline(object) {
  const m = object.material;
  const check = material => material.isMeshBasicMaterial && material.side === THREE.BackSide;
  return Array.isArray(m) ? m.every(check) : check(m);
}

// Runs fn with the reusable objects (prepareStaticShadow) as hold() leaves
// them, their own casters off: batches reserved at load are then the ones
// they draw in once they lie in play.
export function asHeld(roots, fn) {
  const casters = roots.flatMap(root => root.staticShadow?.copies.map(({ object }) => object).filter(o => o.castShadow) ?? []);
  for (const object of casters) object.castShadow = false;
  try { fn(); } finally { for (const object of casters) object.castShadow = true; }
}

export class StaticShadowCache {
  constructor(render, map) {
    this.render = render;
    const root = map.root, sun = render.sun, shadowMap = render.renderer.shadowMap;
    this.group = new THREE.Group();
    this.group.name = "Static shadow casters";
    root.add(this.group);
    this.group.updateMatrixWorld(true);
    this.group.matrixAutoUpdate = false;
    // Fixed casters: frozen matrices up to the map root (roofs, doors and
    // animated parts keep live ones) and nothing hiding them. A still
    // prop that can hide later (hideable) keeps casting live.
    const fixed = (o) => {
      for (let p = o; p && p !== root; p = p.parent)
        if ((p.isLOD && p !== o) || p.matrixAutoUpdate || p.userData.liveMatrix || p.userData.liveShadow || p.userData.hideable ||
            !p.visible) return false;
      return true;
    };
    const casters = [], cells = [];
    // Fixed sites with moving pieces are outside static cells. Save their
    // bounds alongside the sun footprint so neither pass loses a caster.
    this.behindRidge = root.userData.behindRidge;
    this.sites = [];
    root.traverse((o) => {
      if (this.behindRidge && o.userData.hideable && o.userData.liveMatrix && o.children.length)
        this.sites.push(ridgeBounds(o));
      if (o.isMesh && o.castShadow && fixed(o)) casters.push(o);
      // A small stand keeps its unpartitioned near mesh. Its generated
      // second level still identifies the fixed instance cell.
      if (o.isLOD && !o.matrixWorldAutoUpdate && isInstanceCell(o.levels[1]?.object) && fixed(o)) cells.push(o);
    });
    const set = new Set(casters);
    for (const o of casters) {
      let nested = false;
      for (let p = o.parent; p && p !== root; p = p.parent) if (set.has(p)) nested = true;
      if (!nested) this.group.attach(o);
    }
    root.updateMatrixWorld(true);
    // The same fixed placements can switch from solid crowns to billboards
    // while their shadows are still close. Keep the nearest shape in the
    // sun's cache, sharing the cell's transforms across every camera LOD.
    const proxies = new THREE.Group();
    this.group.add(proxies);
    proxies.updateMatrixWorld(true);
    proxies.matrixAutoUpdate = false;
    for (const lod of cells) {
      const first = lod.levels[0]?.object;
      if (!first?.isInstancedMesh || !lod.levels.every(({ object }) => object.castShadow && !object.userData.liveShadow &&
          !object.userData.hideable && !object.matrixWorldAutoUpdate && object.instanceMatrix === first.instanceMatrix)) continue;
      const copy = new THREE.InstancedMesh(first.geometry, first.material, 0);
      copy.instanceMatrix = first.instanceMatrix;
      copy.count = first.count;
      copy.boundingSphere = first.boundingSphere;
      copy.boundingBox = first.boundingBox;
      copy.customDepthMaterial = first.customDepthMaterial;
      copy.castShadow = copy.userData.shadowProxy = true;
      copy.layers.set(SHADOW_LAYER);
      first.matrixWorld.decompose(copy.position, copy.quaternion, copy.scale);
      proxies.attach(copy);
      copy.matrixAutoUpdate = false;
      for (const { object } of lod.levels) object.castShadow = false;
    }
    // Shadow-only copies of what is held live but never moves once the raid
    // has started: roofs (hidden indoors) and the population loot crates.
    // The camera never draws these copies. A cache bake opens this
    // whole branch, as does any pass falling back to live shadows.
    proxies.visible = false;
    this.shadowCopies = [proxies];
    const held = (map.buildings || []).map((building) => building.userData.roof);
    root.traverse((o) => { if (o.userData.openRoof) held.push(o); });
    if (map.extraLootRoot?.parent) held.push(map.extraLootRoot);
    for (const object of held) object?.traverse((o) => {
      if (!o.isMesh || !o.castShadow) return;
      const copy = new THREE.Mesh(o.geometry, o.material);
      o.matrixWorld.decompose(copy.position, copy.quaternion, copy.scale);
      copy.castShadow = true;
      copy.visible = false;
      this.group.attach(copy);
      copy.updateMatrix();
      copy.matrixAutoUpdate = false;
      o.castShadow = false;
      this.shadowCopies.push(copy);
    });

    updateStaticPlacement(this.group);
    freezeLateChild(root, this.group);
    // The heights a visible surface can be at: the map's, with room for what
    // stands or jumps above it.
    const bounds = new THREE.Box3().setFromObject(root);
    this.heights = bounds.isEmpty() ? null : [bounds.min.y - 2, bounds.max.y + 6];
    this.corners = Array.from({ length: 8 }, () => new THREE.Vector3());
    this.axis = new THREE.Vector3();
    this.depthOrigin = 0;
    this.blitting = false;
    this.blits = 0;
    this.point = new THREE.Vector3();

    // The shadow pass copies the cache first. With shadows off, warmup
    // can also submit this quad to a colour buffer. Give that shader a
    // valid output and leave colour and depth untouched.
    const quad = new THREE.BufferGeometry();
    quad.setAttribute("position", new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0]), 3));
    this.uniforms = { cache: { value: null }, toCache: { value: new THREE.Matrix4() }, fromCache: { value: new THREE.Matrix4() },
      area: { value: new THREE.Vector4(-1, -1, 1, 1) } };
    this.copy = new THREE.Mesh(quad, new THREE.ShaderMaterial({
      vertexShader: "void main(){gl_Position=vec4(2.,2.,2.,1.);}",
      fragmentShader: "void main(){gl_FragColor=vec4(0.);}",
      colorWrite: false, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.copy.customDepthMaterial = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: "uniform vec4 area;\nvarying vec2 vNdc;\nvoid main(){vNdc=mix(area.xy,area.zw,position.xy);gl_Position=vec4(vNdc,0.,1.);}",
      fragmentShader: COPY_FRAGMENT,
      // Three (0.187) reads a sun shadow from the map's depth texture only:
      // the copy's colour was a wasted write over the whole area.
      colorWrite: false,
    });
    this.copy.name = "Static shadow copy";
    this.copy.frustumCulled = false;
    this.copy.castShadow = true;
    this.copy.visible = false;
    const current = new THREE.Matrix4(), inverse = new THREE.Matrix4();
    this.copy.onBeforeShadow = (renderer, object, camera, shadowCamera) => {
      current.multiplyMatrices(shadowCamera.projectionMatrix, shadowCamera.matrixWorldInverse);
      this.footprint(camera, current, this.uniforms.area.value);
      if (this.blitting && this.blit(renderer)) this.uniforms.area.value.set(2, 2, 2, 2); // drawn off the map: nothing
      this.uniforms.toCache.value.multiplyMatrices(this.viewProjection, inverse.copy(current).invert());
      this.uniforms.fromCache.value.multiplyMatrices(current, inverse.copy(this.viewProjection).invert());
    };
    const scene = render.scene;
    scene.add(this.copy);
    scene.children.splice(scene.children.indexOf(this.copy), 1);
    scene.children.unshift(this.copy);

    // Held objects (hold): still once placed but shown or hidden later, like
    // an item lying on the ground: their shadows bake into the cache while
    // they show, and a show or hide rebakes it.
    this.held = [];
    this.target = null;
    this.viewProjection = new THREE.Matrix4();
    this.center = new THREE.Vector3();
    this.step = null;
    this.dirty = true;
    this.suspended = false;
    this.bakes = 0;
    // Grass density and shadow quality change what or how it is drawn.
    this.unsubscribe = onSettingsChange(() => { this.dirty = true; });
    // The loading warmup (core/raid-render-warmup.js) bakes through warm().
    render.staticShadow = this;
    this.original = shadowMap.render;
    shadowMap.render = (lights, renderScene, camera) => {
      if (render.worldLook?.drawing && renderScene === scene) return;
      // Suspended (a scripted shot with its own sun, CinematicAtmosphere): three's own pass draws every caster live.
      if (this.suspended || !shadowMap.enabled || lights.length !== 1 || lights[0] !== sun || renderScene !== scene) {
        proxies.visible = true;
        try { return this.original.call(shadowMap, lights, renderScene, camera); }
        finally { proxies.visible = false; }
      }
      if (this.stale()) this.bake(camera);
      this.blitting = this.texelExact();
      if (this.blitting) this.alignDepth();
      this.group.visible = false;
      this.copy.visible = true;
      try {
        render.spatialInstances?.liveShadow(true);
        this.original.call(shadowMap, lights, renderScene, camera);
      }
      finally {
        render.spatialInstances?.liveShadow(false);
        this.group.visible = true;
        this.copy.visible = false;
      }
    };
  }
  lightAxis() {
    return this.axis.copy(this.render.sunOffset).normalize();
  }
  // The cache's texels are the map's: a blit can copy it.
  texelExact() {
    const mapSize = this.render.sun.shadow.mapSize.x;
    return Boolean(this.target) && this.target.width === mapSize * MARGIN;
  }
  // Before the frame's culling and its shadow pass (renderer.js): the slide
  // where the copy will be a blit.
  alignDepthForBlit() {
    if (this.suspended || !this.texelExact()) return;
    // A rebake needs the new focus even before culling. Sliding to the old
    // plane on that frame kept the very first depth forever, eventually
    // putting even the player behind the light camera on a large field.
    this.alignDepth(this.stale() ? this.lightAxis().dot(this.render.shadowCenter) : this.depthOrigin);
  }
  // The frame's shadow camera slid along the light to the cache's depth
  // origin: same depths, the same picture (an orthographic light's view
  // does not change along its axis).
  alignDepth(origin = this.depthOrigin) {
    const sun = this.render.sun, axis = this.lightAxis();
    // From where the camera is now (followSun may not have moved it since
    // the last frame's slide), so the slide never adds up.
    const shift = origin - axis.dot(sun.target.position);
    if (Math.abs(shift) < 1e-6) return;
    sun.position.addScaledVector(axis, shift);
    sun.target.position.addScaledVector(axis, shift);
    sun.updateMatrixWorld();
    sun.target.updateMatrixWorld();
  }
  // The footprint (uniforms.area) blitted from the cache into the bound
  // shadow map. False (the shader copy draws) if the offset is not whole
  // texels or a framebuffer is missing.
  blit(renderer) {
    const sun = this.render.sun, mapSize = sun.shadow.mapSize.x, size = this.target.width, area = this.uniforms.area.value;
    const at = this.point.setFromMatrixPosition(sun.target.matrixWorld).applyMatrix4(this.viewProjection);
    const left = (at.x * 0.5 + 0.5) * size - mapSize / 2, bottom = (at.y * 0.5 + 0.5) * size - mapSize / 2;
    const x = Math.round(left), y = Math.round(bottom);
    if (Math.abs(left - x) > 0.01 || Math.abs(bottom - y) > 0.01 || x < 0 || y < 0 || x + mapSize > size || y + mapSize > size) return false;
    const props = renderer.properties, src = props.get(this.target).__webglFramebuffer, dst = props.get(sun.shadow.map).__webglFramebuffer;
    if (!src || !dst) return false;
    const toPixel = (v) => Math.round((v * 0.5 + 0.5) * mapSize);
    const x0 = toPixel(area.x), y0 = toPixel(area.y), x1 = toPixel(area.z), y1 = toPixel(area.w);
    const gl = renderer.getContext(), state = renderer.state;
    // A blit honours the scissor test and the depth write mask.
    state.setScissorTest(false);
    state.buffers.depth.setMask(true);
    state.bindFramebuffer(gl.READ_FRAMEBUFFER, src);
    state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dst);
    gl.blitFramebuffer(x0 + x, y0 + y, x1 + x, y1 + y, x0, y0, x1, y1, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    state.bindFramebuffer(gl.READ_FRAMEBUFFER, dst);
    this.blits++;
    return true;
  }
  // The shadow map's NDC rectangle (area: min x, min y, max x, max y) the
  // view can sample: the frustum cut by the height slab, in shadow space.
  // The cut solid's corners lie on the frustum's 12 edges, so each edge's
  // part inside the slab counts. The whole map when no edge reaches it.
  footprint(camera, shadowViewProjection, area) {
    area.set(-1, -1, 1, 1);
    if (!this.heights || !camera?.isCamera) return;
    const [low, high] = this.heights, { corners, point } = this;
    for (let i = 0; i < 8; i++) corners[i].set(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1).unproject(camera);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const [i, j] of FRUSTUM_EDGES) {
      const a = corners[i], b = corners[j], dy = b.y - a.y;
      let t0 = 0, t1 = 1;
      if (Math.abs(dy) < 1e-6) { if (a.y < low || a.y > high) continue; }
      else {
        const u = (low - a.y) / dy, v = (high - a.y) / dy;
        t0 = Math.max(t0, Math.min(u, v));
        t1 = Math.min(t1, Math.max(u, v));
        if (t0 > t1) continue;
      }
      for (let k = 0; k < 2; k++) {
        point.copy(a).lerp(b, k ? t1 : t0).applyMatrix4(shadowViewProjection);
        minX = Math.min(minX, point.x); maxX = Math.max(maxX, point.x);
        minY = Math.min(minY, point.y); maxY = Math.max(maxY, point.y);
      }
    }
    if (minX > maxX) return;
    const pad = 2 * FOOTPRINT_TEXELS / this.render.sun.shadow.mapSize.x;
    area.set(Math.max(-1, minX - pad), Math.max(-1, minY - pad), Math.min(1, maxX + pad), Math.min(1, maxY + pad));
  }
  // root: still from now on (its matrices frozen where they are). Its
  // casters stop drawing live; shadow-only copies join the cache, baked while
  // root and its parents show. An outline hull (back-side basic material)
  // casts nothing.
  hold(root) {
    root.updateMatrixWorld(true);
    if (root.staticShadow) {
      const held = root.staticShadow;
      held.shown = null;
      for (const pair of held.copies) {
        const { object, copy } = pair;
        let parent = object;
        while (parent && parent !== root) parent = parent.parent;
        pair.active = parent === root;
        if (!pair.active) continue;
        object.castShadow = false;
        object.matrixWorld.decompose(copy.position, copy.quaternion, copy.scale);
        copy.updateMatrix();
        copy.matrixWorld.copy(copy.matrix);
        this.group.attach(copy);
        updateStaticPlacement(copy);
        freezeLateChild(this.group, copy);
      }
      this.held.push(held);
      return;
    }
    const copies = [];
    root.traverse((o) => {
      if (!o.isMesh || !o.castShadow) return;
      o.castShadow = false;
      if ([].concat(o.material).every((m) => m.isMeshBasicMaterial && m.side === THREE.BackSide)) return;
      const copy = new THREE.Mesh(o.geometry, o.material);
      o.matrixWorld.decompose(copy.position, copy.quaternion, copy.scale);
      copy.castShadow = true;
      copy.visible = false;
      this.group.attach(copy);
      copy.updateMatrix();
      copy.matrixAutoUpdate = false;
      updateStaticPlacement(copy);
      freezeLateChild(this.group, copy);
      copies.push({ object: o, copy, active: true });
    });
    this.held.push({ root, copies, shown: null });
  }
  releaseHeld(root) {
    for (let i = 0; i < this.held.length; i++) {
      const held = this.held[i];
      if (held.root !== root) continue;
      for (const pair of held.copies) if (pair.active) {
        pair.copy.removeFromParent();
        pair.copy.visible = false;
        pair.object.castShadow = true;
        pair.active = false;
      }
      this.held.splice(i, 1);
      this.dirty = true;
      break;
    }
  }
  size() {
    const shadow = this.render.sun.shadow;
    return { size: Math.min(MAX_SIZE, Math.round(shadow.mapSize.x * MARGIN)), half: shadow.camera.right * MARGIN };
  }
  // Cache out of date: sun stepped, quality or box changed, or the shadow box
  // (it follows the player) has slid past the cached margin.
  stale() {
    const r = this.render, { size, half } = this.size();
    for (const h of this.held) if (shows(h.root) !== h.shown) return true;
    if (this.dirty || !this.target || this.target.width !== size || this.half !== half || this.step !== r.sunStep) return true;
    const room = half - r.sun.shadow.camera.right - (2 * half) / size;
    const dx = r.shadowCenter.x - this.center.x, dy = r.shadowCenter.y - this.center.y, dz = r.shadowCenter.z - this.center.z;
    // The near and far planes also travel, including on a ridge parallel
    // to the sun. Bound that travel even if the XY footprint barely moves.
    return Math.abs(this.lightAxis().dot(r.shadowCenter) - this.depthOrigin) > room ||
      Math.abs(dx * r.shadowRight.x + dy * r.shadowRight.y + dz * r.shadowRight.z) > room ||
      Math.abs(dx * r.shadowUp.x + dy * r.shadowUp.y + dz * r.shadowUp.z) > room;
  }
  // Draw the fixed casters alone, centred where the shadow box is this frame.
  bake(camera) {
    const r = this.render, shadow = r.sun.shadow, cam = shadow.camera, shadowMap = r.renderer.shadowMap,
      { size, half } = this.size();
    if (!this.target) {
      // Depth as the sun map keeps it (24-bit depth texture): blittable.
      const depthTexture = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
      depthTexture.format = THREE.DepthFormat;
      this.target = new THREE.WebGLRenderTarget(size, size, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthTexture });
      this.target.texture.name = "Static shadow cache";
      this.uniforms.cache.value = this.target.depthTexture;
    } else if (this.target.width !== size) this.target.setSize(size, size);
    const map = shadow.map, mapSize = shadow.mapSize.clone(), box = [cam.left, cam.right, cam.top, cam.bottom];
    shadow.map = this.target;
    shadow.mapSize.set(size, size);
    let dx = 0, dy = 0;
    if (size < mapSize.x * MARGIN) {
      // The capped cache has 3:2 texels. Lock their centres to a world
      // lattice on every bake. At this phase no live texel centre falls
      // exactly on a nearest-sample boundary (1/6, 3/6, 5/6 instead).
      const texel = 2 * half / size;
      const x = r.shadowCenter.dot(r.shadowRight), y = r.shadowCenter.dot(r.shadowUp);
      dx = (Math.floor(x / texel) + .5) * texel - x;
      dy = (Math.floor(y / texel) + .5) * texel - y;
    }
    Object.assign(cam, { left: dx - half, right: dx + half, top: dy + half, bottom: dy - half });
    cam.updateProjectionMatrix();
    for (const copy of this.shadowCopies) copy.visible = true;
    for (const h of this.held) {
      h.shown = shows(h.root);
      for (const pair of h.copies) if (pair.active) pair.copy.visible = h.shown;
    }
    try {
      r.spatialInstances?.cachedShadow(true);
      this.original.call(shadowMap, [r.sun], this.group, camera);
      this.viewProjection.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    } finally {
      r.spatialInstances?.cachedShadow(false);
      for (const copy of this.shadowCopies) copy.visible = false;
      for (const h of this.held) for (const pair of h.copies) if (pair.active) pair.copy.visible = false;
      shadow.map = map;
      shadow.mapSize.copy(mapSize);
      [cam.left, cam.right, cam.top, cam.bottom] = box;
      cam.updateProjectionMatrix();
    }
    setFaceWorldShade(this.target.depthTexture, this.viewProjection);
    this.center.copy(r.shadowCenter);
    this.depthOrigin = this.lightAxis().dot(r.sun.target.position);
    this.step = r.sunStep;
    this.half = half;
    this.dirty = false;
    this.bakes++;
  }
  // A bake with every fixed caster unculled, drawn by draw() (the loading
  // warmup's): each caster's shadow program links under the loading shield.
  warm(draw) {
    const culled = [];
    this.group.traverse((o) => { culled.push([o, o.frustumCulled]); o.frustumCulled = false; });
    this.dirty = true;
    this.render.renderer.shadowMap.needsUpdate = true;
    try { draw(); } finally { for (const [o, value] of culled) o.frustumCulled = value; }
    this.dirty = true;
  }
  dispose() {
    if (this.render.staticShadow === this) this.render.staticShadow = null;
    this.render.renderer.shadowMap.render = this.original;
    this.unsubscribe();
    this.copy.removeFromParent();
    this.copy.geometry.dispose();
    this.copy.material.dispose();
    this.copy.customDepthMaterial.dispose();
    if (this.target) clearFaceWorldShade(this.target.depthTexture);
    this.target?.dispose();
  }
}
