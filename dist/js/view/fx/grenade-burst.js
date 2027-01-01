import { settleNumbers } from "../../engine/lib/object-shape.js";
import { EffectPool } from "../../engine/render/effect-batch.js";
import * as THREE from "three";
import { ParticleEffect } from "../../engine/particles.js";
import { cloudField } from "../../engine/render/cloud-field.js";

// The grenade blast's particle layers, after pixelfx's Grenade
// (github.com/patch-gg/pixelfx, MIT, src/fx/explosions/grenade.js, itself
// from Sprite Fusion's explosion, MIT): hot shrapnel streaks flying straight
// and far, sparks that fall and bounce, embers, the muffin's crumbs and
// chocolate chips thrown up in a fountain (pixelfx's floor grit; user
// 2026-11-09), dust rolling out along the ground and the fireball's smoke.
// A short, narrow fan leads the cloud. Leave gaps in it so the
// muffin reads, and clear the chips as the steam rises. Colours follow
// the cream, crumb, crust and chocolate in the icon.
const SIZE = 64;
function sprite(paint) {
  if (!globalThis.document) return null;
  const c = document.createElement("canvas");
  c.width = c.height = SIZE;
  const ctx = c.getContext("2d");
  paint(ctx);
  return c.toDataURL("image/png");
}
// A soft white dot (sparks, embers, streaks), a soft-edged puff (smoke,
// dust) and a hard chip of grit.
const dot = sprite((ctx) => {
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.4, "rgba(255,255,255,.85)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, SIZE, SIZE);
});
function haze(ctx, lobes) {
  for (const [x, y, r] of lobes) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, "rgba(255,255,255,.88)");
    g.addColorStop(.48, "rgba(255,255,255,.59)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, SIZE, SIZE);
  }
}
const puff = sprite(ctx => haze(ctx, [[31, 32, 30], [18, 33, 17], [32, 21, 20], [44, 35, 19], [26, 45, 17], [48, 26, 11]]));
const grit = sprite((ctx) => {
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  for (const [x, y] of [[14, 20], [40, 8], [56, 30], [44, 56], [12, 48]]) ctx.lineTo(x, y);
  ctx.fill();
});
// A chocolate chip: a rounded drop with its tip up.
const chip = sprite((ctx) => {
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.moveTo(32, 6);
  ctx.bezierCurveTo(40, 22, 58, 34, 56, 46);
  ctx.bezierCurveTo(54, 60, 10, 60, 8, 46);
  ctx.bezierCurveTo(6, 34, 24, 22, 32, 6);
  ctx.fill();
});

const rgb = (hex) => new THREE.Color(hex).convertLinearToSRGB().toArray(); // emitter accepts sRGB
const CREAM = rgb("#fffef7"), GLOW = rgb("#fef28e"), YELLOW = rgb("#fba81d"), ORANGE = rgb("#fd7800"),
  CRUST = rgb("#ea5e03");
// Sampled from assets/item-art/explosive-muffin-burst.png: the chips' lit
// face and shadow, the cake's crumb and crust.
const CHIP_HOT = rgb("#f43003"), CHIP = rgb("#570b05"), CRUMB = rgb("#fce2a7"), CAKE = rgb("#c26d2c");
const ONE = { tiles: [1, 1], rate: 0, color: [1, 1, 1, 1] };

// Reuse the blast's soft dust art. Hot, tight exhaust opens out, cools
// and drifts away from the flight path independently of the missile.
export const ROCKET_SMOKE = Object.freeze({
  ...ONE, texture: puff, blend: "alpha", soften: .27, max: 384, recycle: true, cone: 1.45,
  life: [.45, .72], size: [.72, 1.03], speed: [.19, .78], gravity: -.26, drag: 1, spin: [0, 6.28], spinRate: [0, 2],
  sizeLife: [[0, .62], [.21, 1.09], [1, 2.42]],
  colorLife: { c: [[0, [1, .87, .58]], [.17, [.64, .64, .68]], [.72, [.83, .84, .86]], [1, [.86, .89, .93]]],
    a: [[0, .48], [.25, .32], [.73, .12], [1, 0]] },
});
const fade = (hold) => [[0, 1], [hold, 1], [1, 0]];
// [name, count a blast, emitter]
const LAYERS = [
  ["streak", 9, { ...ONE, texture: dot, blend: "add", cone: Math.PI / 2, speed: [28, 53], life: [0.12, 0.21],
    size: [0.11, 0.21], stretch: 0.04, colorLife: { c: [[0, CREAM], [0.5, GLOW], [1, YELLOW]], a: fade(0.38) } }],
  ["spark", 9, { ...ONE, texture: dot, blend: "add", cone: Math.PI * 0.8, speed: [10, 25], life: [0.2, 0.47],
    size: [0.1, 0.23], drag: 1.5, gravity: 1.2, bounce: 0.4, stretch: 0.03,
    colorLife: { c: [[0, GLOW], [0.4, YELLOW], [1, ORANGE]], a: fade(0.7) } }],
  ["ember", 6, { ...ONE, texture: dot, blend: "add", cone: Math.PI * 0.8, speed: [3, 12], life: [0.8, 1.45],
    size: [0.18, 0.3], drag: 1.2, gravity: 0.15, colorLife: { c: [[0, YELLOW], [0.5, ORANGE], [1, CRUST]], a: fade(0.5) } }],
  ["crumb", 7, { ...ONE, texture: grit, blend: "alpha", cone: 1.04, speed: [5, 10], life: [.6, 1.16], size: [0.12, 0.22],
    gravity: 1, bounce: 0.25, spin: [0, 6.3], spinRate: [4, 12], colorLife: { c: [[0, CRUMB], [1, CAKE]], a: fade(0.8) } }],
  ["chip", 6, { ...ONE, texture: chip, blend: "alpha", cone: 1.1, speed: [6, 13], life: [.8, 1.45], size: [0.14, 0.28],
    gravity: 1, bounce: 0.3, spin: [0, 6.3], spinRate: [3, 9], colorLife: { c: [[0, CHIP_HOT], [0.25, CHIP], [1, CHIP]], a: fade(0.85) } }],
  ["dust", 7, { ...ONE, texture: puff, blend: "alpha", cone: 0.12, speed: [6, 14], life: [.55, 1.08], size: [1.5, 2.4],
    drag: 2.5, sizeLife: [[0, 0.6], [1, 1.5]], color: [1, 1, 1, 0.52], colorLife: { c: [[0, CAKE], [1, CRUMB]], a: [[0, 1], [1, 0]] } }],
  ["smoke", 4, { ...ONE, texture: puff, blend: "alpha", cone: 0.9, speed: [1.6, 4.5], life: [1.72, 2.43], size: [1.2, 2.2],
    drag: 1.2, gravity: -0.14, sizeLife: [[0, 0.5], [1, 1.4]], color: [1, 1, 1, 0.36],
    colorLife: { c: [[0, CRUST], [0.25, CAKE], [1, CRUMB]], a: [[0, 0], [0.28, 1], [1, 0]] } }],
];
// When each layer fires after the blast (s): the fireball's smoke once the
// puffs start to cool.
const DELAY = { smoke: 0.15 };
// Landing dust only. The close puffs roll in place. Faster sprays
// stretch along their velocity, pulling a tapered tail behind the crest.
const drift = sprite(ctx => haze(ctx, [[16, 33, 15], [28, 27, 21], [39, 41, 18], [43, 29, 20], [49, 23, 11]]));
const DIRT = rgb("#956345"), SAND = rgb("#ddb77c"), LIGHT_SAND = rgb("#ffefc4");
const CORE = 10, GUST = 10, CLODS = 12;
const LANDING = ["landing", CORE + GUST, { ...ONE, texture: drift, blend: "alpha", soften: .3, cone: .15, speed: [2, 4.5], life: [.7, 1.1],
  size: [1.05, 1.55], drag: 3, spin: [0, 6.3], spinRate: [1, 3], sizeLife: [[0, .64], [1, 1.6]], color: [1, 1, 1, .75],
  colorLife: { c: [[0, SAND]], a: [[0, 1], [1, 0]] } }];
const SLAM_DUST = ["slamDust", 2 * CLODS, { ...ONE, texture: drift, blend: "alpha", soften: .49, cone: .1, speed: [7, 24], life: [.46, .94],
  size: [.77, 2.04], drag: 4.3, stretch: .064, sizeLife: [[0, .38], [.21, 1.17], [1, 1.71]], color: [1, 1, 1, .67],
  colorLife: { c: [[0, DIRT], [.2, SAND], [.73, LIGHT_SAND]], a: [[0, 1], [.23, .9], [.55, .43], [1, 0]] } }];
export const SOIL_CHIPS = { ...ONE, mesh: new THREE.IcosahedronGeometry(.51).rotateZ(.34).scale(1.19, .56, .88),
  texture: sprite(ctx => { ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, SIZE, SIZE); }),
  blend: "alpha", cone: .23, speed: [6, 16], life: [.56, 1.05], size: [.09, .29], drag: 1.55, gravity: 1.65, bounce: .34,
  spin: [0, 6.3], spinRate: [9, 24], colorLife: { c: [[0, DIRT], [.7, SAND]], a: fade(.65) } };
const SLAM_DEBRIS = ["slamDebris", CLODS, SOIL_CHIPS];
// The reinforcement pod's scripted shot (`film`, ?reinforce-cam; the trailer's
// frames 15-27: a dust blast that fills the picture, rock thrown out of it,
// brown air for two or three seconds).
const DUST_BROWN = rgb("#a47c4c"), DUST_PALE = rgb("#d2ad7a"), ROCK_DARK = rgb("#5a3a22");
const FILM_WALL = ["filmWall", 120, { ...ONE, texture: puff, blend: "alpha", cone: 1.3, speed: [4, 17], life: [3.2, 5.4],
  size: [4, 8], drag: 1.6, gravity: -0.15, spin: [0, 6.3], spinRate: [-0.4, 0.4], sizeLife: [[0, 0.4], [0.5, 1.2], [1, 1.8]], color: [1, 1, 1, 0.8],
  colorLife: { c: [[0, DUST_PALE], [0.4, DUST_BROWN], [1, DUST_BROWN]], a: [[0, 0], [0.06, 0.85], [0.6, 0.65], [1, 0]] } }];
// No flash: the pod is no bomb (user 2026-12-09: the explosion light out).
// Thrown low and short: they fall back round the pod, never into the lens of a shot a few metres off.
const FILM_ROCK = ["filmRock", 80, { ...ONE, texture: grit, blend: "alpha", cone: 0.9, speed: [4, 10], life: [1.2, 2.3],
  size: [0.12, 0.3], gravity: 1, bounce: 0.3, spin: [0, 6.3], spinRate: [3, 12], colorLife: { c: [[0, ROCK_DARK]], a: fade(0.85) } }];
// Rapid cannon fire reads along the run. A hot tapered spray at the front,
// then a little earth thrown up and a fading, low wake. The gun fires again
// in ~38 ms. Let only its dust and a few cinders linger beyond four rounds.
const fleck = sprite(ctx => {
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  ctx.moveTo(0, 32);
  ctx.lineTo(50, 10);
  ctx.lineTo(64, 32);
  ctx.lineTo(50, 54);
  ctx.fill();
});
// ParticleEffect takes sRGB components at the vertex shader.
const srgb = hex => new THREE.Color(hex).convertLinearToSRGB().toArray();
// Reuse the tumbling solids and delayed smoke. Tint their final colour to
// match the tank tread (grey-machine.js) and the blast's ground soot.
const METAL = srgb("#49585a").map((v, i) => v / SAND[i]);
const SOOT = srgb("#17121d").map((v, i) => v / CRUMB[i]);
const shell = srgb("#fffef7"), gold = srgb("#fba81d"), coal = srgb("#ea5e03");
const soil = srgb("#8a6a45"), sand = srgb("#d6b98c"), pale = srgb("#ecd9b4");
const ROUNDS = [
  ["spray", 6, { ...ONE, texture: fleck, blend: "add", cone: 1.36, speed: [16, 32], life: [0.11, 0.18],
    size: [0.10, 0.19], stretch: 0.049, drag: 4.5, sizeLife: [[0, 1], [1, 0.26]],
    colorLife: { c: [[0, shell], [0.45, gold], [1, coal]], a: fade(0.38) } }],
  ["cinder", 3, { ...ONE, texture: dot, blend: "add", cone: 1.4, speed: [4, 10], life: [0.19, 0.44],
    size: [0.07, 0.14], stretch: 0.009, drag: 1.8, gravity: 1.4, bounce: 0.35,
    colorLife: { c: [[0, gold], [1, coal]], a: fade(0.55) } }],
  ["earth", 3, { ...ONE, texture: grit, blend: "alpha", cone: 1.04, speed: [3, 7.5], life: [0.42, 0.82],
    size: [0.06, 0.16], spin: [0, 6.3], spinRate: [5, 14], drag: 0.8, gravity: 1.4, bounce: 0.22,
    colorLife: { c: [[0, sand], [0.22, soil], [1, soil]], a: fade(0.61) } }],
  ["plume", 3, { ...ONE, texture: puff, blend: "alpha", cone: .57, speed: [4, 16], life: [.39, .98],
    size: [.79, 1.89], spin: [0, 6.3], spinRate: [.6, 1.8], drag: 2.8, sizeLife: [[0, .26], [.21, 1.08], [1, 1.93]],
    colorLife: { c: [[0, gold], [0.09, soil], [0.60, sand], [1, pale]], a: [[0, 0.36], [0.12, 0.94], [0.56, 0.57], [1, 0]] } }],
];
// Thin at the contact patch, then spreading and hanging in the air. One
// shared wake buffer for all the cars regardless of the blast pool size.
const WAKE = ["tread", 144, { ...ONE, texture: drift, blend: "alpha", soften: .22, cone: .27, speed: [4.1, 6.1],
  life: [.82, 1.37], size: [1.06, 1.57], gravity: -.093, drag: 2.3, stretch: .093, spin: [0, 6.3], spinRate: [.55, 2.4],
  sizeLife: [[0, .53], [.18, 1.43], [.48, 1.82], [1, 2.43]], color: [1, 1, 1, .8],
  colorLife: { c: [[0, DIRT], [.25, DUST_PALE], [.74, LIGHT_SAND]], a: [[0, .82], [.11, .97], [.52, .43], [1, 0]] } }];
// Pulverised material has a dark, fast toe and a slow, pale crown.
// A whole compound can fall together. Bound both fill and CPU at the
// scene level, independently of the number of grenades in flight.
// Bake a rolling edge and little pockets of shade once from the sky's
// existing Worley field. No texture lookup or noise pass at impact.
const scree = sprite(ctx => {
  const {data,texture} = cloudField(), n=texture.image.width;
  const image=ctx.createImageData(SIZE,SIZE), rgba=image.data;
  for(let i=0;i<SIZE*SIZE;i++) {
    const x=i%SIZE, y=Math.floor(i/SIZE), r=Math.hypot(x-31.5,y-31.5)/32;
    const p=4*(y*n+x), q=p*4;
    const shape=(.61*data[q+1]+.24*data[p*2]+.15*data[p*2+1])/255;
    const edge=THREE.MathUtils.smoothstep(Math.min(.995,.528+.692*shape)-r,0,.36);
    const shade=159+101*shape+27*(data[q]-data[p])/255;
    rgba[i*4]=rgba[i*4+1]=rgba[i*4+2]=shade;
    rgba[i*4+3]=edge*(164+105*shape);
  }
  ctx.putImageData(image,0,0);
});
const MORTAR = srgb("#766860").map((v,i)=>v/SAND[i]);
const RUBBLE = ["rubble", 144, { ...ONE, texture: scree, blend:"alpha", soften:.32,
  cone:.28, speed:[4.7,10.1], life:[3.05,4.86], size:[1.39,2.46], drag:2.38, gravity:-.176,
  spin:[0,6.28], spinRate:[-.86,1.03], sizeLife:[[0,.42],[.061,1.27],[.34,1.92],[1,2.54]],
  colorLife:{c:[[0,srgb("#846f63")],[.117,srgb("#c6aa94")],[.44,srgb("#e8d5b9")],[1,pale]],
    a:[[0,.69],[.027,1],[.27,.836],[.57,.4],[1,0]]} }];
const EMITTERS = [...LAYERS, LANDING, SLAM_DUST, SLAM_DEBRIS, WAKE, RUBBLE, FILM_WALL, FILM_ROCK, ...ROUNDS];
const FIRST_FILM = LAYERS.length + 5;
const FIRST_ROUND = EMITTERS.length - ROUNDS.length;
const UP = new THREE.Vector3(0, 1, 0), side = new THREE.Vector3(), from = new THREE.Vector3(), hull = new THREE.Vector3();

// Start near the base on the slope. Metal comes from higher on the hull.
function eject(emitter, count, at, normal, angle, lift, tint, floor) {
  side.set(Math.cos(angle), 0, Math.sin(angle));
  side.addScaledVector(normal, -side.dot(normal)).normalize();
  from.copy(at).addScaledVector(side, .32 + Math.random() * .23).addScaledVector(normal, .08 + Math.random() * .13);
  emitter.burst(count, from, side.addScaledVector(normal, lift).normalize(), floor ?? from.y - .1, tint);
}

const WAIT = ["wait"];
export class GrenadeBurst {
  constructor(scene, reserve, rounds = 0) {
    this.effect = new ParticleEffect(EMITTERS.map(([, count, def], i) =>
      ({ ...def, max: def === WAKE[2] || def === RUBBLE[2] ? count : count * (i < FIRST_ROUND ? reserve : reserve + rounds) })), { name: "Grenade burst" });
    this.effect.stop();
    scene.add(this.effect.group);
    this.pending = [];
    this.film = false; // the scripted shot's heavier slam (set by the delivery view)
    this.pool = new EffectPool(() => {
      const p = { i: 0, count: 0, wait: 0, weight: 0, tint: undefined, at: new THREE.Vector3(), normal: new THREE.Vector3() };
      settleNumbers(p, WAIT);
      return p;
    }, reserve * LAYERS.length, { fixed: true });
  }
  // Metal leaves the housing in flight or on the ground. Both use the
  // landing's loaded solid particles, bouncing only at the real floor.
  fragments(at, count, floor, normal = UP) {
    const pieces = this.effect.emitters[LAYERS.length + 2];
    for (let i = 0; i < Math.min(6, count); i++)
      eject(pieces, 1, at, normal, Math.random() * Math.PI * 2, .6 + Math.random(), METAL, floor);
  }
  // A blast at `ground` (its floor height is where sparks and grit land).
  // normal: the ground's slope, which the dust rolls along.
  spawn(ground, normal = UP, wreckRadius = 0, weight = 0) {
    if (wreckRadius) {
      hull.copy(ground).y += wreckRadius * .16;
      this.fragments(hull, Math.ceil(wreckRadius), ground.y, normal);
    }
    for (let i = 0; i < LAYERS.length; i++) {
      const name = LAYERS[i][0];
      if (wreckRadius && (name === "crumb" || name === "chip")) continue;
      const p = this.pool.take();
      if (!p) return;
      // On large hits the little crumbs would stay buried inside the
      // fire. Spend their share on the leading veil of ground dust.
      p.i = i;
      if (weight && name === "crumb") p.i = LAYERS.length + 1;
      if (weight && name === "dust") p.i = LAYERS.length;
      p.count = LAYERS[i][1];
      p.wait = weight && name === "dust" ? .075 : DELAY[name] ?? 0;
      p.weight = weight;
      p.at.copy(ground); p.normal.copy(normal);
      p.tint = wreckRadius && name === "smoke" ? SOOT : undefined;
      if (p.tint) { p.wait = .55; p.at.y += wreckRadius * .18; }
      this.pending.push(p);
    }
  }
  // A landing's dust alone, `count` puffs at once.
  dust(ground, normal = UP, count = CORE) {
    this.fire(LAYERS.length, ground, normal, count);
  }
  crush(at, dx, dz, power, stage) {
    const emitters=this.effect.emitters;
    from.copy(at).y+=.286;
    side.set(dx,.231,dz).normalize();
    if(stage<2) {
      // The front lip spits small, separate puffs along the floor. A
      // billboard big enough for the far yard fades away at arm's length.
      emitters[LAYERS.length+1].burst(stage===0?1:2,from,side,at.y,undefined,power,stage===0?.71:1.24);
      side.y=.48+.47*Math.random();
      emitters[LAYERS.length+2].burst(1,from,side.normalize(),at.y,MORTAR,.63*power);
    }
    // A fresh wave from each side of the footprint, then a last inward
    // curl above the broken foundation. No orange smoke or metal flash.
    const bank=emitters[FIRST_FILM-1];
    side.set(dx,stage===2?1.43:.239+.245*Math.random(),dz).normalize();
    if(stage<2) bank.burst(1,from,side,at.y,undefined,.45*power,stage===0?.337:.501);
    if(stage>0) bank.burst(1,from,side,at.y,undefined,power,stage===1?.968:1.08);
  }
  // The tread throws sod back along its actual path, even during a spin.
  // Draw from the landing pool. No wake for a wheel off the ground.
  skid(at, x, z, slip, speed) {
    const emitters = this.effect.emitters;
    from.copy(at).y += .12;
    side.set(x, .32 + .72 * slip, z).normalize();
    const power = .43 + .47 * speed + 1.13 * slip;
    emitters[LAYERS.length + 3].burst(1, from, side, at.y, undefined, power, .56 + .225 * speed + .58 * slip);
    if (Math.random() < .52 * speed + slip) {
      side.set(x, .61 + .35 * Math.random(), z).normalize();
      emitters[LAYERS.length + 2].burst(slip > .6 ? 2 : 1, from, side, at.y, undefined, .35 * power, .68);
    }
  }
  gust(ground, normal = UP) {
    // Only the slow, close dust moves before contact.
    for (let i = 0; i < GUST; i++)
      eject(this.effect.emitters[LAYERS.length], 1, ground, normal, (i + Math.random()) * Math.PI * 2 / GUST, .08);
  }
  // The slam's cloud and flying dirt, on top of dust().
  slam(ground, normal = UP, heave = false) {
    // The pressure front sweeps the whole rim. Heavier soil leaves
    // in patches, trailing its own dust as it tumbles and bounces.
    const emitters = this.effect.emitters;
    const rim = Math.random() * Math.PI * 2;
    let bearing = rim, width = 0, left = 0;
    for (let i = 0; i < CLODS; i++) {
      if (!left) {
        bearing += 1.1 + Math.random() * 1.2;
        width = .5 + Math.random() * .85;
        left = 2 + Math.floor(Math.random() * 3);
      }
      left--;
      const angle = bearing + (Math.random() - .5) * width;
      eject(emitters[LAYERS.length + 1], 1, ground, normal, rim + (i + Math.random()) * Math.PI * 2 / CLODS, .17);
      eject(emitters[LAYERS.length + 1], 1, ground, normal, angle, .205 + Math.random() * .12);
      eject(emitters[LAYERS.length + 2], 1, ground, normal, angle, .27 + Math.random() * .48);
    }
    if (heave) {
      // Split the soil sideways FIRST. The dense foot of each jet stays
      // outside the crater as the crown breaks, even when looking down.
      // The last, slower dirt is still falling when the hands push off.
      for (let i = 0; i < 10; i++) {
        const angle = rim + (i + .82 * Math.random()) * Math.PI * .2;
        side.set(Math.cos(angle), 0, Math.sin(angle));
        side.addScaledVector(normal, -side.dot(normal)).normalize();
        from.copy(ground).addScaledVector(side, .58).addScaledVector(normal, .115);
        const thrust = 1.57 + Math.random() * 1.23;
        side.addScaledVector(normal, .19).normalize();
        emitters[LAYERS.length + 1].burst(1, from, side, ground.y, undefined, thrust, 1.46);
        from.addScaledVector(side, .29);
        side.addScaledVector(normal, .48 + Math.random() * .51).normalize();
        emitters[LAYERS.length].burst(1, from, side, ground.y, undefined, thrust * 1.28, 1.91);
        // Stay low while the camera comes down. One in three clods shoots
        // nearly straight up so it can fall back into this same shot.
        emitters[LAYERS.length + 3].burst(1, from, side, ground.y, DUST_PALE, .67 + Math.random() * .44, 1.24);
        from.addScaledVector(side, .68);
        emitters[FIRST_FILM].burst(1, from, side, ground.y, undefined, .82, .51);
        // A second, smaller curl stays visible as the wide cloud passes
        // the camera. It shares the wheel spray's ground-softened material.
        emitters[LAYERS.length + 3].burst(1, from, side, ground.y, undefined, .26, 1.86);
        const high = i % 3 === 0;
        side.addScaledVector(normal, high ? 5 : .29 + Math.random() * .75).normalize();
        emitters[LAYERS.length + 1].burst(1, from, side, ground.y, DIRT, thrust * .69, 2.16);
        emitters[LAYERS.length].burst(1, from, side, ground.y, DUST_PALE, 1.77, 1.58);
        emitters[LAYERS.length + 2].burst(1, from, side, ground.y, undefined, high ? .71 : .96, 1.62);
        emitters[FIRST_FILM + 1].burst(1, from, side, ground.y, undefined, high ? .91 : 1.24, 1.19);
      }
    }
    if (this.film) for (let i = FIRST_FILM; i < FIRST_ROUND; i++) this.fire(i, ground, normal);
  }
  round(ground, normal = UP) {
    from.copy(ground).addScaledVector(normal, 0.09);
    for (let i = FIRST_ROUND; i < EMITTERS.length; i++)
      this.effect.emitters[i].burst(EMITTERS[i][1], from, normal, ground.y);
  }
  // The first two round emitters are the hot spray and falling cinders.
  // Hits into the same flash still throw distinct sparks. No dirt on a cab.
  plume(at, normal) {
    this.effect.emitters[FIRST_ROUND + 3].burst(1, at, normal);
  }
  impact(at, normal, floor, shared) {
    this.effect.emitters[FIRST_ROUND].burst(shared ? 3 : 6, at, normal, floor);
    if (!shared) this.effect.emitters[FIRST_ROUND + 1].burst(3, at, normal, floor);
  }
  fire(i, at, normal, count = EMITTERS[i][1], tint, weight = 0) {
    const [name] = EMITTERS[i], emitter = this.effect.emitters[i], floor = at.y;
    // From the blast's heart, half a metre up (pixelfx's y = -5 px); dust
    // from the floor.
    const rolls = name === "dust" || name === "landing" || name === "filmWall" || name === "slamDust";
    from.copy(at).y += rolls ? 0.3 : 0.5;
    if (!rolls) {
      const speed = name === "streak" || name === "spark" ? .66 : name === "smoke" ? .41 : .26;
      // Lift the slower embers into the cooling wake. Hot streaks still
      // stop immediately and no extra particles are emitted on a salvo.
      const tail = name === "ember" ? .86 : name === "chip" ? .51 : 0;
      emitter.burst(count, from, UP, floor, tint, 1 + weight * speed, 1 + weight * tail);
      return;
    }
    const lift = name === "filmWall" ? .55 : weight ? .053 : .18;
    const slow = name === "landing";
    for (let k = 0; k < count; k++) {
      const a = (weight ? (k + .64 * Math.random()) / count : Math.random()) * Math.PI * 2;
      side.set(Math.cos(a), 0, Math.sin(a));
      side.addScaledVector(normal, lift - side.dot(normal)).normalize();
      emitter.burst(1, from, side, floor, tint, 1 + weight * (slow ? 4.65 : 1.6),
        1 + weight * (slow ? .51 : .18));
    }
  }
  // Everything in flight gone (a shot starting over).
  clear() {
    for (const p of this.pending) this.pool.release(p);
    this.pending.length = 0;
    this.effect.reset();
    this.effect.stop();
  }
  update(dt) {
    for (let k = this.pending.length - 1; k >= 0; k--) {
      const p = this.pending[k];
      p.wait -= dt;
      if (p.wait > 0) continue;
      this.fire(p.i, p.at, p.normal, p.count, p.tint, p.weight);
      this.pending.splice(k, 1);
      this.pool.release(p);
    }
    this.effect.update(dt);
  }
  dispose() {
    this.pending.length = 0;
    this.effect.dispose();
  }
}
