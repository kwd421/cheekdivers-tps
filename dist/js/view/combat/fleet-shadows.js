import { MEDIA } from "../../content/fx/fleet-media.js";
const { shipsArt } = MEDIA;
import * as THREE from "three";
import { projectGround, groundDecalGeometry } from "../../engine/render/ground-projection.js";
import { MeshEffectBatch } from "../../engine/render/effect-batch.js";
import { FleetWarp } from "./fleet-warp.js";
import { RUN, runIn, runOut } from "./fleet-run.js";
import { CALLS } from "../../content/calls.js";
import { EffectPool } from "../../engine/lib/effect-pool.js";
import { GATE } from "./warp-gate.js";

// A salvo call's fleet overhead (support-calls.js fleets), after the Fatima
// teaser PV 1:58-2:02, as shadows on the ground (the camera never sees the
// sky): the flagship warps in, then its escorts one by one on their beats
// of the PV's warp sound (the call's warps, call time: the flagship's
// first, an escort for each after), each pushed out of its warp gate
// after its bars of light, flickering through the PV's colours and going
// dark (fleet-warp.js). The fleet comes in over wherever the player is as the
// flagship warps (not the beacon): escorts scatter freely around it,
// with a small separation to avoid piling up while allowing silhouettes
// to overlap. No screen bounds constrain the fleet. Each ship's size
// varies by SHIP.vary; all bows and warp paths share the same heading. They drift along the
// player-to-beacon heading at warp start; once the salvo is over (fleet.out) each shadow stretches thin and
// jumps away ahead, gone by OUT.last + WARP.settle + WARP.streak.
// Where calls happen in the world (alone: rules callsInWorld, user 2026-12-12) no gate, light or hull is drawn: each
// shadow runs in long from far back along the course and contracts into the ship as it stops, and leaves the same way
// (fleet-run.js), the ships ALONE.size times as big (a first value).
const SHIP = { flagship: 20.8, escort: 8.45, vary: 0.15, drift: 0.6 };
// Ellipse in flagship lengths (nose ahead, -z), none far off on its own;
// no two hulls' rectangles overlap, clear metres apart at least (user
// 2026-11-12); a crowded try widens the ellipse up to grow times.
const GROUP = { across: 0.9, along: 0.75, lead: 0.15, clear: 1, attempts: 80, grow: 2 };

// Warp out (and the in's lead time before a beat, its lights' first).
const WARP = { streak: 0.18, settle: 0.27, stretch: 6, shadow: 0.42 };
const ALONE = { size: 1.5, out: 1.2 - RUN.seconds }; // out: the last to go, its run done within the call's warpOut
const OUT = { last: 0.55, flagship: 0.7, jump: 3 };

// The ships' top-view silhouettes (Astra, 2026-11-10: 12 ships, nose up,
// REEDLINE-작업파일/assets/ship-silhouettes; the battlecruiser turned nose
// up, 2026-11-10) packed in one atlas, so the fleet is one texture and one
// program: [name, u0, v0, u1, v1, width/length, inked share of its
// rectangle (alpha > 0.5, measured off fleet-ships.png 2026-11-12)]. The flagship is any of
// them, picked per fleet (user 2026-11-10); the escorts are the others, each once (shuffled; repeats only past their count).
const SHIPS = [
  ["battlecruiser", 0.02246, 0.67188, 0.22656, 0.99479, 0.842, 0.557],
  ["yamato", 0.34668, 0.67188, 0.40234, 0.99479, 0.2293, 0.493],
  ["super-galaxy-dai-gurren", 0.57227, 0.67188, 0.67773, 0.99479, 0.4339, 0.353],
  ["redeemer", 0.83008, 0.67188, 0.91992, 0.99479, 0.3711, 0.545],
  ["machariel", 0.07617, 0.33854, 0.17383, 0.66146, 0.4013, 0.537],
  ["xyston", 0.30469, 0.33854, 0.44531, 0.66146, 0.5793, 0.47],
  ["sajuuk", 0.58887, 0.33854, 0.66016, 0.66146, 0.2923, 0.596],
  ["magellan", 0.82812, 0.33854, 0.9209, 0.66146, 0.3824, 0.457],
  ["brunhild", 0.07422, 0.00521, 0.17578, 0.32812, 0.4176, 0.4],
  ["elysion", 0.32324, 0.00521, 0.42676, 0.32812, 0.4277, 0.502],
  ["vic-viper", 0.53516, 0.00521, 0.71484, 0.32812, 0.7435, 0.414],
  ["probe", 0.78613, 0.00521, 0.96387, 0.32812, 0.7331, 0.597],
];
// A ship's plane, one metre long, its width by its outline, its UVs its
// atlas cell (the nose at -z).
// Sizes are by the shadow's own inked area, not length or rectangle (user
// 2026-11-12): a slender or gappy hull is drawn bigger so it covers what an
// average ship would.
const escortOrder = () => Math.random() - 0.5;
const INK = (ship) => ship[5] * ship[6];
const AREA_INK = SHIPS.reduce((sum, ship) => sum + INK(ship), 0) / SHIPS.length;
function shipGeometry([, u0, v0, u1, v1, aspect]) {
  const g = new THREE.PlaneGeometry(aspect, 1).rotateX(-Math.PI / 2), uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) ? u1 : u0, uv.getY(i) ? v1 : v0);
  return g;
}

// World calls have no gate or hull. Share a single quad between the ships.
// The projector still clips the actual footprint of each individual shadow.
const black = new THREE.Color(0), heading = new THREE.Quaternion();
function shadowSheet(group, map, count) {
  const material = new THREE.MeshBasicMaterial({ map, vertexColors: true, transparent: true, depthWrite: false });
  material.name = "Fleet silhouettes";
  material.onBeforeCompile = shader => {
    shader.vertexShader = "attribute vec4 fxData;\n" + shader.vertexShader.replace("#include <uv_vertex>", `
      #include <uv_vertex>
      vMapUv = mix(fxData.xy, fxData.zw, vMapUv);
    `);
  };
  const batch = new MeshEffectBatch(group, groundDecalGeometry(1), material, count, { order: 1, data: true, fixed: true });
  projectGround(batch.mesh).userData.groundProjectionStamp = true;
  return batch;
}

export class FleetShadows {
  constructor(scene, renderer = null, reserve = true, alone = false, players = 1) {
    this.scale = alone ? ALONE.size : 1;
    this.pose = { length: 1, width: 1, shift: 0, presence: 0 };
    this.scene = scene;
    this.texture = new THREE.TextureLoader().load(shipsArt, t => renderer?.initTexture(t));
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.geometries = new Map(alone ? [] : SHIPS.map((ship) => [ship[0], shipGeometry(ship)]));
    this.fleets = new Map();
    this.warp = alone ? null : new FleetWarp(WARP.shadow, renderer);
    this.offset = new THREE.Vector3();
    this.scaleAt = new THREE.Vector3();
    this.slots = new Map();
    if (reserve) for (const [kind, call] of Object.entries(CALLS)) if (call.warps) {
      this.slots.set(kind, new EffectPool(() => this.reserveFleet(call.warps), players, { fixed: true }));
    }
  }
  // Materials are per ship (each fades on its own); one program for all.
  ship(map, color) {
    return new THREE.MeshBasicMaterial({ map, color, transparent: true, opacity: 0, depthWrite: false });
  }
  reserveFleet(beats) {
    const group = new THREE.Group(), ships = [], geometry = this.geometries.get(SHIPS[0][0]);
    const sheet = this.warp ? null : shadowSheet(group, this.texture, beats.length);
    if (sheet) this.scene.add(group); // Warm the live buffers, including all atlas cells.
    for (let i = 0; i < beats.length; i++) {
      if (sheet) {
        ships.push({ half: {}, beat: beats[i], cell: null });
        continue;
      }
      const shadow = projectGround(new THREE.Mesh(geometry, this.ship(this.texture, 0)));
      shadow.renderOrder = 1;
      shadow.frustumCulled = false;
      group.add(shadow);
      ships.push({ shadow, turn: 0, half: {}, beat: beats[i], warp: this.warp?.build(group, geometry, this.texture) });
    }
    return { group, sheet, ships, escorts: SHIPS.slice(), at: {}, dir: {} };
  }
  show(fleet, f, player) {
    const { group, ships, escorts, at, dir } = fleet;
    at.x = player.x; at.y = player.y; at.z = player.z;
    const dx = f.target.x - player.x, dz = f.target.z - player.z, distance = Math.hypot(dx, dz);
    dir.x = distance > 0.001 ? dx / distance : 0;
    dir.z = distance > 0.001 ? dz / distance : -1;
    f.at = at; f.dir = dir; f.from = f.age;
    fleet.from = f.age;
    fleet.id = f;
    group.position.set(at.x, at.y + 0.05, at.z);
    group.rotation.y = Math.atan2(dir.x, dir.z) + Math.PI;
    const flagshipIndex = Math.floor(Math.random() * SHIPS.length);
    let n = 0;
    for (let i = 0; i < SHIPS.length; i++) if (i !== flagshipIndex) escorts[n++] = SHIPS[i];
    escorts.length = n;
    escorts.sort(escortOrder);
    for (let i = 0; i < ships.length; i++) {
      const s = ships[i], flagship = i === 0, ship = flagship ? SHIPS[flagshipIndex] : escorts[(i - 1) % n];
      const size = (flagship ? SHIP.flagship : SHIP.escort) * this.scale * Math.sqrt(AREA_INK / INK(ship)) * (1 + (Math.random() * 2 - 1) * SHIP.vary);
      const halfX = size * ship[5] / 2, halfZ = size / 2, L = SHIP.flagship * this.scale;
      let x = 0, z = -GROUP.lead * L;
      for (let trial = 0; !flagship && trial < GROUP.attempts; trial++) {
        const spread = 1 + (GROUP.grow - 1) * trial / GROUP.attempts,
          angle = Math.random() * Math.PI * 2, radius = Math.sqrt(Math.random()) * spread;
        x = Math.cos(angle) * radius * GROUP.across * L;
        z = (Math.sin(angle) * radius * GROUP.along - GROUP.lead) * L;
        let j = 0;
        for (; j < i; j++) {
          const other = ships[j];
          if (Math.abs(x - other.x) < halfX + other.half.x + GROUP.clear &&
              Math.abs(z - other.z) < halfZ + other.half.z + GROUP.clear) break;
        }
        if (j === i) break;
      }
      s.size = size;
      s.half.x = halfX;
      s.half.z = halfZ;
      s.ink = size * size * INK(ship);
      s.x = x;
      s.z = z;
      s.out = flagship ? (this.warp ? OUT.flagship : ALONE.out) : Math.random() * OUT.last;
      if (fleet.sheet) { s.cell = ship; continue; }
      s.shadow.geometry = this.geometries.get(ship[0]);
      s.shadow.position.set(x, 0, z);
      s.shadow.scale.set(size, 1, size);
      this.warp?.reset(s.warp, s, flagship, ship);
    }
    if (!fleet.sheet) this.scene.add(group);
  }
  // player: where the fleet comes in, as the flagship warps.
  update(fleets, player) {
    for (const f of fleets) {
      if (!this.fleets.has(f)) {
        if (f.age < f.call.warps[0] + (this.warp ? GATE.open : 0)) continue;
        const fleet = this.slots.get(f.kind)?.take();
        if (!fleet) continue;
        this.show(fleet, f, player);
        this.fleets.set(f, fleet);
      }
      const { group, sheet, ships, at, dir, from } = this.fleets.get(f), t = f.age, out = f.out ?? -Infinity;
      group.position.x = at.x + dir.x * SHIP.drift * (t - from);
      group.position.z = at.z + dir.z * SHIP.drift * (t - from);
      sheet?.clear();
      for (const s of ships) {
        const q = out - s.out;
        if (sheet) {
          const pose = q < 0 ? runIn(t - s.beat, this.pose) : runOut(q, this.pose);
          if (pose.presence <= 0) continue;
          this.scaleAt.set(s.half.x * pose.width, 1, s.half.z * pose.length);
          this.offset.set(s.x, 0, s.z + s.size * pose.shift);
          const cell = s.cell;
          sheet.add(this.offset, heading, this.scaleAt, black, WARP.shadow * pose.presence, cell[1], cell[2], cell[3], cell[4]);
          continue;
        }
        if (q < 0) {
          // Warp in: in its gate's light (fleet-warp.js), then the shadow.
          s.shadow.material.opacity = WARP.shadow * this.warp.update(s.warp, s, t - s.beat);
          continue;
        }
        // Warp out: the shadow itself (no colour) stretches thin and jumps
        // ahead, fading as it goes.
        const leave = Math.min(1, q / (WARP.settle + WARP.streak)), stretch = leave * leave;
        s.shadow.scale.set(s.size * (1 - 0.7 * stretch), 1, s.size * (1 + WARP.stretch * stretch));
        const back = -stretch * s.size * OUT.jump;
        s.shadow.position.set(s.x, 0, s.z + back);
        s.shadow.material.opacity = WARP.shadow * (1 - leave);
      }
      sheet?.flush();
    }
    for (const fleet of this.fleets.values()) if (!fleets.includes(fleet.id)) {
      const f = fleet.id;
      if (fleet.sheet) {
        fleet.sheet.clear();
        fleet.sheet.flush();
      } else fleet.group.removeFromParent();
      fleet.id = null;
      this.fleets.delete(f);
      this.slots.get(f.kind).release(fleet);
    }
  }
  disposeFleet({ group, sheet }) {
    group.removeFromParent();
    if (sheet) { sheet.dispose(); return; }
    for (const mesh of group.children) mesh.material.dispose();
  }
  // A mesh for each program (support-calls-view.js warms them at loading).
  warmMeshes() {
    if (!this.warp) return []; // World calls warm their sheet in the scene.
    return [projectGround(new THREE.Mesh(this.geometries.get(SHIPS[0][0]), this.ship(this.texture, 0))), ...(this.warp?.warmMeshes(this.texture) ?? [])];
  }
  dispose() {
    for (const fleet of this.fleets.values()) this.disposeFleet(fleet);
    for (const pool of this.slots.values()) for (const fleet of pool.free) this.disposeFleet(fleet);
    this.fleets.clear();
    this.texture.dispose();
    this.warp?.dispose();
    for (const g of this.geometries.values()) g.dispose();
  }
}
