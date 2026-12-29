import { actorFrame } from "../game/actor-snapshot.js";
import { contentText } from "../../content/pack.js";
// Holtzman field: the gate in holtzman-rules.js, and a coating on the courier.
// One MeshBasicMaterial is shared. Three compiles the skinned body and the
// rigid gun parts as two programs from it; every twin reads the same uniforms.
import * as THREE from "three";
import { defineRuntimeWarmup } from "../core/raid-render-warmup.js";
import { acquireRuntimeObject, defineRuntimeObject, releaseRuntimeObject } from "../core/runtime-objects.js";
import { SHIELD } from "../../rules/combat/holtzman-rules.js";
import { CHUNK_SECONDS, lostPop, lostTrail } from "../../ui/combat/combat-feedback-draw.js";
import { setBarFill, setHidden } from "../../engine/ui/core/dom.js";

// Metres off the surface. The courier radius is 0.48 (actors/courier.js);
// a hit that brings no contact point is placed this far from the chest.
const SHELL_GAP = 0.012;
const BODY_Y = 0.75; // Butter at 1.5 m (user 2026-11-06; 0.95 / 1.9 at 1.9 m)
const BODY_REACH = 0.45;
// The closing field rises from the feet to this height (m) over SHIELD.rise.
const BODY_TOP = 1.5;
// Up, the field is only a faint rim. A hit sends a wave over the whole
// field from where it struck, RIPPLE_REACH m across RIPPLE seconds.
const RIPPLE = 0.45 / 1.5, RIPPLE_REACH = 1.6;

export { SHIELD };

// A missed three.js chunk would leave a second copy of the body in place.
function replaceChunk(source, needle, replacement) {
  const next = source.replace(needle, replacement);
  if (next === source) throw new Error(`Holtzman shell shader is missing ${needle}`);
  return next;
}

export function createShellMaterial(uniforms) {
  const material = new THREE.MeshBasicMaterial({
    transparent: true, depthWrite: false, side: THREE.FrontSide, toneMapped: false,
    blending: THREE.AdditiveBlending,
  });
  material.polygonOffset = true;
  material.polygonOffsetFactor = -2;
  material.polygonOffsetUnits = -2;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = replaceChunk(shader.vertexShader, "#include <common>", `#include <common>
uniform float shellGap;
varying vec3 vShellWorld;
varying vec3 vShellNormal;`);
    shader.vertexShader = replaceChunk(shader.vertexShader, "#include <begin_vertex>", `#ifndef USE_SKINNING
#include <beginnormal_vertex>
#include <defaultnormal_vertex>
#endif
#include <begin_vertex>`);
    shader.vertexShader = replaceChunk(shader.vertexShader, "#include <project_vertex>", `vec3 shellN = objectNormal;
float shellLen2 = dot(shellN, shellN);
if (shellLen2 > 1e-8) transformed += shellN * (shellGap / sqrt(shellLen2));
#include <project_vertex>
vShellWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
vShellNormal = shellLen2 > 1e-8 ? normalize(mat3(modelMatrix) * shellN) : vec3(0.0, 1.0, 0.0);`);
    shader.fragmentShader = replaceChunk(shader.fragmentShader, "#include <common>", `#include <common>
uniform vec3 uCamera;
uniform vec3 uHit;
uniform float uHitAmt;
uniform float uHitR;
uniform vec3 uColor;
uniform float uAlpha;
uniform float uCut;
varying vec3 vShellWorld;
varying vec3 vShellNormal;`);
    shader.fragmentShader = replaceChunk(shader.fragmentShader, "#include <opaque_fragment>", `if (vShellWorld.y > uCut) discard;
float rim = smoothstep(0.1, 0.0, uCut - vShellWorld.y);
vec3 viewDir = normalize(uCamera - vShellWorld);
float fres = pow(1.0 - abs(dot(normalize(vShellNormal), viewDir)), 3.0);
float d = distance(vShellWorld, uHit);
// The wave front, a faint wake inside it and the struck spot.
float hit = uHitAmt > 0.0 ? (smoothstep(0.16, 0.0, abs(d - uHitR)) * 2.2 +
  step(d, uHitR) * 0.35 + smoothstep(0.14, 0.0, d)) * uHitAmt : 0.0;
// Additive: the field only ever lightens what is under it.
float glow = (fres * 0.45 + hit + rim) * uAlpha;
if (glow < 0.02) discard;
gl_FragColor = vec4(mix(uColor, vec3(1.0), clamp(max(hit - 1.0, rim), 0.0, 1.0) * 0.5) * glow, 1.0);`);
  };
  material.customProgramCacheKey = () => "reedline-holtzman-shell-v5";
  return material;
}

export const IDLE = new THREE.Color("#9eebf2");

let shellSource = null;
const shellGeometry = new THREE.BufferGeometry(), shellMaterial = new THREE.MeshBasicMaterial();
const ignoreRay = () => {};
const shellPool = (Type, capacity) => defineRuntimeObject(capacity, () => {
  const shell = new Type(shellGeometry, shellMaterial);
  shell.userData.shieldShell = shell.userData.outline = true;
  shell.frustumCulled = false;
  shell.raycast = ignoreRay;
  shell.visible = false;
  return shell;
}, {
  reset(shell) {
    shell.geometry = shellGeometry;
    shell.material = shellMaterial;
    shell.skeleton = null;
  },
  // Geometry, skeleton, and material are borrowed from the live view.
  dispose: ignoreRay,
  warm: false,
});
const plainShells = shellPool(THREE.Mesh, 256), skinnedShells = shellPool(THREE.SkinnedMesh, 48);
defineRuntimeWarmup(() => {
  const group = new THREE.Group(), material = createShellMaterial({});
  shellSource?.traverse(source => {
    if (!source.isMesh || !source.castShadow || !source.geometry?.attributes?.normal || source.material?.transparent) return;
    const shell = source.isSkinnedMesh ? new THREE.SkinnedMesh(source.geometry, material) : new THREE.Mesh(source.geometry, material);
    if (source.isSkinnedMesh) shell.bind(source.skeleton, source.bindMatrix);
    // The live player still owns these buffers, including the shadow
    // contour's position attribute shared with the animated face.
    shell.userData.borrowed = true;
    group.add(shell);
  });
  return group;
});

export class HoltzmanView {
  constructor(combat) {
    this.combat = combat;
    shellSource = combat.player?.root;
    this.collapseAge = Infinity;
    this.flashAge = Infinity;
    this.wasUp = false;
    this.riseAge = Infinity;
    this.hitAt = new THREE.Vector3();
    this.cameraAt = new THREE.Vector3();
    this.center = new THREE.Vector3();
    this.shells = new Map();
    this.uniforms = {
      shellGap: { value: SHELL_GAP },
      uCamera: { value: this.cameraAt },
      uColor: { value: IDLE.clone() },
      uHit: { value: this.hitAt },
      uHitAmt: { value: 0 },
      uHitR: { value: 0 },
      uAlpha: { value: 0.55 },
      uCut: { value: 1e6 },
    };
    this.material = createShellMaterial(this.uniforms);
    this.meter = null;
    this.fill = null;
    this.number = null;
    const host = combat.hudView?.vitalsHud;
    if (host && typeof document !== "undefined") {
      this.meter = document.createElement("div");
      this.meter.className = "shield-meter";
      this.meter.hidden = true;
      this.meter.innerHTML = `<span class="shield-mark">${contentText("status.shield")}</span><div class="shield-track"><i class="shield-pop"></i><span class="shield-clip"><i class="shield-lost"></i><i class="shield-fill"></i></span><b class="shield-number"></b></div>`;
      this.fill = this.meter.querySelector(".shield-fill");
      this.number = this.meter.querySelector(".shield-number");
      this.lost = this.meter.querySelector(".shield-lost");
      this.pop = this.meter.querySelector(".shield-pop");
      host.prepend(this.meter);
    }
  }

  // Same test as the outline twins (actors/outline.js): a solid, shadowing
  // mesh. The cardboard box is worn over the field, so it is not coated.
  sourceMesh(mesh) {
    if (!mesh.isMesh || mesh.userData.shieldShell || mesh.userData.outline || !mesh.castShadow) return false;
    if (!mesh.geometry?.attributes?.normal || mesh.material?.transparent) return false;
    for (let node = mesh; node; node = node.parent)
      if (node.name === "cardboard box") return false;
    return true;
  }

  onCourier(mesh) {
    const root = this.combat.player?.root;
    for (let node = mesh; node; node = node.parent) if (node === root) return true;
    return false;
  }

  attach(mesh) {
    const shell = acquireRuntimeObject(this.combat.view.render.scene, mesh.isSkinnedMesh ? skinnedShells : plainShells);
    if (!shell) return;
    shell.geometry = mesh.geometry;
    shell.material = this.material;
    if (mesh.isSkinnedMesh) shell.bind(mesh.skeleton, mesh.bindMatrix);
    shell.renderOrder = (mesh.renderOrder || 0) + 1;
    shell.visible = false;
    mesh.add(shell);
    this.shells.set(mesh, shell);
  }

  // Drawn and stowed guns are parented onto the courier with no event.
  // The walk is one actor, and a mesh is coated only the first time it is seen.
  // The twin stays on that mesh; visibility below requires it still be worn.
  syncShells() {
    const root = this.combat.player?.root;
    if (!root) return;
    root.traverse((mesh) => {
      if (this.sourceMesh(mesh) && !this.shells.has(mesh)) this.attach(mesh);
    });
  }

  collapse() { this.collapseAge = 0; }
  flashAt(hit) {
    const root = actorFrame(this.combat.player).position;
    this.center.set(root.x, root.y + BODY_Y, root.z);
    if (hit.point && Number.isFinite(hit.point.x) && Number.isFinite(hit.point.y) &&
        Number.isFinite(hit.point.z)) this.hitAt.copy(hit.point);
    else if (hit.from && Number.isFinite(hit.from.x)) {
      this.hitAt.set(hit.from.x - this.center.x, (hit.from.y ?? this.center.y) - this.center.y, hit.from.z - this.center.z);
      const len = this.hitAt.length();
      if (len > 1e-6) this.hitAt.multiplyScalar(BODY_REACH / len);
      this.hitAt.add(this.center);
    } else this.hitAt.copy(this.center);
    this.flashAge = 0;
  }

  draw(item, dt, dead, resumeAt) {
    const now = this.combat.elapsed;
    const up = Boolean(item) && item.charge > 0 && now >= resumeAt && !dead;
    if (up && !this.wasUp) this.riseAge = 0;
    this.wasUp = up;
    this.riseAge += dt;
    if (this.collapseAge < SHIELD.breakHold) this.collapseAge += dt;
    const collapsing = this.collapseAge < SHIELD.breakHold && !dead;
    this.flashAge += dt;
    const ripple = Math.min(1, this.flashAge / RIPPLE);
    const show = Boolean(item) && !dead && !this.combat.box?.worn && (up || collapsing);
    if (item) this.syncShells();
    for (const [mesh, shell] of this.shells) shell.visible = show && this.onCourier(mesh);
    if (show) {
      this.combat.view.render.camera.getWorldPosition(this.cameraAt);
      this.uniforms.uColor.value.copy(IDLE);
      this.uniforms.uHitAmt.value = 1 - ripple;
      this.uniforms.uHitR.value = ripple * RIPPLE_REACH;
      const fill = item.charge / SHIELD.max;
      const pulse = 0.85 + 0.15 * Math.sin(now * 3);
      const collapse = collapsing ? this.collapseAge / SHIELD.breakHold : 0;
      this.uniforms.uAlpha.value = (collapsing ? (1 - collapse) : fill * pulse) *
        0.9;
      // A struck field stands off the body while its wave runs.
      this.uniforms.shellGap.value = SHELL_GAP * (1 + collapse * 2.5 + (1 - ripple) * 3);
      this.uniforms.uCut.value = this.riseAge < SHIELD.rise
        ? actorFrame(this.combat.player).position.y + BODY_TOP * this.riseAge / SHIELD.rise : 1e6;
    }
    if (!this.meter) return;
    setHidden(this.meter, !item);
    if (!item) return;
    // Open for a shot: the bar greys and fills back over the gap.
    const open = !up && item.charge > 0 && !dead && now < resumeAt && !collapsing;
    const back = open ? 1 - Math.min(1, (resumeAt - now) / SHIELD.gap) : 1;
    this.meter.classList.toggle("down", !up && !open);
    this.meter.classList.toggle("open", open);
    // As on health (user, 2026-11-01): the charge and the white of what it
    // lost run from the track's left end, ends round, cut at once by the
    // track's shape; the white pops over the bar while it settles.
    const shown = Math.max(0, Math.min(100, item.charge)) * back,
      track = this.fill.parentElement.clientWidth,
      bar = this.combat.feedback?.shieldBar,
      lost = bar && bar.age < CHUNK_SECONDS ? Math.max(0, lostTrail(bar)) : 0,
      round = (to) => Math.min(5, to / 100 * track);
    setBarFill(this.fill, shown, round(shown));
    this.number.textContent = String(Math.round(item.charge));
    this.lost.hidden = lost - item.charge <= 0.05;
    if (!this.lost.hidden)
      setBarFill(this.lost, lost, round(lost));
    const pop = bar ? lostPop(bar) : 1;
    this.pop.hidden = this.lost.hidden || item.charge <= 0 || pop <= 1.01;
    if (!this.pop.hidden) {
      const r = 5 * pop + "px", out = -5 * (pop - 1) + "px";
      Object.assign(this.pop.style, { left: item.charge + "%", width: lost - item.charge + "%",
        top: out, bottom: out, minWidth: 10 * pop + "px", borderRadius: r,
        opacity: String(1 / pop ** 2) });
    }
  }

  dispose() {
    if (shellSource === this.combat.player?.root) shellSource = null;
    for (const shell of this.shells.values()) releaseRuntimeObject(shell);
    this.shells.clear();
    this.material.dispose();
    this.meter?.remove();
  }
}
