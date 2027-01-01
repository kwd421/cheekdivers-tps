import { sweets } from "./candy-rounds.js";
import { MEDIA } from "../../content/fx/candy-media.js";
const { macaron_1, macaron_2, candy2_1, candy2_2, candy3_1, candy3_2, candy3_3, candy4_1, candy4_2, candy4_3, candy4_4, star2_1, star2_2, star3_1, star3_2, star3_3, star4_1, star4_2, star4_3, star4_4, stone2_1, stone2_2, stone3_1, stone3_2, stone3_3, stone4_1, stone4_2, stone4_3, stone4_4 } = MEDIA;
import * as THREE from "three";
import { ParticleEffect } from "../../engine/particles.js";

// Hits on actors burst into sweets, not blood, and a falling player pops
// them (user, 2026-10-28): striped red candy balls (왕사탕) and purple star
// candies (별사탕), tumbling and falling. Colours measured from the user's
// reference icons: candy #fc3947 with #da2442 shade, #ff8e93 stripes, #761d15
// ink; star candy #9288f4 to #cf5be1, #e4b9ff bumps, #40135e ink. A hit
// breaks the fired round's own sweet, the user's icons (2026-11-02,
// assets/vfx/candy, 128 px; cut by REEDLINE-작업파일/assets/candy-icons/
// shards.py): the macaron split through its cream, 왕사탕/별사탕/돌사탕 in two,
// three or four along jagged cracks, a set picked at random per hit.
const SIZE = 128;
function sprite(paint) {
  const c = document.createElement("canvas");
  c.width = c.height = SIZE;
  const ctx = c.getContext("2d");
  ctx.translate(SIZE / 2, SIZE / 2);
  paint(ctx, SIZE / 2 - 6);
  return c.toDataURL("image/png");
}
// One emitter per sweet (per piece for a hit). A hit's pieces fly one down
// each lane, the lanes HIT_FAN apart about up round the bullet (the fan is
// ours).
const SWEET = { tiles: [1, 1], blend: "alpha", color: [1, 1, 1, 1], rate: 0, max: 48, cone: 0.9,
  life: [0.45, 0.65], size: [0.2, 0.28], speed: [1.6, 3], gravity: 1, spin: [0, 6.3], spinRate: [4, 10],
  colorLife: { c: [[0, [1, 1, 1]]], a: [[0, 1], [0.75, 1], [1, 0]] } };
const HIT_FAN = 0.45, HIT_CONE = 0.25, lane = new THREE.Vector3();
// A sugar shell splitting at contact. The gap in the middle keeps the
// sight dot clear. One textured quad carries all the sharply lit facets.
const CRACK = { ...SWEET, max: 18, recycle: true, life: .068, size: [.93, 1.05], gravity: 0,
  speed: 0, spinRate: 0, sizeLife: [[0, .86], [.22, 1], [.60, 1.17], [1, 1.31]],
  colorLife: { c: [[0, [1, 1, 1]], [1, [1, .51, .17]]], a: [[0, 1], [.27, .98], [1, 0]] },
  texture: sprite((ctx, r) => {
    for (let i = 0; i < 9; i++) {
      const end = [1, .71, .59, .84, .64, .93, .56, .78, .61][i] * r;
      const inner = end * (i % 3 ? .69 : .55), w = end * .098;
      ctx.rotate(Math.PI * 2 / 9);
      ctx.beginPath();
      ctx.moveTo(inner, 0); ctx.lineTo(inner + 6, -w); ctx.lineTo(end, -w * .32);
      ctx.lineTo(inner + 11, w * .68); ctx.closePath();
      ctx.strokeStyle = "#e35e2ec7"; ctx.lineWidth = 2.2; ctx.stroke();
      ctx.fillStyle = i % 2 ? "#fff197" : "#fffef6"; ctx.fill();
    }
  }) };
const impact = new THREE.Vector3(), across = new THREE.Vector3();
const PIECES = {
  macaron: [[macaron_1, macaron_2]],
  candy: [[candy2_1, candy2_2], [candy3_1, candy3_2, candy3_3], [candy4_1, candy4_2, candy4_3, candy4_4]],
  star: [[star2_1, star2_2], [star3_1, star3_2, star3_3], [star4_1, star4_2, star4_3, star4_4]],
  stone: [[stone2_1, stone2_2], [stone3_1, stone3_2, stone3_3], [stone4_1, stone4_2, stone4_3, stone4_4]],
};
// The player's death: DEATH_CANDIES pop out of the body every way upward,
// the hit sweets' size, and drop to lie on the floor until the iris shuts.
const POPPED = { ...SWEET, max: 32, cone: 1.25, life: [3.5, 4], speed: [2.5, 4.5], bounce: 0.35,
  colorLife: { c: [[0, [1, 1, 1]]], a: [[0, 1], [0.9, 1], [1, 0]] } };
const DEATH_CANDIES = 16, UP = new THREE.Vector3(0, 1, 0);
// A shot the Holtzman field stopped: its candy halts at the field and drops
// to the floor, where it lies a while.
const STOPPED = { ...POPPED, max: 24, cone: 0.3, life: [2.2, 2.6], speed: [0, 0.25] };
// A spent round's wrapper (user 2026-12-18: the rounds are candy, so a gun
// throws its wrapper out as a spent case): a small twisted wrapper, a fat
// middle and two flat fans twisted at their necks, 7 cm long, in its round's
// colour (ammunition.js wrapper), crimped at the fans. Thrown out of the gun's
// eject point (view/combat/combat-view.js eject), it tumbles, bounces on the
// floor, lies a while and fades; the oldest goes when all are out. Ours.
function wrapperMesh() {
  // Sections along x (the wrapper's length, 1): half height, half thickness,
  // twist (rad). Each end closes to a point past its fan.
  const half = [[0.5, 0.3, 0.035, 0.5], [0.38, 0.2, 0.05, 0.3], [0.25, 0.05, 0.045, 0], [0.19, 0.17, 0.17, 0], [0.08, 0.21, 0.21, 0]];
  const sections = [...half.map(([x, ...r]) => [-x, ...r]), [0, 0.215, 0.215, 0], ...half.slice().reverse().map(([x, a, b, t]) => [x, a, b, -t])];
  const SEG = 10, position = [], uv = [], index = [];
  for (const [x, ry, rz, twist] of sections) for (let j = 0; j <= SEG; j++) {
    const a = (j / SEG) * Math.PI * 2, y = ry * Math.cos(a), z = rz * Math.sin(a);
    position.push(x, y * Math.cos(twist) - z * Math.sin(twist), y * Math.sin(twist) + z * Math.cos(twist));
    uv.push(x + 0.5, j / SEG);
  }
  const ring = SEG + 1, rings = sections.length;
  for (let i = 0; i < rings - 1; i++) for (let j = 0; j < SEG; j++) {
    const a = i * ring + j, b = a + ring;
    index.push(a, b, a + 1, a + 1, b, b + 1);
  }
  for (const [end, x, side] of [[0, -0.52, 1], [rings - 1, 0.52, -1]]) {
    const tip = position.length / 3;
    position.push(x, 0, 0); uv.push(x + 0.5, 0.5);
    for (let j = 0; j < SEG; j++) {
      const a = end * ring + j;
      index.push(...(side > 0 ? [tip, a, a + 1] : [tip, a + 1, a]));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}
// White (the round's colour multiplies it): fine crimp lines across the fans,
// a pale shine along the middle.
const wrapperArt = (() => {
  const c = document.createElement("canvas");
  c.width = 64; c.height = 32;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, 64, 32);
  ctx.fillStyle = "#c9c9c9";
  for (let x = 1; x < 64; x += 3) if (x < 18 || x > 46) ctx.fillRect(x, 0, 1, 32);
  ctx.fillStyle = "#e6e6e6"; ctx.fillRect(18, 0, 28, 32);
  ctx.fillStyle = "#ffffff"; ctx.fillRect(18, 5, 28, 6);
  return c.toDataURL("image/png");
})();
const WRAPPER = { mesh: wrapperMesh(), texture: wrapperArt, tiles: [1, 1], blend: "alpha", color: [1, 1, 1, 1], rate: 0,
  max: 256, recycle: true, cone: 0.45, life: [2.6, 3.2], size: 0.07, speed: [1.6, 2.6], gravity: 1, spinRate: [12, 22],
  bounce: 0.35, rest: 0.12, drag: 0.4, colorLife: { c: [[0, [1, 1, 1]]], a: [[0, 1], [0.82, 1], [1, 0]] } };
const tints = new Map();
const tintOf = (hex = 0xfc3947) => {
  if (!tints.has(hex)) tints.set(hex, [(hex >> 16 & 255) / 255, (hex >> 8 & 255) / 255, (hex & 255) / 255]);
  return tints.get(hex);
};
export class CandyBurst {
  constructor(scene, crack = false) {
    // Shards clear the contact flash fast, then hang for a beat as they
    // turn over. Air resistance keeps the fan local even at full auto.
    const sweet = crack ? { ...SWEET, size: [.16, .22], life: [.24, .36], speed: [10.4, 12.8], drag: 6.8,
      sizeLife: [[0, .24], [.09, .61], [.24, 1.22], [.39, .96], [.68, .93], [1, .08]] } : SWEET;
    this.crack = crack ? new ParticleEffect([CRACK], { name: "Candy shell" }) : null;
    this.hits = Object.fromEntries(Object.entries(PIECES).map(([kind, sets]) => [kind,
      sets.map((pieces) => new ParticleEffect(pieces.map((texture) => ({ ...sweet, cone: HIT_CONE, bounce: 0.3, texture })), { name: "Candy hit" }))]));
    const rounds = def => [sweets.candy, sweets.star].map(s => ({
      ...def, texture:s.art, mesh:crack ? s.geometry : undefined,
    }));
    this.popped = new ParticleEffect(rounds(POPPED), { name: "Candy pop" });
    this.stopped = new ParticleEffect(rounds(STOPPED), { name: "Candy stop" });
    this.wrappers = new ParticleEffect([WRAPPER], { name: "Candy wrappers" });
    this.effects = [...Object.values(this.hits).flat(), this.popped, this.stopped, this.wrappers];
    if (this.crack) this.effects.push(this.crack);
    scene.add(...this.effects.map(e => e.group));
  }
  // From a hit at `at` (world), along `direction` (unit); kind: the round's
  // sweet (ammunition.js candy); floor: where the pieces land (none: they
  // fall on and fade).
  burst(at, direction, kind = "candy", floor, span = 1) {
    const sets = this.hits[kind], pieces = sets[Math.floor(Math.random() * sets.length)].emitters;
    const shell = this.crack && floor === undefined;
    if (shell) {
      // Along the incoming ray the fragments disappear inside the target.
      // Send them sideways and a little back from the surface instead.
      impact.copy(at).addScaledVector(direction, -.13);
      across.crossVectors(direction, UP);
      if (across.lengthSq() < .001) across.set(1, 0, 0);
      else across.normalize();
      this.crack.emitters[0].burst(1, impact, UP, undefined, undefined, span * span);
    }
    for (let i = 0; i < pieces.length; i++) {
      if (shell) {
        const spread = 2 * i / (pieces.length - 1) - 1;
        lane.copy(direction).multiplyScalar(-.36).addScaledVector(across, 1.4 * spread)
          .addScaledVector(UP, 1 - .55 * Math.abs(spread) + .16 * spread).normalize();
      } else lane.copy(direction).applyAxisAngle(UP, (i - (pieces.length - 1) / 2) * HIT_FAN);
      pieces[i].burst(1, shell ? impact : at, lane, floor);
    }
  }
  // Out of a body at `at`, landing on the floor at height `floor`.
  pop(at, floor) {
    this.popped.burst(DEATH_CANDIES, at, UP, floor);
  }
  // A stopped shot's candy at `at`, falling to the floor at height `floor`.
  stop(at, floor, kind) {
    this.stopped.emitters[kind === "star" ? 1 : 0].burst(1, at, UP, floor);
  }
  // A spent wrapper out of a gun at `at` (world), thrown along `direction`
  // (unit), in `color` (hex: the round's wrapper), landing at height `floor`.
  wrap(at, direction, color, floor) {
    this.wrappers.emitters[0].burst(1, at, direction, floor, tintOf(color));
  }
  update(dt) {
    for (const e of this.effects) e.update(dt);
  }
  dispose() {
    for (const e of this.effects) e.dispose();
  }
}
