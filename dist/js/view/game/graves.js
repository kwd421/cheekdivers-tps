import { graveRequest, graveYaw, graveFadeWaiting, graveOpacity, graveRise, graveMarkTime } from "./grave-rules.js";
import * as THREE from "three";
import { attachOutlines } from "../../engine/render/actors/outline.js";
import { SHADOW_LAYER } from "../../engine/render/shadow-proxy.js";
import { createBackpack } from "../actors/wearables.js";
import { inkArtwork } from "../core/generated-artwork.js";
import { MARKER_MEDIA, flagMaterial } from "../actors/media.js";
import { cloneLookVariant } from "./occlusion-stencil.js";
import { preparedInWorld } from "../core/world-marks.js";
import { defineRuntimeWarmup } from "../core/raid-render-warmup.js";
import { acquireRuntimeObject, defineRuntimeObject, releaseRuntimeObject } from "../core/runtime-objects.js";
import { rulesOf } from "../../content/games/rules-of.js";

// Markers where someone fell (MARKERS): a fallen enemy leaves its backpack
// with a flag in it, Monatium's (user, 2026-11-02, from the setting's flag
// sheet; first a white surrender flag, 2026-10-28; lighter than keeping
// the posed body, which fades away); the player's gear left behind is
// Butter's pochette lying where she fell (the low-poly grave is kept for
// later). A fresh kill also flashes a crisp red X where it fell, standing up
// and facing the screen (a camera-facing billboard at waist height, drawn
// over the scene).
const X_ARM = 2.2, X_HEIGHT = 0.7;
// A fallen body fades out over FADE_SECONDS once FADE_DELAY s have passed
// (the death hit's flash has let go of its materials by then), then hides.


const stone = new THREE.MeshLambertMaterial({ color: "#a3a7a0" });
const dirt = new THREE.MeshLambertMaterial({ color: "#6b5640" });
const slab = (() => {
  const w = 0.3, h = 0.5, shape = new THREE.Shape();
  shape.moveTo(-w, 0);
  shape.lineTo(-w, h);
  shape.absarc(0, h, w, Math.PI, 0, true);
  shape.lineTo(w, 0);
  shape.lineTo(-w, 0);
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: false, curveSegments: 5 });
  geometry.translate(0, 0, -0.08);
  return geometry;
})();
const mound = new THREE.SphereGeometry(0.5, 12, 5, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.28, 1.5);
// The surrender: a pack with Monatium's flag on a pole (m; 3:2 like the flag,
// hoist at the pole).
const BACKPACK_HEIGHT = 0.5, POLE = 0.62, FLAG = [0.34, 0.22], PACK_BACK = -0.36;
const flagPole = new THREE.CylinderGeometry(0.012, 0.012, POLE, 6);
const flagCloth = new THREE.BoxGeometry(FLAG[0], FLAG[1], 0.01);
const poleWood = new THREE.MeshLambertMaterial({ color: "#6b5640" });

// The courier's own pack, BACKPACK_HEIGHT m long, lying on its back (the
// side worn against the body, +Z, down) with its bottom on the ground.
function courierPack() {
  const pack = createBackpack(new THREE.Group(), "#ae9970"), turned = new THREE.Group(), holder = new THREE.Group();
  // Off a body its shoulder straps would wrap nothing: only the bag itself,
  // behind its back panel (wearer's z under PACK_BACK), is kept.
  const centre = new THREE.Vector3(), straps = [];
  pack.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry.computeBoundingBox();
    o.geometry.boundingBox.getCenter(centre);
    o.updateMatrix();
    if (centre.applyMatrix4(o.matrix).z > PACK_BACK) straps.push(o);
  });
  for (const o of straps) o.removeFromParent();
  turned.rotation.x = Math.PI / 2;
  turned.add(pack);
  const k = BACKPACK_HEIGHT / new THREE.Box3().setFromObject(pack).getSize(new THREE.Vector3()).y;
  pack.scale.setScalar(k);
  turned.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(turned);
  box.getCenter(centre);
  turned.position.set(-centre.x, -box.min.y, -centre.z);
  holder.add(turned);
  holder.userData.top = box.max.y - box.min.y;
  return holder;
}

// Markers by name: build() makes one facing the camera (+Z toward it);
// appear "rise" lifts it out of the ground, "stand" is just there.
const MARKERS = {
  grave: {
    build() {
      const grave = new THREE.Group();
      // Headstone behind the mound from the camera's view, a little askew.
      const head = new THREE.Mesh(slab, stone);
      head.position.set(0, 0, -0.5);
      head.rotation.set(-0.05, 0, 0);
      head.castShadow = head.receiveShadow = true;
      const earth = new THREE.Mesh(mound, dirt);
      earth.receiveShadow = true;
      grave.add(head, earth);
      return grave;
    },
  },
  pouch: {
    build() {
      const marker = new THREE.Group(), pouch = MARKER_MEDIA.pouch();
      // Lying back on the ground, its face up to the camera, twice the
      // plush's size (user, 2026-10-28).
      pouch.rotation.x = -0.9;
      pouch.scale.setScalar(2);
      pouch.position.y = 0.26;
      marker.add(pouch);
      return marker;
    },
  },
  // What an enemy leaves: its pack, standing, the flag stuck in it.
  surrender: {
    build() {
      const marker = new THREE.Group(), pack = courierPack(), top = pack.userData.top;
      // The flag stands up out of the lying pack.
      const pole = new THREE.Mesh(flagPole, poleWood), flag = new THREE.Mesh(flagCloth, flagMaterial);
      pole.position.set(0.08, top + POLE / 2 - 0.08, 0.05);
      flag.position.set(0.08 + FLAG[0] / 2, top + POLE - 0.08 - FLAG[1] / 2, 0.05);
      pole.castShadow = flag.castShadow = true;
      marker.add(pack, pole, flag);
      // Half again its size (user, 2026-10-28).
      marker.scale.setScalar(1.5);
      return marker;
    },
  },
};

// One fountain-pen stroke (user, 2026-10-28): sharp where the nib lands and
// where it lifts, fullest a third along; vivid red with a deeper red rim
// inside a dark ink outline, as every object has.
const streak = (() => {
  const W = 512, H = 64, tile = inkArtwork.reserve(W, H);
  tile.paint(ctx => {
    // Half-width (px) along the stroke, u 0..1: pointed at both ends.
    const half = (u) => H * 0.36 * Math.pow(Math.sin(Math.PI * Math.min(1, u * 1.5 / (1 + u * 0.5))), 0.75);
    const shape = (scale) => {
      ctx.beginPath();
      for (let x = 12; x <= W - 6; x += 2) ctx.lineTo(x, H / 2 - half((x - 12) / (W - 18)) * scale);
      for (let x = W - 6; x >= 12; x -= 2) ctx.lineTo(x, H / 2 + half((x - 12) / (W - 18)) * scale);
      ctx.closePath();
    };
    ctx.lineJoin = "round";
    shape(1);
    ctx.lineWidth = 8;
    ctx.strokeStyle = "#2c0810";
    ctx.stroke();
    ctx.fillStyle = "#a00a1e";
    ctx.fill();
    shape(0.72);
    ctx.fillStyle = "#ec122a";
    ctx.fill();
  });
  return tile;
})();

// The rigid marker copies share geometry, materials and the outline's
// render hook. The reserve needs a separate transform and visibility for
// each grave, even though the packs all use the same artwork.
function markerTemplate(build) {
  const root = build();
  attachOutlines(root);
  root.traverse(object => {
    if (object.geometry) object.geometry.userData.shared = true;
    if (Array.isArray(object.material)) {
      for (const material of object.material) material.userData.shared = true;
    } else if (object.material) object.material.userData.shared = true;
  });
  return root;
}
function prepareMarkerCopy(source, target) {
  if (Object.hasOwn(source, "onBeforeRender")) target.onBeforeRender = source.onBeforeRender;
  for (let i = 0; i < source.children.length; i++) prepareMarkerCopy(source.children[i], target.children[i]);
}
for (const [kind, marker] of Object.entries(MARKERS)) {
  let template;
  marker.pool = defineRuntimeObject(raid => kind === "surrender" ? Math.max(128, raid?.ai.enemies.length ?? 0) : 8, () => {
    template ??= markerTemplate(marker.build);
    const built = template.clone();
    prepareMarkerCopy(template, built);
    built.userData.rise = { grave: built, age: 0, y: 0 };
    return built;
  });
}

// The kill X: two pen strokes (normal blend, so they stay red on bright
// ground), drawn on top so walls and bodies never cut them; the second starts
// at the other top corner, as a hand writes an X. In third person it stands in
// the world (core/world-marks.js). Not tone-mapped: the ink
// keeps its red instead of washing to pink.
const xArm = new THREE.PlaneGeometry(X_ARM, X_ARM * 0.2);
xArm.userData.shared = true;
const markMaterial = new THREE.MeshBasicMaterial({ name: "Downed actor X", map: streak.page.texture,
  transparent: true, depthWrite: false, depthTest: false, toneMapped: false });
const streakView = streak.view();
streakView.userData.shared = true;
// A game whose rules say `fallMarks: false` gets none: no pool is built and
// flash() finds none to show.
const killMarks = defineRuntimeObject(raid => raid && rulesOf(raid.ai.map).fallMarks === false ? 0 : Math.max(32,
  (raid?.ai.enemies.length ?? 0) + (raid?.ai.view.spawnModels?.capacity ?? 0)), () => {
  const group = new THREE.Group();
  const material = markMaterial.clone();
  material.map = streakView;
  material.opacity = 0;
  for (const a of [-Math.PI / 4, -Math.PI * 3 / 4]) {
    const arm = new THREE.Mesh(xArm, material);
    arm.rotation.z = a;
    arm.renderOrder = 7;
    group.add(arm);
  }
  group.userData.mark = { group, material, age: 0 };
  return group;
}, { prepared: preparedInWorld(0.6) });

// Warm the same material instances that will be swapped during play.
const preparedFades = new WeakMap();
defineRuntimeWarmup(() => new THREE.Group(), (_, render) => {
  const bodies = [];
  render.scene.traverse(root => {
    const state = preparedFades.get(root);
    if (!state) return;
    bodies.push(state);
    for (const { mesh, material } of state.parts) mesh.material = material;
  });
  render.renderer.compile(render.scene, render.camera);
  return () => { for (const state of bodies) for (const part of state.parts) part.mesh.material = part.original; };
});

export class Graves {
  constructor(render, world) {
    this.render = render;
    this.world = world;
    this.root = new THREE.Group();
    this.root.name = "Graves";
    render.scene.add(this.root);
    this.rising = [];
    this.surrender = [];
    this.marks = [];
    this.fading = [];
    this.prepared = new Map();
    this.floorHeight = (x, z) => world.floorAt(x, z).y;
    this.request = {};
  }
  // A `kind` marker (MARKERS) where someone fell. fresh: it appears and the
  // kill X flashes; otherwise (a restored raid) it stands at once. kind
  // null: no marker, only the X.
  spawn(position, fresh, kind = "grave") {
    const request = graveRequest(position.x, position.z, fresh, kind, this.floorHeight, this.request);
    const scene = this.render.scene, pool = kind && MARKERS[kind].pool;
    let grave = pool ? acquireRuntimeObject(scene, pool) : null;
    if (!grave && kind === "surrender") {
      // An open-ended wave raid can outlive every reserved display marker.
      // Keep the most recent marks; the inventory still owns all loot.
      const oldest = this.surrender.shift();
      if (oldest) {
        releaseRuntimeObject(oldest);
        grave = acquireRuntimeObject(scene, pool);
      }
    }
    const { x, y, z, appear } = request;
    if (grave) {
      if (kind === "grave") grave.children[0].rotation.set(-0.08 + Math.random() * 0.06, 0, (Math.random() - 0.5) * 0.16);
      grave.rotation.y = graveYaw(this.render.yaw, Math.random());
      grave.position.set(x, y, z);
      this.root.add(grave);
      if (kind === "surrender") this.surrender.push(grave);
      if (fresh && appear === "rise") {
        grave.position.y = y - 0.8;
        const rise = grave.userData.rise;
        rise.y = y;
        rise.age = 0;
        this.rising.push(rise);
      }
    }
    if (fresh) this.flash(x, y, z);
    return grave;
  }
  prepareBody(root) {
    if (this.prepared.has(root)) return;
    const state = { root, age: 0, parts: [], materials: [], active: false, shadowOnly: false, enemy: null, onHidden: null, wreck: null };
    const copies = new Map();
    const seeThrough = (original) => {
      let material = copies.get(original);
      if (!material) {
        material = cloneLookVariant(original);
        material.transparent = true;
        material.userData.fullOpacity = original.opacity;
        copies.set(original, material);
        state.materials.push(material);
      }
      return material;
    };
    root.traverse(mesh => {
      if (!mesh.isMesh || !mesh.material) return;
      const original = mesh.material;
      const material = Array.isArray(original) ? original.map(seeThrough) : seeThrough(original);
      // A crew shares the wreck's fade, including meshes loaded into
      // its slot after assembly. Only the machine itself gets scorched.
      let branch = mesh;
      while (branch !== root && !branch.userData.keepWreckColor) branch = branch.parent;
      state.parts.push({ mesh, original, material, mask: mesh.layers.mask, keepWreckColor: branch.userData.keepWreckColor });
    });
    this.prepared.set(root, state);
    preparedFades.set(root, state);
  }
  disposeBody(root) {
    const state = this.prepared.get(root);
    if (!state) return;
    this.cancelFade(root);
    if (state.shadowOnly) this.setBodyOpacity(root, 1);
    if (state.active) this.restoreFade(state);
    for (const material of state.materials) material.dispose();
    this.prepared.delete(root);
    preparedFades.delete(root);
  }
  // Hold for the falling animation, then fade the same rig out.
  fadeAway(root, fresh, hold = 0, onHidden = null, enemy = null, wreck = enemy?.profile?.wreck) {
    const state = this.prepared.get(root);
    if (fresh && state) {
      state.age = -hold;
      state.wreck = wreck;
      state.enemy = enemy;
      state.onHidden = onHidden;
      this.fading.push(state);
    } else {
      root.visible = false;
      onHidden?.(enemy);
    }
  }
  restoreFade(state) {
    state.enemy?.model?.wreckPart?.restore();
    if (state.active) for (const { mesh, original, material } of state.parts) {
      if (mesh.material === material) mesh.material = original;
      if (state.wreck && material.userData?.charredMetal) material.emissive.copy(original.emissive);
      else if (state.wreck && material.color) material.color.copy(original.color);
    }
    state.active = false;
    state.enemy = state.onHidden = state.wreck = null;
  }
  cancelFade(root) {
    const index = this.fading.indexOf(this.prepared.get(root));
    if (index < 0) return;
    this.restoreFade(this.fading[index]);
    this.fading.splice(index, 1);
  }
  // Passing behind a prop changes the local camera only. Its shadow
  // remains on the ground even after the last bit of paint fades.
  setBodyOpacity(root, opacity) {
    const state = this.prepared.get(root);
    if (!state) return;
    if ((opacity <= 0) !== state.shadowOnly) {
      state.shadowOnly = opacity <= 0;
      for (const part of state.parts) {
        const { layers } = part.mesh;
        if (state.shadowOnly) { part.mask = layers.mask; layers.set(SHADOW_LAYER); }
        else layers.mask = part.mask;
      }
    }
    if (opacity >= 1 || opacity <= 0) {
      if (state.active) this.restoreFade(state);
      return;
    }
    this.applyFade(state, opacity);
  }
  applyFade(state, opacity) {
    if (!state.active) {
      for (const { mesh, material, original, keepWreckColor } of state.parts) {
        // Batched armour keeps its base colour. Only the emissive and
        // opacity channels follow a fading instance (instance-look.js).
        if (state.wreck && !keepWreckColor) {
          if (material.userData?.charredMetal) material.emissive.setScalar(state.wreck.tint);
          else material.color?.copy(original.color).multiplyScalar(state.wreck.tint);
        }
        mesh.material = material;
      }
      state.active = true;
    }
    for (const m of state.materials) m.opacity = m.userData.fullOpacity * opacity;
  }
  updateFading(dt) {
    let live = 0;
    for (const state of this.fading) {
      state.age += dt;
      if (state.age < dt) state.enemy?.model?.settleFall?.(state.age);
      if (state.root.userData.awaitLanding && state.age > 0) state.age = 0;
      // Char the already warmed fade materials as the impact flash clears,
      // and hold them at full opacity until the wreck is due to disappear.
      if (graveFadeWaiting(state.age + (state.wreck?.hold ?? 0))) { this.fading[live++] = state; continue; }
      const cookoff = state.wreck?.blast?.cookoff;
      if (cookoff && state.age + state.wreck.hold >= cookoff) {
        state.enemy?.model?.wreckPart?.pose(state.age + state.wreck.hold - cookoff, state.root,
          this.world.floorAt ? this.floorHeight : null);
      }
      const k = Math.min(1, graveOpacity(state.age));
      this.applyFade(state, k);
      if (k > 0) { this.fading[live++] = state; continue; }
      state.root.visible = false;
      const { enemy, onHidden } = state;
      this.restoreFade(state);
      onHidden?.(enemy);
    }
    this.fading.length = live;
  }
  flash(x, y, z) {
    const group = acquireRuntimeObject(this.render.scene, killMarks);
    if (!group) return;
    const mark = group.userData.mark;
    mark.age = 0;
    mark.material.opacity = 0;
    group.position.set(x, y + X_HEIGHT, z);
    group.quaternion.copy(this.render.camera.quaternion);
    group.scale.setScalar(0.7);
    this.root.add(group);
    this.marks.push(mark);
  }
  update(dt) {
    this.updateFading(dt);
    let rising = 0, marks = 0;
    for (const r of this.rising) {
      r.age += dt;
      const t = graveRise(r.age);
      r.grave.position.y = r.y - 0.8 * Math.pow(1 - t, 3);
      if (t < 1) this.rising[rising++] = r;
    }
    this.rising.length = rising;
    for (const m of this.marks) {
      m.age += dt;
      const t = graveMarkTime(m.age);
      if (t >= 1) { releaseRuntimeObject(m.group); continue; }
      // Pops in over 0.08 s, holds, then fades out.
      const pop = Math.min(1, m.age / 0.08);
      m.group.scale.setScalar(0.7 + 0.3 * pop);
      m.group.quaternion.copy(this.render.camera.quaternion);
      m.material.opacity = pop * (t < 0.45 ? 1 : Math.max(0, 1 - (t - 0.45) / 0.55));
      this.marks[marks++] = m;
    }
    this.marks.length = marks;
  }
  dispose() {
    for (let i = this.root.children.length - 1; i >= 0; i--) releaseRuntimeObject(this.root.children[i]);
    this.root.removeFromParent();
    this.surrender.length = 0;
    for (const fade of this.fading) this.restoreFade(fade);
    this.fading.length = 0;
    for (const root of this.prepared.keys()) this.disposeBody(root);
  }
}
