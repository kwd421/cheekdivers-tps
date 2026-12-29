import * as THREE from "three";

// What a spring chain of a rig actor (rig-actor.js) keeps to besides its
// springs, all of it named in the rig file, points in the pose the parts were
// made in (standing):
//   Beside - a panel stays in front of or behind limbs. `beside`: { dir: 1
//     (front) or -1 (back), limbs: [{ a, b: bones, ra, rb: radii, start: only
//     from the limb's start }] }, in the actor's own front (z).
//   Sheet - a panel's outer side, which another chain lies on (`over`: the
//     names of the panels): the next layer is never nearer to the body than
//     the outside of the layer under it, as layered clothing's cages do.
//     `sheet`: per joint null or { c: a point of the side, n: out of it,
//     w: across it, half: [from, to] along w }.
//   Strand - chains of one mass of hair go together: each is drawn along by how
//     far its neighbours (`among`: { with: their names, share: 0..1 }) are from
//     where the head would carry them, so one pushed aside is not left alone.
//     `spread`: at most that many times as far from a neighbour as when made, so
//     the mass stays one and its ends never fan out.
//   Ride - where a chain lies when it is held close (a roll, a fall: the
//     actor's `gather`). `ride`: per joint null or { at: its place, by:
//     [[bone, share], ...] }: carried by those bones as skin is; `away`: 1 (to the
//     front), -1 or 0 (it stays over where it is), the way what would lie
//     under the ground goes along it (unset: the side of the body it is on).
//   Wrap - where a panel lies instead when it is held close: wound round a limb
//     as a string round its joints, bent or straight, so it stays round and as
//     long as it is. `wrap`: { limb: its bones, top first (a list of bones in
//     place of one: the middle of them), hips: the bone whose
//     front and side the turn is seen in, r: metres off the joints, way: 1 down
//     the front first, -1 the back, from: the chain's joint it starts at (0;
//     the ones above lie as `ride` says), aside: metres to the side }.
//   Fold - a side of a panel that turns in round the limb under it as the
//     panel is held close. A rig file's `folds`: [{ b: its bone, a child of the
//     panel's joint, at: a point of the crease, axis: along it, turn: degrees }].
const V = THREE.Vector3, Q = THREE.Quaternion;
const EDGE = .05, DEEP = .22, OVERLAP = .25; // how far past a panel's edge it still holds (fading), how deep a joint may lie in it, how far its joints' spans overlap

// Friction and air drag, in the actor's local travel direction. Apply
// before distance and contact constraints so feet and floor still win.
// A loose panel catches more air towards the free edge. Its leading edge
// parts to either side of the leg while running. No lift in a roll.
export function trailStep(to, chain, n, height, heading, up, speed, dt, loose) {
  const v = Math.min(4, speed) * loose;
  if (v <= 0) return;
  if (height < .006) to.addScaledVector(heading, -v * dt * .48);
  const hem = chain.hem;
  if (!hem || n < hem.from) return;
  const t = (n + 1 - hem.from) / (chain.b.length - hem.from);
  const flow = v * v * dt * dt * t;
  const ahead = Math.max(0, heading.z * hem.face);
  to.addScaledVector(heading, -flow * hem.drag);
  to.addScaledVector(up, flow * hem.lift * t);
  to.x += hem.side * flow * ahead * hem.part;
}

// Updraft in rig space. Steer each link, never the attachment. Neighbours
// feel the same wave a little later down the length and across the sheet.
// Leave the final say to the strand, length, body and floor constraints.
export function windStep(to, chain, n, from, length, x, sleeve, load, phase) {
  const hair = chain.hang && !sleeve, hem = chain.hem;
  if (!hair && !sleeve && !hem) return;
  const u = n / (chain.b.length - 1), side = Math.sign(x);
  // Let the tips trail their roots, but keep adjacent locks in the
  // same gust. Opposite forces across a parting pinch the tail flat.
  const acrossPhase = x * (hair ? 1.25 : 4);
  const a = (hair ? .71 * phase : phase) - u * (hair ? 3.8 : 2.8) + acrossPhase;
  const wave = Math.sin(a) + .36 * Math.sin(a * 1.71 - u * 2 + acrossPhase * 1.5);
  const bend = load * (hair ? .52 + .14 * u : .42 * (.42 + .58 * u));
  // Sleeve fabric spills outboard, never over the face. The front
  // split of a skirt flares to the sides instead of through the knees.
  const across = hair ? x * .61 + .36 * wave : side * ((sleeve ? .76 : .49) + .23 * wave);
  const lift = hair ? 1.31 + .31 * wave : (sleeve ? -.13 : -.36) + .33 * wave;
  const back = hem?.face > 0 ? .25 : (hair ? -.39 : sleeve ? -.73 : -.99) + .22 * Math.cos(a);
  to.x += bend * (from.x + length * across - to.x);
  to.y += bend * (from.y + length * lift - to.y);
  to.z += bend * (from.z + length * back - to.z);
}

export class Beside {
  constructor({ dir, limbs }, bones) { this.dir = dir; this.limbs = limbs.map(l => ({ ...l, A: bones[l.a], B: bones[l.b] })); }
  keep(at) {
    for (const { A, B, ra, rb, start } of this.limbs) {
      const a = A.w, b = B.w;
      if (at.y < Math.min(a.y, b.y) - .02 || at.y > Math.max(a.y, b.y) + .02) continue;
      const u = start ? 0 : Math.max(0, Math.min(1, (a.y - at.y) / Math.max(.001, a.y - b.y))), z = a.z + (b.z - a.z) * u + this.dir * (ra + (rb - ra) * u);
      at.z = this.dir > 0 ? Math.max(at.z, z) : Math.min(at.z, z);
    }
  }
}

export class Sheet {
  constructor(chain, bones) {
    this.joints = chain.sheet.map((s, n) => {
      const bone = bones[chain.b[n]], next = bones[chain.b[n + 1]];
      if (!s || !next) return null;
      const back = new Q().copy(bone.wq).invert(), along = new V().copy(next.w).sub(bone.w).applyQuaternion(back), len = along.length();
      return { bone, back, len, along: along.divideScalar(len), c: new V(...s.c).sub(bone.w).applyQuaternion(back), n: new V(...s.n).applyQuaternion(back), w: new V(...s.w).applyQuaternion(back), half: s.half };
    }).filter(Boolean);
    this.p = new V(); this.q = new Q(); this.out = new V();
  }
  // Moves `at` out to `gap` metres outside the panel (`share` of the way); whether it had to.
  keep(at, gap, share = 1) {
    const { p, q, out } = this;
    let most = 0;
    for (const j of this.joints) {
      p.copy(at).sub(j.bone.w).applyQuaternion(q.copy(j.bone.wq).invert());
      const t = p.dot(j.along) / j.len;
      if (t < -OVERLAP || t > 1 + OVERLAP) continue;
      p.sub(j.c);
      const s = p.dot(j.w), d = p.dot(j.n), past = Math.max(0, j.half[0] - s, s - j.half[1]);
      if (past > EDGE || d < -DEEP || d > gap) continue;
      const need = (gap - d) * (1 - past / EDGE);
      if (need > most) { most = need; out.copy(j.n).applyQuaternion(j.bone.wq); }
    }
    if (most) at.addScaledVector(out, most * share);
    return most > 0;
  }
}

const TURN = 2 * Math.PI, SPIRAL = .012; // a second layer lies this far over the first
export class Wrap {
  constructor({ limb, hips, r, way, from = 0, aside = 0 }, chain, bones) {
    this.limb = limb.map(b => [b].flat().map(one => bones[one])); this.hips = bones[hips]; this.r = r; this.way = way; this.aside = aside; this.root = bones[chain.b[from]];
    let gone = 0;
    this.joints = chain.b.map((b, n) => ({ gone: gone += n > from ? bones[b].len : 0, at: new V() }));
    this.p = this.limb.map(() => ({ u: 0, v: 0, s: 0, w: new V() })); // out on the panel's side, down, sideways (from the limb's top), the place
    this.out = new V(); this.down = new V(); this.side = new V(); this.d = new V();
  }
  // The joints' places on the limb as it is now, by their length along the string.
  wind() {
    const { limb, hips, way, p, out, down, side, d, joints, root, aside } = this, top = p[0].w;
    out.set(0, 0, way).applyQuaternion(hips.wq); down.set(0, -1, 0).applyQuaternion(hips.wq); side.set(1, 0, 0).applyQuaternion(hips.wq);
    for (let i = 0; i < p.length; i++) {
      const w = p[i].w.set(0, 0, 0);
      for (const bone of limb[i]) w.addScaledVector(bone.w, 1 / limb[i].length);
      d.copy(w).sub(top); p[i].u = d.dot(out); p[i].v = d.dot(down); p[i].s = d.dot(side); }
    // `turn`: how far the string has turned from straight down; it lies on the side (cos, sin) of the joint `i`.
    let i = 0, turn = 0, next = 0, to = 0, edge = 0, arc = 0, s = 0;
    const seek = (least) => {
      let best = Infinity;
      for (let j = 0; j < p.length; j++) {
        const u = p[j].u - p[i].u, v = p[j].v - p[i].v, len = Math.hypot(u, v);
        if (j === i || len < 1e-3) continue;
        let more = Math.atan2(-u, v) - turn; more -= TURN * Math.floor((more - least) / TURN);
        if (more < best) { best = more; next = j; edge = len; }
      }
      to = turn + best;
    };
    const place = (j, a, t) => {
      const r = this.r + SPIRAL * Math.max(0, a) / TURN, A = p[i], B = p[next];
      j.at.copy(top).addScaledVector(out, A.u + (B.u - A.u) * t + r * Math.cos(a)).addScaledVector(down, A.v + (B.v - A.v) * t + r * Math.sin(a)).addScaledVector(side, aside + A.s + (B.s - A.s) * t);
    };
    seek(-.75 * Math.PI);
    if (to < 0) turn = to;
    arc = this.r * (to - turn);
    place(joints[0], turn, 0);
    const lead = joints[0].at.distanceTo(root.w); // from the chain's root to the limb
    for (let n = 1; n < joints.length; n++) {
      const g = joints[n].gone - lead;
      if (g < 0) { place(joints[n], turn, 0); joints[n].at.lerp(root.w, -g / lead); continue; }
      for (let k = 0; k < 12 && g > s + arc + edge; k++) { s += arc + edge; i = next; turn = to; seek(0); arc = this.r * (to - turn); }
      const a = g - s;
      if (a < arc) place(joints[n], turn + a / this.r, 0); else place(joints[n], to, Math.min(1, (a - arc) / edge));
    }
  }
  // One joint of it, as a Ride.
  ride(n) { const { at } = this.joints[n]; return { place: (out, floor, up) => { out.copy(at); const under = floor - out.dot(up); if (under > 0) out.addScaledVector(up, under); return out; } }; }
}

export class Fold {
  constructor({ b, at, axis, turn }, bones) {
    const bone = this.bone = bones[b], on = this.on = bones[bone.p], back = new Q().copy(on.wq).invert();
    this.l = new V(...at).sub(on.w).applyQuaternion(back); this.axis = new V(...axis).applyQuaternion(back); this.turn = turn * Math.PI / 180;
    this.q = new Q();
    bone.fold = this;
  }
  pose(gather) {
    const { bone, on, l, axis, turn, q } = this;
    bone.w.copy(l).applyQuaternion(on.wq).add(on.w);
    bone.wq.copy(on.wq).multiply(q.setFromAxisAngle(axis, turn * gather));
  }
}

export class Strand {
  constructor(chain, top, bones) {
    const back = new Q().copy(top.wq).invert();
    this.top = top; this.share = chain.among.share; this.spread = chain.among.spread; this.by = []; this.gap = [];
    this.joints = chain.b.map(b => ({ bone: bones[b], l: new V().copy(bones[b].w).sub(top.w).applyQuaternion(back), off: new V() }));
    this.p = new V();
  }
  // After joint `n` has moved; before it moves (`at`, and `from`, where it was: the shift is no speed).
  note(n) { const { bone, l, off } = this.joints[n]; off.copy(bone.w).sub(this.p.copy(l).applyQuaternion(this.top.wq).add(this.top.w)); }
  // Joint `n` moved to `at`: drawn back half the way to within `spread` of each neighbour (the neighbour keeps the other half).
  close(n, at) {
    const { by, spread, joints, p } = this;
    if (!spread) return;
    for (let i = 0; i < by.length; i++) {
      const gaps = this.gap[i] ??= by[i].joints.map((o, k) => joints[k].l.distanceTo(o.l)), most = spread * gaps[n]; // (as made)
      p.copy(at).sub(by[i].joints[n].bone.w); const d = p.length();
      if (d > most) at.addScaledVector(p, -(d - most) / d / 2);
    }
  }
  draw(n, at, from) {
    const { by, p, joints, share } = this;
    p.set(0, 0, 0); for (let i = 0; i < by.length; i++) p.add(by[i].joints[n].off);
    p.divideScalar(by.length).sub(joints[n].off).multiplyScalar(share);
    at.add(p); from.add(p);
  }
}

export class Ride {
  constructor({ at, by, away = Math.sign(at[2]) }, bones) {
    this.by = by.map(([b, share]) => ({ bone: bones[b], share, l: new V(...at).sub(bones[b].w).applyQuaternion(new Q().copy(bones[b].wq).invert()) }));
    this.away = away; this.p = new V();
  }
  // What would lie under the ground (a height along up, the world's up in the rig) lies along it, away from the body.
  place(out, floor, up) {
    out.set(0, 0, 0);
    for (const { bone, share, l } of this.by) out.addScaledVector(this.p.copy(l).applyQuaternion(bone.wq).add(bone.w), share);
    const under = floor - out.dot(up);
    if (under > 0) { out.z += this.away * under; out.addScaledVector(up, under); }
    return out;
  }
}
