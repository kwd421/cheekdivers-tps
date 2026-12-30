import { allowInstanceShader, supportsInstanceShader } from "../../engine/render/instance-shader.js";
import { setHidden } from "../../engine/ui/core/dom.js";
import { actorFrame } from "./actor-snapshot.js";
import { mapFor } from "../../content/campaign/definitions.js";
import { visionContains, insideVisionRoom, daylightAt, visionRange, wholeSight, sightKind } from "../../rules/game/player-vision-rules.js";
import { VisionDepth } from "../../game/vision-depth.js";
import { VisionFloor } from "./vision-floor.js";
import { VisionMask, VISION_MASK_RADIUS, VISION_MASK_SHADER } from "./vision-mask.js";
import * as THREE from "three";
import { AmbientField, AMBIENT_FIELD_SHADER } from "./ambient-field.js";
import { settings } from "../../rules/settings/settings.js";
import { cloneSharingUniforms } from "../../engine/core/material-clone.js";
import { beforeFog } from "../../engine/core/fog.js";
import { captureViewport, viewportPoint } from "../../engine/lib/geometry/viewport.js";
import { rulesOf } from "../../content/games/rules-of.js";

// Building interiors read as lit rooms: no sun shadow inside a footprint
// (wall centre lines, floor to roof), for the world shader and for actors.
// Footprints are drawn once into a top-down map of building indices, 0.2 m
// a texel (walls are 0.25 m thick, so inner faces land in, outer faces out),
// and only shadowed pixels read it: looping over the boxes in every pixel
// cost +0.6-0.8 ms GPU on the 780M.
const INDOOR_MAX = 64, INDOOR_TEXEL = 0.2;
const INDOOR_SHADER = `
uniform sampler2D indoorMap;
uniform vec4 indoorArea;
uniform vec2 indoorHeight[${INDOOR_MAX}];
float indoorShadow(float shadow){
 if (shadow > .999) return shadow;
 vec2 uv = (vViewWorld.xz - indoorArea.xy) / indoorArea.zw;
 if (any(lessThan(uv, vec2(0.))) || any(greaterThan(uv, vec2(1.)))) return shadow;
 int i = int(texture2D(indoorMap, uv).r * 255. + .5) - 1;
 return i >= 0 && vViewWorld.y > indoorHeight[i].x && vViewWorld.y < indoorHeight[i].y ? 1. : shadow;
}
// 1 inside any footprint (walls' inner faces included), else 0.
float indoorAt(vec3 p){
 vec2 uv = (p.xz - indoorArea.xy) / indoorArea.zw;
 if (any(lessThan(uv, vec2(0.))) || any(greaterThan(uv, vec2(1.)))) return 0.;
 int i = int(texture2D(indoorMap, uv).r * 255. + .5) - 1;
 return i >= 0 && p.y > indoorHeight[i].x && p.y < indoorHeight[i].y ? 1. : 0.;
}
`;

// Deliberate REEDLINE tuning, not claimed as Duckov's internal distances.
// The same circle + forward fan controls world shading and actor disclosure.
export class PlayerVision {
  constructor(map, render, player, sight, session, diagnostics = false, visibility = null) {
    Object.assign(this, { map, render, player, sight, session, visibility });
    this.range = 32;
    this.near = 3.78;
    this.halfAngle = (60 * Math.PI) / 180;
    this.firstDrawPrepared = false;
    // Keep the synchronous facing forensic probe for standalone ai-log, but
    // do not add its uniform queries/readbacks to an opted-in live route.
    const masked = !wholeSight(map);
    this.facingDiagnostics = masked && diagnostics && !new URLSearchParams(location.search).has("perf-route")
      ? { stage: "initialized", initialYaw: player.root.rotation.y,
        initialPlayer: player.root.position.toArray() }
      : null;
    this.originals = [];
    this.materials = new Map();
    const setupStart = diagnostics ? performance.now() : 0;
    this.depth = masked ? new VisionDepth(map, sight, render, VISION_MASK_RADIUS,
      () => this.mask.update(this.depth.eye)) : null;
    const depthReady = diagnostics ? performance.now() : 0;
    this.floor = masked ? new VisionFloor(map, sight.world) : null;
    this.mask = masked ? new VisionMask(render, this.depth.uniforms, this.floor.uniforms) : null;
    const floorReady = diagnostics ? performance.now() : 0;
    this.ambient = new AmbientField(map, sight.world);
    this.eye = new THREE.Vector3();
    this.uniforms = {
      viewPlayer: { value: new THREE.Vector3() },
      viewForward: { value: new THREE.Vector2(0, 1) },
      viewExtra: { value: new THREE.Vector4() }, // x,z,range,cos(half angle); range 0 disables it
      viewExtraForward: { value: new THREE.Vector2(0, 1) },
      viewExtraFeather: { value: new THREE.Vector2() },
      viewRange: { value: 32 },
      viewNear: { value: 5.4 },
      viewCos: { value: Math.cos(this.halfAngle) },
      viewDim: { value: 0.7 },
      ...this.depth?.uniforms,
      ...this.floor?.uniforms,
      ...this.ambient.uniforms,
      ...this.mask?.uniforms,
      ...this.buildIndoorMap(map),
    };
    this.actorIndoor = new WeakMap();
    this.baseLight = {
      sun: render.sun.intensity,
      sky: render.sky.intensity,
      fill: render.fill.intensity,
      env: render.envLight.intensity,
    };
    // Roofs and outer walls are not shaded by the view fan: buildings read lit
    // from outside. Inside a footprint (user 2026-11-04) walls and props take
    // the sight mask and the dim like the ground, so a closed room reads as a
    // blind spot and an open door lights only what sight reaches.
    const roofs = new Set();
    for (const building of map.buildings || []) building.userData.roof?.traverse((o) => roofs.add(o));
    map.root.traverse((o) => {
      if (!o.isMesh) return;
      const roof = roofs.has(o),
        wall = !roof && (Boolean(o.userData.occluder) || o.userData.playerOcclusionKind === "building-facade");
      // One simple rule: only ground/ground-cover receives the visibility mask.
      // Solid models keep natural lighting plus range shading, never an extra
      // player-origin shadow projected onto their own surface.
      const receiveOcclusion = !o.userData.foliage && o.userData.visionMask !== false &&
        (Boolean(o.userData.visionTerrain) || !o.castShadow || Boolean(o.userData.groundOverlay));
      const apply = (original) => {
        if (!original) return original;
        const custom = Boolean(original.isShaderMaterial);
        const worldHook = "/* player-vision: world */", colorHook = "/* player-vision: color */";
        if (custom && (!receiveOcclusion || original.isRawShaderMaterial ||
            !original.vertexShader.includes(worldHook) || !original.fragmentShader.includes(colorHook))) return original;
        const maskKey = masked ? `${receiveOcclusion}-${roof}-${wall}` : "full";
        const key = `${original.uuid}:${maskKey}`;
        if (this.materials.has(key)) return this.materials.get(key);
        const mat = cloneSharingUniforms(original),
          priorCompile = original.onBeforeCompile,
          priorKey = original.customProgramCacheKey.bind(original);
        mat.onBeforeCompile = (shader, renderer) => {
          priorCompile.call(original, shader, renderer);
          Object.assign(shader.uniforms, this.uniforms);
          shader.vertexShader = shader.vertexShader
            .replace(
              "#include <common>",
              "#include <common>\nvarying vec3 vViewWorld;",
            )
            .replace(
              custom ? worldHook : "#include <project_vertex>",
              custom ? "vViewWorld = viewWorld;" : `vec4 viewLocal = vec4(transformed,1.0);
#ifdef USE_INSTANCING
viewLocal = instanceMatrix * viewLocal;
#endif
#ifdef USE_BATCHING
viewLocal = batchingMatrix * viewLocal;
#endif
vViewWorld = (modelMatrix * viewLocal).xyz;
#include <project_vertex>`,
            );
          shader.fragmentShader = shader.fragmentShader
            .replace(
              "#include <common>",
              `#include <common>
varying vec3 vViewWorld;
${masked ? `uniform vec3 viewPlayer;
uniform vec2 viewForward;
uniform vec4 viewExtra;
uniform vec2 viewExtraForward,viewExtraFeather;
uniform float viewRange,viewNear,viewCos,viewDim;
${VISION_MASK_SHADER}` : ""}
${INDOOR_SHADER}
${AMBIENT_FIELD_SHADER}`,
            )
            .replace(
              "#include <lights_fragment_begin>",
              THREE.ShaderChunk.lights_fragment_begin.replace(
                /\? (getShadow\( directionalShadowMap\[ i \][^;]*\)) : 1\.0;/,
                "? indoorShadow( $1 ) : 1.0;"),
            );
          const sight = `
${masked ? `vec2 viewDelta = vViewWorld.xz - viewPlayer.xz;
float viewDistance = length(viewDelta);
float viewFacing = dot(viewDelta/max(viewDistance,0.001),viewForward);
float viewCircle = 1.0-smoothstep(viewNear,viewNear+1.1,viewDistance);
float viewFan = smoothstep(viewCos-.11,viewCos+.07,viewFacing);
float viewFar = 1.0-smoothstep(viewRange-5.0,viewRange+1.0,viewDistance);
float viewVisible = 1.0-(1.0-viewCircle)*(1.0-viewFan*viewFar);
vec2 extraDelta = vViewWorld.xz-viewExtra.xy;
float extraDistance = length(extraDelta);
float extraFacing = dot(extraDelta/max(extraDistance,.001),viewExtraForward);
if(viewExtra.z>0.) {
 float extraVisible = (1.-smoothstep(viewExtra.z-max(fwidth(extraDistance),viewExtraFeather.x),viewExtra.z,extraDistance))
  *smoothstep(viewExtra.w,viewExtra.w+max(fwidth(extraFacing),viewExtraFeather.y),extraFacing);
 viewVisible = max(viewVisible,extraVisible);
}
${receiveOcclusion ? `
if(viewVisible>.001)viewVisible*=1.0-viewMaskAt(vViewWorld.xz)*.85;
` : roof ? "" : `
// Solid surfaces indoors read the mask a step out along their face normal
// (the floor in front of the face), not under the face itself.
float viewInside=indoorAt(vViewWorld);
vec3 viewNormal=normalize(cross(dFdx(vViewWorld),dFdy(vViewWorld)));
if(dot(viewNormal,cameraPosition-vViewWorld)<0.)viewNormal=-viewNormal;
if(viewVisible>.001&&viewInside>0.)viewVisible*=1.0-viewMaskAt(vViewWorld.xz+viewNormal.xz*.3)*.85;
${wall ? "viewVisible=mix(1.0,viewVisible,viewInside);" : ""}`}
${roof ? "" : `float viewShade=mix(viewDim,1.0,viewVisible);
${custom ? "viewColor" : "gl_FragColor"}.rgb*=mix(vec3(.95,.97,1.0),vec3(1.0),viewVisible)*viewShade;`}` : ""}
${custom ? "viewColor" : "gl_FragColor"}.rgb*=1.0-viewAmbientAt(vViewWorld);
`;
          // The sight and ambient shading go in before the fog (engine/core/fog.js beforeFog).
          shader.fragmentShader = custom ? shader.fragmentShader.replace(colorHook, sight) : beforeFog(shader.fragmentShader, sight);
        };
        mat.customProgramCacheKey = () => priorKey() + `-player-ground-mask-v17-${maskKey}-${custom}`;
        if (supportsInstanceShader(original)) allowInstanceShader(mat);
        mat.needsUpdate = true;
        this.materials.set(key, mat);
        return mat;
      };
      const original = o.material;
      o.material = Array.isArray(original)
        ? original.map(apply)
        : apply(original);
      this.originals.push({ o, original });
    });
    this.clock = document.createElement("div");
    this.clock.className = "field-clock";
    document.body.append(this.clock);
    this.update(0);
    if (diagnostics) console.info("[REEDLINE VISION SETUP] " + JSON.stringify({
      depthMs:Number((depthReady-setupStart).toFixed(2)),
      floorMs:Number((floorReady-depthReady).toFixed(2)),
      materialsAndInitialUpdateMs:Number((performance.now()-floorReady).toFixed(2)),
    }));
  }
  contains(position) {
    if (this.visibility && !this.visibility.isRoomVisible(position)) return false;
    const p = this.player.root.position;
    return visionContains(position.x, position.z, p.x, p.z,
      actorFrame(this.player).viewYaw, this.near, this.range, this.halfAngle, this.extra);
  }
  prepareFirstDraw() {
    if (this.firstDrawPrepared) return;
    // Loading-only recapture after resource warmup. Use the same full depth
    // path as movement, with the final restored position/heading unchanged.
    this.depth?.invalidate();
    this.update(0, false);
    this.firstDrawPrepared = true;
  }
  // Per building: world centre, yaw (cos, sin), half sizes, floor and roof y.
  buildIndoorMap(map) {
    this.indoorRooms = [];
    const min = new THREE.Vector2(Infinity, Infinity), max = new THREE.Vector2(-Infinity, -Infinity);
    for (const building of map.buildings || []) {
      const bounds = building.userData.bounds;
      if (!bounds || this.indoorRooms.length >= INDOOR_MAX) continue;
      const at = building.getWorldPosition(new THREE.Vector3()),
        angle = new THREE.Euler().setFromQuaternion(building.getWorldQuaternion(new THREE.Quaternion()), "YXZ").y,
        room = { x: at.x, z: at.z, c: Math.cos(angle), s: Math.sin(angle), hw: bounds.w / 2, hd: bounds.d / 2,
          reach: Math.hypot(bounds.w, bounds.d) / 2, floor: at.y - 0.5, roof: at.y + (building.userData.roof?.position.y ?? 3) };
      min.set(Math.min(min.x, at.x - room.reach), Math.min(min.y, at.z - room.reach));
      max.set(Math.max(max.x, at.x + room.reach), Math.max(max.y, at.z + room.reach));
      this.indoorRooms.push(room);
    }
    // An interior map (the shelter) is one room over its whole footprint
    // (maps are centred on the origin): no sun shadow anywhere inside.
    if (map.interior) {
      const room = { x: 0, z: 0, c: 1, s: 0, hw: map.width / 2, hd: map.depth / 2,
        reach: Math.hypot(map.width, map.depth) / 2, floor: -1, roof: 20 };
      min.set(Math.min(min.x, -room.reach), Math.min(min.y, -room.reach));
      max.set(Math.max(max.x, room.reach), Math.max(max.y, room.reach));
      this.indoorRooms.push(room);
    }
    if (!this.indoorRooms.length) min.set(0, 0), max.set(1, 1);
    const width = Math.ceil((max.x - min.x) / INDOOR_TEXEL), height = Math.ceil((max.y - min.y) / INDOOR_TEXEL),
      data = new Uint8Array(width * height);
    this.indoorRooms.forEach((room, i) => {
      const cell = (v, origin, size) => Math.min(size - 1, Math.max(0, Math.floor((v - origin) / INDOOR_TEXEL)));
      for (let z = cell(room.z - room.reach, min.y, height); z <= cell(room.z + room.reach, min.y, height); z++)
        for (let x = cell(room.x - room.reach, min.x, width); x <= cell(room.x + room.reach, min.x, width); x++)
          if (this.insideRoom(room, min.x + (x + 0.5) * INDOOR_TEXEL, min.y + (z + 0.5) * INDOOR_TEXEL)) data[z * width + x] = i + 1;
    });
    this.indoorTexture = new THREE.DataTexture(data, width, height, THREE.RedFormat);
    this.indoorTexture.minFilter = this.indoorTexture.magFilter = THREE.NearestFilter;
    this.indoorTexture.needsUpdate = true;
    return {
      indoorMap: { value: this.indoorTexture },
      indoorArea: { value: new THREE.Vector4(min.x, min.y, width * INDOOR_TEXEL, height * INDOOR_TEXEL) },
      indoorHeight: { value: Array.from({ length: INDOOR_MAX }, (_, i) =>
        new THREE.Vector2(this.indoorRooms[i]?.floor ?? 0, this.indoorRooms[i]?.roof ?? 0)) },
    };
  }
  insideRoom(room, x, z) {
    return insideVisionRoom(room, x, z);
  }
  // Same footprint test as INDOOR_SHADER; receiveShadow is a uniform, so
  // flipping it never recompiles.
  indoorAt(p) {
    return this.indoorRooms.some((room) => p.y > room.floor && p.y < room.roof && this.insideRoom(room, p.x, p.z));
  }
  updateActorIndoor(root) { this.shadeActor(root, this.indoorAt(root.position)); }
  shadeActor(root, indoor) {
    if (this.actorIndoor.get(root) === indoor) return;
    this.actorIndoor.set(root, indoor);
    root.traverse((o) => {
      if (o.isMesh && !o.userData.outline && !o.userData.noReceiveShadow) o.receiveShadow = !indoor;
    });
  }
  // Runs fn with every unit (and `roots`, the spawn samples) outdoors, then
  // with every one indoors: the two draw in separate batches, each of which
  // must hold them all (raid-render-warmup.js). Each is then as it stands.
  eachShade(roots, fn) {
    const units = [this.player.root, ...this.render.actorRoots, ...roots];
    for (const indoor of this.indoorRooms.length ? [false, true] : [false]) {
      for (const root of units) this.shadeActor(root, indoor);
      fn();
    }
    for (const root of units) this.updateActorIndoor(root);
  }
  update(dt = 0, reportFacing = true) {
    const hour = this.session.clockHour;
    // Indoor maps (and interiors such as the shelter) keep one fixed light
    // level; the clock only drives outdoors.
    const interior = this.map.indoor || this.map.interior;
    const daylight = daylightAt(hour, interior, this.map.indoorLight);
    this.daylight = daylight;
    for (const root of [this.player.root, ...this.render.actorRoots]) this.updateActorIndoor(root);
    this.ambient.refresh();
    const { range, near, halfAngle } = visionRange(daylight, sightKind(this.map), this.map.width, this.map.depth);
    this.range = range;
    this.near = near;
    this.halfAngle = halfAngle;
    const u = this.uniforms,
      p = this.player.root.position;
    u.viewPlayer.value.copy(p);
    u.viewForward.value.set(
      Math.sin(actorFrame(this.player).viewYaw),
      Math.cos(actorFrame(this.player).viewYaw),
    );
    u.viewRange.value = this.range;
    u.viewNear.value = this.near;
    u.viewCos.value = Math.cos(this.halfAngle);
    const vehicle = this.player.vehicle, extra = vehicle?.spec.vision;
    this.extra = extra ? { x: vehicle.x, z: vehicle.z, yaw: vehicle.yaw,
      range: extra.range, halfAngle: extra.angle * Math.PI / 360 } : null;
    u.viewExtra.value.set(vehicle?.x || 0, vehicle?.z || 0, extra?.range || 0, Math.cos(this.extra?.halfAngle || 0));
    u.viewExtraForward.value.set(Math.sin(vehicle?.yaw || 0), Math.cos(vehicle?.yaw || 0));
    u.viewExtraFeather.value.set(extra?.feather?.[0] || 0, extra?.feather?.[1] || 0);
    u.viewDim.value = THREE.MathUtils.lerp(0.52, 0.7, daylight);
    this.ambient.setEnabled(settings.graphics.ambient);
    this.render.sun.intensity =
      this.baseLight.sun * THREE.MathUtils.lerp(0.12, 1, daylight);
    this.render.sky.intensity =
      this.baseLight.sky * THREE.MathUtils.lerp(0.48, 1, daylight);
    this.render.envLight.intensity = this.baseLight.env * THREE.MathUtils.lerp(0.1 / 0.32, 1, daylight);
    this.render.fill.intensity =
      this.baseLight.fill * THREE.MathUtils.lerp(0.5, 1, daylight);
    if (!interior) this.render.setSunHour(hour, daylight);
    const label = `${String(Math.floor(hour)).padStart(2, "0")}:${String(Math.floor((hour % 1) * 60)).padStart(2, "0")}<small>${interior ? "실내" : `${daylight > 0.65 ? "낮" : daylight < 0.3 ? "밤" : hour < 12 ? "동틀 무렵" : "해 질 무렵"} · ${mapFor(this.map.id).weather || "야외"}`}</small>`;
    if (this.clock.innerHTML !== label) this.clock.innerHTML = label;
    // The inventory panel covers the clock's corner; it would show through.
    // A map with a fixed hour (procedural field) has no clock to read.
    setHidden(this.clock, Boolean(this.player.inventoryOpen) || rulesOf(this.map).fixedHour !== undefined);
    if (!this.depth) return;
    this.eye.copy(p).y += this.player.crouched ? 1.48 : 1.7;
    const floorChanged = this.floor.update(this.player.crouched ? 1.48 : 1.7);
    const diagnosticState = reportFacing && this.facingDiagnostics;
    const diagnosticHeadingChange = diagnosticState &&
      Math.abs(Math.atan2(Math.sin(this.player.root.rotation.y - diagnosticState.initialYaw),
        Math.cos(this.player.root.rotation.y - diagnosticState.initialYaw))) > 0.01;
    const priorEye = diagnosticState &&
      (diagnosticState.stage !== "heading-change" || diagnosticHeadingChange)
      ? this.depth.eye.toArray() : null;
    this.depth.update(this.eye);
    if (this.depth.lastPassCount || floorChanged) this.mask.update(this.depth.eye);
    if (reportFacing) this.reportInitialFacing(priorEye);
  }

  reportInitialFacing(priorEye) {
    const state = this.facingDiagnostics;
    if (!state) return;
    const yaw = this.player.root.rotation.y;
    if (state.stage === "heading-change" &&
        Math.abs(Math.atan2(Math.sin(yaw - state.initialYaw),
          Math.cos(yaw - state.initialYaw))) <= 0.01) return;
    const number = value => Number(value.toFixed(5));
    const vector = value => value.toArray().map(number);
    const { root } = this.player,
      { camera, renderer } = this.render;
    const forward = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    const projectedOrigin = root.position.clone().add(new THREE.Vector3(0, 1.05, 0));
    const ui = this.render.worldUI, originAt = ui.point(projectedOrigin);
    const screenDirection = direction => {
      const tip = ui.point(projectedOrigin.clone().add(direction));
      return [number(tip.x - originAt.x), number(tip.y - originAt.y)];
    };
    // Read the previous world draw's actual GPU uniforms, if that material has
    // compiled. These are evidence only: no bindings, input or state are changed.
    const previousDrawGpu = [], seenPrograms = new Set();
    let depthWriterGpu = null, depthSamples = null, depthReadbackError = null;
    try {
      const gl = renderer.getContext();
      const uniform = (program, name) => {
        const location = gl.getUniformLocation(program.program, name);
        if (location === null) return null;
        const value = gl.getUniform(program.program, location);
        return typeof value === "number" ? number(value) :
          value === null ? null : Array.from(value).map(number);
      };
      for (const material of this.materials.values()) {
        const program = renderer.properties.get(material).currentProgram;
        if (!program?.program || seenPrograms.has(program.id)) continue;
        seenPrograms.add(program.id);
        const gpuForward = uniform(program, "viewForward");
        if (gpuForward === null) continue;
        previousDrawGpu.push({
          program: program.id,
          forward: gpuForward, player: uniform(program, "viewPlayer"),
          eye: uniform(program, "viewEye"),
          range: uniform(program, "viewRange"), near: uniform(program, "viewNear"),
          cos: uniform(program, "viewCos"), dim: uniform(program, "viewDim"),
          maskSampler: uniform(program, "viewMask"),
        });
      }
      const program = renderer.properties.get(this.depth.material).currentProgram;
      if (program?.program) depthWriterGpu = {
        eye: uniform(program, "eye"), far: uniform(program, "depthFar"),
      };
    } catch { /* Diagnostics never interrupt the game or a context recovery. */ }
    const target = renderer.getRenderTarget(),
      face = renderer.getActiveCubeFace(), level = renderer.getActiveMipmapLevel();
    try {
      const floorHeight = (x, z) => {
        const n = this.floor.size, values = this.floor.values;
        const px = THREE.MathUtils.clamp((x / this.floor.width + 0.5) * n - 0.5, 0, n - 1),
          pz = THREE.MathUtils.clamp((z / this.floor.depth + 0.5) * n - 0.5, 0, n - 1),
          ix = Math.floor(px), iz = Math.floor(pz), fx = px - ix, fz = pz - iz,
          nx = Math.min(ix + 1, n - 1), nz = Math.min(iz + 1, n - 1);
        return THREE.MathUtils.lerp(
          THREE.MathUtils.lerp(values[iz * n + ix], values[iz * n + nx], fx),
          THREE.MathUtils.lerp(values[nz * n + ix], values[nz * n + nx], fx), fz);
      };
      // A cube face's clip space (engine/lib/geometry/viewport.js), as { x, y, z }.
      const clipPoint = (face, p) => { const c = viewportPoint(captureViewport(face, 1, 1), p); return { x: c.ndcX, y: c.ndcY, z: c.z }; };
      const readDepth = (renderTarget, ndc, cubeFace) => {
        const x = THREE.MathUtils.clamp(Math.floor((ndc.x * 0.5 + 0.5) * renderTarget.width), 0, renderTarget.width - 1),
          y = THREE.MathUtils.clamp(Math.floor((ndc.y * 0.5 + 0.5) * renderTarget.height), 0, renderTarget.height - 1),
          rgba = new Uint8Array(4);
        renderer.readRenderTargetPixels(renderTarget, x, y, 1, 1, rgba, cubeFace);
        const depth = (rgba[0] / 256 + rgba[1] / 65536 + rgba[2] / 16777216 +
          rgba[3] / (255 * 16777216)) * this.depth.uniforms.viewDepthFar.value;
        return { pixel: [x, y], rgba: Array.from(rgba), depth: number(depth) };
      };
      // Read the stored depth texel under five floor receivers.
      depthSamples = [["initial-center-3", state.initialYaw, 3], ["initial-center-6", state.initialYaw, 6],
        ["initial-center-12", state.initialYaw, 12], ["cube-seam-43deg-4", THREE.MathUtils.degToRad(43), 4],
        ["cube-seam-47deg-4", THREE.MathUtils.degToRad(47), 4]].map(([label, angle, planar]) => {
        const receiver = new THREE.Vector3(state.initialPlayer[0] + Math.sin(angle) * planar, 0,
          state.initialPlayer[2] + Math.cos(angle) * planar);
        receiver.y = floorHeight(receiver.x, receiver.z) + this.floor.uniforms.viewEyeOffset.value;
        const delta = receiver.clone().sub(this.depth.eye), distance = delta.length();
        const absolute = [Math.abs(delta.x), Math.abs(delta.y), Math.abs(delta.z)];
        const axis = absolute[0] >= absolute[1] && absolute[0] >= absolute[2] ? 0 :
          absolute[1] >= absolute[2] ? 1 : 2;
        const cubeFace = axis * 2 + (delta.getComponent(axis) < 0 ? 1 : 0);
        const playerDelta = receiver.clone().sub(root.position), currentPlanar = Math.hypot(playerDelta.x, playerDelta.z);
        const currentFacing = (playerDelta.x * Math.sin(yaw) + playerDelta.z * Math.cos(yaw)) / currentPlanar;
        const circle = 1 - THREE.MathUtils.smoothstep(currentPlanar, this.near, this.near + 1.95),
          fan = THREE.MathUtils.smoothstep(currentFacing, Math.cos(this.halfAngle) - 0.22,
            Math.cos(this.halfAngle) + 0.13),
          far = 1 - THREE.MathUtils.smoothstep(currentPlanar, this.range - 5, this.range + 1);
        return { label, receiver: vector(receiver), distance: number(distance), currentPlanar: number(currentPlanar),
          circle: number(circle), fan: number(fan), visibleBeforeOcclusion: number(1 - (1 - circle) * (1 - fan * far)),
          cubeFace, depth: readDepth(this.depth.target,
            clipPoint(this.depth.camera.children[cubeFace], receiver), cubeFace) };
      });
    } catch (error) { depthReadbackError = String(error?.message || error); }
    finally {
      try { renderer.setRenderTarget(target, face, level); }
      catch { /* A lost context must not turn diagnostics into a gameplay error. */ }
    }
    console.info("[REEDLINE VISION FACING] " + JSON.stringify({
      stage: state.stage, map: this.map.id, yaw: number(yaw),
      player: vector(root.position),
      visualMatrixPlayer: vector(new THREE.Vector3().setFromMatrixPosition(root.matrixWorld)),
      logicalForward: vector(forward),
      visualMatrixForward: vector(new THREE.Vector3(0, 0, 1).transformDirection(root.matrixWorld)),
      fanForward: vector(this.uniforms.viewForward.value),
      eye: vector(this.depth.eye), depthPasses: this.depth.lastPassCount,
      camera: vector(camera.position), cameraTarget: vector(this.render.target),
      cameraYaw: number(this.render.yaw), cameraRevision: this.render.revision,
      playerScreen: [number(originAt.x), number(originAt.y)],
      forwardScreenDelta: screenDirection(forward),
      nominalZScreenDelta: screenDirection(new THREE.Vector3(0, 0, 1)),
      pointerInside: Boolean(this.player.input.pointer.inside), previousDrawGpu,
      priorDepthEye: priorEye?.map(number) || null,
      depthWriterGpu, depthSamples, depthReadbackError,
    }));
    if (state.stage === "initialized") {
      state.initialYaw = yaw;
      state.stage = "first-update";
    } else if (state.stage === "first-update") state.stage = "heading-change";
    else this.facingDiagnostics = null;
  }

  dispose() {
    for (const { o, original } of this.originals) o.material = original;
    for (const mat of this.materials.values()) mat.dispose();
    this.indoorTexture.dispose();
    this.depth?.dispose();
    this.floor?.dispose();
    this.mask?.dispose();
    this.ambient.dispose();
    this.clock.remove();
    this.render.sun.intensity = this.baseLight.sun;
    this.render.sky.intensity = this.baseLight.sky;
    this.render.fill.intensity = this.baseLight.fill;
    this.render.envLight.intensity = this.baseLight.env;
  }
}
