import { actorFrame } from "../game/actor-snapshot.js";
import * as THREE from "three";
import { celShade } from "../actors/sd-toon.js";
// Board (m): width, height sitting, length; flaps are half the width.
const SIZE = Object.freeze({ width: 1, height: 0.9, length: 1.25 });
const FLAP = SIZE.width / 2;
// Open-side flap angles out from straight out of it, spread on the ground
// (rad).
const SPREAD_FLAPS = Object.freeze({ end: 1.4, side: 1.4 });
// Bob per step (m, rad).
const BOB = Object.freeze({ lift: 0.05, roll: 0.05 });
// Putting it on it falls from this high (m) in this long (s); taking it off
// it rises there. In the air the open-side flaps hang straight
// down; landed they spread in this long (s).
const FLIGHT = Object.freeze({ height: 1, seconds: 0.09 });
// Taking it off it is first lifted as if by hand (this high, this long),
// then flies off the rest of the way. Under it the player crouches over in
// the pick-up clip (UNDER: its lowest point, as a share of the clip), the
// head inside the box, and rises with the fly-off.
const LIFT = Object.freeze({ height: 0.3, seconds: 0.2 });
// After the lift it rises on and fades out slowly, in OFF_FADE s (user,
// 2026-10-28); taking it off lasts OFF_SECONDS.
const OFF_FADE = 0.4, OFF_SECONDS = LIFT.seconds + OFF_FADE;
// The body shows once it has blended down into that crouch (show, s),
// so the head never pokes through the lifting box.
const UNDER = Object.freeze({ action: "pickUp", at: 0.4, rise: 0.4, show: 0.13 });
const SPREAD_SECONDS = 0.15;
// Running, its flap tips this high off the ground (m): the box top just
// clears the head (1.9 m).
const RUN_LIFT = 0.55;
// Held up, the hanging flaps swing out with the step up to this far (rad).
const DANGLE = 0.3;

// The box about its open side (local -y), a flap hinged on each edge of it.
// pose(bob, spread, dangle, phase): bob 0-1 lifts and rocks it with the
// step; spread 0 hangs the flaps straight down, 1 spreads them on the
// ground, the box resting on their tips; dangle 0-1 swings each flap out
// with the step phase, each a little out of time with the next.
export function createCardboardBoxModel() {
  const root = new THREE.Group(), shell = new THREE.Group();
  root.name = "cardboard box";
  root.add(shell);
  const { width: w, height: h, length: d } = SIZE;
  const board = new THREE.MeshStandardMaterial({ color: "#b8925f", roughness: 0.95 });
  const tape = new THREE.MeshStandardMaterial({ color: "#d9c49a", roughness: 0.8 });
  const mesh = (geometry, material, parent, x, y, z) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  mesh(new THREE.BoxGeometry(w, h, d), board, shell, 0, 0, 0);
  // Inside, seen through the open side; tape over the top; eye holes front
  // and back, under the tape.
  mesh(new THREE.BoxGeometry(w - 0.04, 0.005, d - 0.04), new THREE.MeshStandardMaterial({ color: "#5a4630", roughness: 1 }), shell, 0, -h / 2 - 0.003, 0);
  mesh(new THREE.BoxGeometry(0.12, 0.012, d + 0.024), tape, shell, 0, h / 2 + 0.006, 0);
  // It runs on down a third of each end.
  for (const z of [-1, 1]) mesh(new THREE.BoxGeometry(0.12, h / 3, 0.012), tape, shell, 0, h / 3, z * (d / 2 + 0.006));
  const hole = new THREE.MeshStandardMaterial({ color: "#3a2c1c", roughness: 1 });
  for (const z of [-1, 1]) mesh(new THREE.BoxGeometry(0.26, 0.07, 0.01), hole, shell, 0, h / 6 - 0.05, z * (d / 2 + 0.001));
  const flaps = [];
  const flap = (key, length, x, z, axis, sign) => {
    const pivot = new THREE.Group();
    pivot.position.set(x, -h / 2, z);
    shell.add(pivot);
    const across = axis === "x" ? [length, FLAP, 0.012] : [0.012, FLAP, length];
    mesh(new THREE.BoxGeometry(...across), board, pivot, 0, -FLAP / 2, 0);
    flaps.push({ key, pivot, axis, sign });
  };
  flap("end", w, 0, d / 2, "x", -1);
  flap("end", w, 0, -d / 2, "x", 1);
  flap("side", d, w / 2, 0, "z", 1);
  flap("side", d, -w / 2, 0, "z", -1);
  root.userData.pose = (bob = 0, spread = 1, dangle = 0, phase = 0) => {
    flaps.forEach((f, i) => {
      const swing = DANGLE * dangle * (0.5 + 0.5 * Math.sin(phase * 2 + i * 1.7));
      f.pivot.rotation[f.axis] = f.sign * (SPREAD_FLAPS[f.key] * spread + swing);
    });
    shell.position.y = h / 2 + FLAP * Math.cos(SPREAD_FLAPS.side * spread) + BOB.lift * bob;
    shell.rotation.z = BOB.roll * bob;
  };
  root.userData.pose();
  celShade(root);
  return root;
}

// Height while coming off at share f of the whole: the hand lift (eased),
// then the fly-off gaining speed.
function offHeight(f) {
  const split = LIFT.seconds / OFF_SECONDS;
  if (f < split) {
    const t = f / split;
    return LIFT.height * t * t * (3 - 2 * t);
  }
  const t = (f - split) / (1 - split);
  return LIFT.height + (FLIGHT.height - LIFT.height) * (1 - (1 - t) * (1 - t));
}

export class CardboardBoxView {
  constructor(combat) {
    this.combat = combat;
    this.spread = 1;
    this.lift = 0;
    this.model = createCardboardBoxModel();
    this.model.userData.ownLines = true; // fade() changes its outlines' opacity too
    this.model.visible = false;
    combat.player.root.add(this.model);
  }
  wear() {
    this.flight = 0;
    this.spread = 0;
    this.lift = 0;
    this.model.visible = true;
  }
  remove(lifted) {
    const c = this.combat;
    this.flight = 0;
    this.rising = this.hidden = lifted;
    if (lifted) c.playAction(UNDER.action, LIFT.seconds, { full: true, from: UNDER.at, until: UNDER.at, hold: true });
    else this.showBody(true);
  }
  // Put on it fades in as it drops; taken off it fades out as it goes
  // (user, 2026-10-28). Its materials are its own.
  fade(k) {
    const see = k < 1;
    this.model.traverse((o) => {
      if (!o.material) return;
      if (o.material.transparent !== see) {
        o.material.transparent = see;
        o.material.needsUpdate = true;
      }
      o.material.opacity = k;
    });
  }
  // The box hides the whole body (and its blob shadow).
  showBody(on) {
    for (const child of this.combat.player.root.children)
      if (child !== this.model) child.visible = on;
  }
  update(dt, worn) {
    const c = this.combat, p = actorFrame(c.player);
    if (!this.model.visible) return;
    // Falling on (gaining speed) or flying off (losing it); the flaps spread
    // once it is down and hang again as it lifts, or while it is held up
    // running.
    this.flight = Math.min(1, this.flight + dt / (worn ? FLIGHT.seconds : OFF_SECONDS));
    const f = this.flight, running = worn && p.sprinting && p.moving;
    const step = (value, goal) => value + Math.sign(goal - value) * Math.min(Math.abs(goal - value), dt / SPREAD_SECONDS);
    this.spread = step(this.spread, worn && f >= 1 && !running ? 1 : 0);
    this.lift = step(this.lift, running ? 1 : 0);
    if (worn) this.showBody(this.lift > 0.5);
    this.model.userData.pose(worn && p.moving ? Math.abs(Math.sin(p.gaitPhase)) : 0, this.spread, this.lift, p.gaitPhase);
    this.model.position.y = (worn ? FLIGHT.height * (1 - f * f) : offHeight(f)) + RUN_LIFT * this.lift;
    this.fade(worn ? f : 1 - Math.max(0, (f * OFF_SECONDS - LIFT.seconds) / OFF_FADE));
    if (this.hidden && (worn || f * OFF_SECONDS >= UNDER.show)) {
      this.hidden = false;
      if (!worn) this.showBody(true);
    }
    if (this.rising && f * OFF_SECONDS >= LIFT.seconds) {
      this.rising = false;
      c.playAction(UNDER.action, UNDER.rise, { full: true, from: UNDER.at });
    }
    if (!worn && f >= 1) this.model.visible = false;
  }
  dispose() {
    this.model.removeFromParent();
    this.model.traverse((o) => {
      o.geometry?.dispose();
      if (!o.material?.userData.shared) o.material?.dispose();
    });
  }
}
