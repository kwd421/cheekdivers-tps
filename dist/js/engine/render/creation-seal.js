import * as THREE from "three";

// Creation seal: a live play frame makes no new render resources. Everything
// a raid can show is built and its shaders linked under the loading screen
// (view/core/raid-render-warmup.js); while a frame of a loaded raid or
// shelter runs (frame-loop.js open/close), each Object3D, Material,
// BufferGeometry, Texture or shader program three makes is a miss:
// - development builds throw at the call site (the `new` in the game code),
//   so a headless run fails where the object was made. A shader program
//   (made inside the renderer) is reported by the late-shader guard instead;
// - production builds make it on the spot and record it (counted by kind,
//   type and the first stack lines), nothing else.
// allow(fn) runs fn with creation permitted: a deliberate rebuild the player
// asked for (an option change), never effects or spawns. Programs it links
// (renderer.compile inside it) are passed by the dev late-shader guard too.
// While sealed the renderer does not wait on a program the driver is still
// linking: renderer.programFallback draws a mesh with an already linked
// stand-in of its colour, or skips the draw, until the real program is ready
// (Godot's ubershader fallback; tools/three-webgl.mjs patches three for it).
// The hook is three's (build patch); without it (the editor bundle) nothing
// is watched.
// Program churn: a material whose shader program three re-selects in full
// (getProgram, renderer.programReselect) in RESELECT_RUN live frames in a row
// pays that CPU every frame with nothing compiled: a pass drawing it with
// another light list (draw extra passes through ground-projection-scene.js
// renderThrough) or a material version bumped each frame (needsUpdate in an
// update loop). Development builds log a console error once per material (a
// headless run fails); production builds record it in report().reselects.
const watch = globalThis.__threeCreationWatch ||= { onCreate: null };
const MISS_LIMIT = 64;
export const RESELECT_RUN = 3;

// The code that called `new`: the first frames past this file and the
// constructor chain (three's classes and any subclass).
function callSite() {
  const lines = (new Error().stack || "").split("\n").slice(1).map(line => line.trim().replace(/^at /, ""));
  let i = 4; // callSite, record, the seal's onCreate, the watch slot
  while (i < lines.length && lines[i].startsWith("new ")) i++;
  return lines.slice(i, i + 3).join(" < ");
}

export class CreationSeal {
  constructor({ strict = Boolean(globalThis.__REEDLINE_DEV_API__) } = {}) {
    this.strict = strict;
    this.sealed = false;
    this.label = "";
    this.allowing = 0;
    // Shader programs linked inside allow(): the late-shader guard passes them.
    this.allowedPrograms = new WeakSet();
    // Every creation since the page loaded, by kind (the profiler's serial).
    this.created = { Object3D: 0, Material: 0, BufferGeometry: 0, Texture: 0, Program: 0 };
    this.misses = new Map();
    this.missed = 0;
    this.renderer = null;
    this.fallbacks = new Map();
    this.fallback = (material, object) => this.fallbackFor(material, object);
    this.frame = 0;
    this.churn = new WeakMap();
    this.reselected = 0;
    this.reselects = [];
    this.reselect = (material, object, lights) => this.onReselect(material, object, lights);
  }
  // Watches three's creations from now on (one seal per page).
  install(renderer = null) {
    watch.onCreate = (kind, object) => this.onCreate(kind, object);
    if (renderer) renderer.programReselect = this.reselect;
    // Without the parallel-compile extension every program reads as ready:
    // three links it at once as before.
    if (renderer?.extensions.has("KHR_parallel_shader_compile")) this.renderer = renderer;
    return this;
  }
  // A live frame of a loaded raid or shelter begins: label names it.
  open(label) {
    this.sealed = true;
    this.label = label;
    this.frame++;
    if (this.renderer) this.renderer.programFallback = this.fallback;
  }
  close() {
    this.sealed = false;
    if (this.renderer) this.renderer.programFallback = null;
  }
  allow(fn) {
    this.allowing++;
    try { return fn(); } finally { this.allowing--; }
  }
  onCreate(kind, object) {
    this.created[kind]++;
    if (this.allowing && kind === "Program") this.allowedPrograms.add(object);
    if (!this.sealed || this.allowing) return;
    this.record(kind, object);
    if (this.strict && kind !== "Program")
      throw new Error(`[REEDLINE MID-RAID CREATE] new ${object.constructor?.name || kind} (${kind}) in a live ${this.label} frame: build it under the loading screen (a runtime object pool) instead`);
  }
  record(kind, object) {
    this.missed++;
    const type = object.constructor?.name || kind, site = kind === "Program" ? object.name || "" : callSite();
    const key = kind + "|" + type + "|" + site;
    const miss = this.misses.get(key);
    if (miss) miss.count++;
    else if (this.misses.size < MISS_LIMIT) this.misses.set(key, { kind, type, site, label: this.label, count: 1 });
  }
  report() {
    return { missed: this.missed, misses: [...this.misses.values()], reselected: this.reselected, reselects: this.reselects };
  }
  onReselect(material, object, lights) {
    if (!this.sealed) return;
    this.reselected++;
    let run = this.churn.get(material);
    if (!run) this.churn.set(material, run = { last: this.frame, frames: 1, reported: false });
    else if (run.last !== this.frame) {
      run.frames = run.last === this.frame - 1 ? run.frames + 1 : 1;
      run.last = this.frame;
    }
    if (run.frames < RESELECT_RUN || run.reported) return;
    run.reported = true;
    const entry = { material: material.name || material.type, object: object?.name || object?.type || "",
      reason: lights ? "lights" : "version", label: this.label };
    if (this.reselects.length < MISS_LIMIT) this.reselects.push(entry);
    if (this.strict) console.error(`[REEDLINE SHADER RESELECT] ${entry.material} on "${entry.object}" re-selects its program every ${this.label} frame (${
      lights ? "drawn with another light list: draw the pass through renderThrough" : "material version changes each frame: set needsUpdate only on a real change"})`);
  }
  // The stand-in for a mesh whose own program is not linked yet: an unlit
  // copy of its colour (one per opacity mode), when that one is linked; else
  // the draw is skipped for this frame. Custom shaders, lines and points skip.
  fallbackFor(material, object) {
    if (!object.isMesh || material.isShaderMaterial || material.userData.programFallback) return null;
    const transparent = material.transparent === true;
    let fallback = this.fallbacks.get(transparent);
    if (!fallback) {
      fallback = this.allow(() => new THREE.MeshBasicMaterial({ transparent, fog: true }));
      fallback.userData.programFallback = true;
      this.fallbacks.set(transparent, fallback);
    }
    if (material.color) fallback.color.copy(material.color);
    else fallback.color.setRGB(1, 1, 1);
    fallback.opacity = material.opacity;
    return fallback;
  }
  // Under the loading screen: the stand-ins drawn on each geometry family the
  // raid uses (plain, skinned, instanced, batched), so their programs are
  // linked before any frame can need them. Returns the fixture root.
  fallbackFixture() {
    const root = new THREE.Group(), geometry = new THREE.BoxGeometry(0.01, 0.01, 0.01);
    for (const transparent of [false, true]) {
      const material = this.fallbackFor({ transparent, opacity: 1, userData: {} }, { isMesh: true });
      const bone = new THREE.Bone(), skinned = new THREE.SkinnedMesh(skinGeometry(), material);
      skinned.add(bone);
      skinned.bind(new THREE.Skeleton([bone]));
      const instanced = new THREE.InstancedMesh(geometry, material, 1);
      const coloured = new THREE.InstancedMesh(geometry, material, 1);
      coloured.setColorAt(0, new THREE.Color(1, 1, 1));
      const batched = new THREE.BatchedMesh(1, 24, 36, material);
      batched.addInstance(batched.addGeometry(geometry));
      const batchedColour = new THREE.BatchedMesh(1, 24, 36, material);
      batchedColour.setColorAt(batchedColour.addInstance(batchedColour.addGeometry(geometry)), new THREE.Color(1, 1, 1));
      root.add(new THREE.Mesh(geometry, material), skinned, instanced, coloured, batched, batchedColour);
    }
    return root;
  }
}

function skinGeometry() {
  const geometry = new THREE.BoxGeometry(0.01, 0.01, 0.01), count = geometry.attributes.position.count;
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(new Float32Array(count * 4).fill(0).map((_, i) => i % 4 ? 0 : 1), 4));
  return geometry;
}

export const creationSeal = new CreationSeal();
