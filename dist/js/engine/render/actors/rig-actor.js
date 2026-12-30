import * as THREE from "three";
import { rigMaterial, drawnBehind, lineBehind, overSight, drawnThrough } from "./rig-shaders.js";
import { attachOutlines } from "./outline.js";
import { contactShade } from "./rig-look.js";
import { faceCentre } from "./face-light.js";
import { RigGlow } from "./rig-glow.js";
import { Drape, hangFrame } from "./rig-drape.js";
import { BonePalette, bend, pressed, pressUniforms, RIGID_PARS } from "./rig-skinning.js";
import { placedAs } from "../placed-vertices.js";
import { shadowProxy, SHADOW_CELL } from "../shadow-proxy.js";
import { Beside, Sheet, Strand, Ride, Wrap, Fold, trailStep, windStep } from "./rig-layers.js";
import { loadRawMap } from "../staged-prepare.js";
import { flat, widthOf, unpackRig } from "./rig-file.js";

// An index list as made (an Array: three picks 16 or 32 bits) or packed (typed).
const indexOf = (i) => ArrayBuffer.isView(i) ? new THREE.BufferAttribute(i, 1) : i;

// The rig's see-through layers draw before the scene's particles (renderOrder 2..3, engine/particles.js):
// dust in front of her covers her blush and the eyes through her hair as it covers the rest (user 2026-12-09).
const FACE_BEFORE = 20, THROUGH = .12; // (THROUGH: rig metres)

// A rig file supplies bones, spring chains and skinned parts. Verlet
// integrates the chains at 60 Hz in rig metres. Each display pose moves
// rigid parts by matrix and uploads the palette for rig-skinning.js.
// A chain: `b` (bones), `k` (its spring: K), `own` (0..1: how much it keeps to
// its root's frame, not its last joint's), `trail` (dragged back over the
// floor), `hang` (0..1: how upright its rest is), `straight` (from this joint
// on, its rest goes on along the joint above instead of the bend it was made
// with: hair made spread out over the floor hangs), `settle` (seconds: after a
// hold its spring comes back over that long, not at once: it settles from where
// it was held), `hit` (the capsules it keeps out of), `beside`, `sheet`, `over`,
// `among`, `ride` and `wrap` (rig-layers.js).
// Optional in a rig file: `drapes` (rig-drape.js: bones cloth hangs from),
// `folds` (rig-layers.js: the sides of panels held close),
// `capsules` ({ n, a: [bone, [x, y, z]], b, ra, rb, dir }: placed in the pose the rig stands in;
// dir: pushes only to the front (1) or the back (-1)),
// a mesh's `gap` ([over the floor, more for what faces up]),
// a mesh's `bound` (its points are those of the standing pose, not the T) and
// `under` (two layers of cloth: how far behind the inner one is drawn;
// `underWhole`: all of it),
// `lit`: "none" (no shade) or "face" with the file's `face` ({ at: [x, z], r: [x, z] }: the middle and
// half sizes of the smooth head its light is taken from, rig-shaders.js), or `over` (hair that lies on clothes: drawn that much
// nearer to an eye behind her, rig-shaders.js drawnOver).
const V = THREE.Vector3, Q = THREE.Quaternion, M4 = THREE.Matrix4;
const STEP = 1 / 60, MOST = 5, FLOOR = -.510; // seconds a step, steps a frame at most
// A chain's spring: stiffness (and what it loses per joint), gravity, drag, collision radius.
const K = { st: .1, fall: 0, g: .8, dr: .10, rad: .006 };
const LAID_DOWN = [.1, .6], LAID_LOOSE = .85; // 1 - up.y (the world's up in the rig) from upright to laid down; how much weaker a robe flap's spring is laid down
const UPRIGHT = [.45, .8], TIGHTEN = .08, LOOSEN = .35; // the hips' up axis (its height) from tumbling to upright; seconds to hold the chains close and to let them go
const NO_GAP = Object.freeze([0, 0]);
const HELD = .55, LATE = 4, LAY = .5, SETTLE_DRAG = .6; // the stiffness of a chain held close (gather 1). What pushes it comes back little by little, or it pinches the hair lying
// folded on it: the body over the last quarter of a hold (1 / LATE), the panel under it (`over`) in the LAY seconds after it.
// A `settle` chain is pulled to its held place by HELD times the cube of its hold, and swings that much more slowly (SETTLE_DRAG)
const euler = new THREE.Euler(0, 0, 0, "YXZ");
const eased = (t) => t * t * (3 - 2 * t);
const setE = (q, x, y, z) => q.setFromEuler(euler.set(x, y, z, "YXZ"));
const matrix3 = (a, out) => out.set(a[0], a[1], a[2], 0, a[3], a[4], a[5], 0, a[6], a[7], a[8], 0, 0, 0, 0, 1);
function chainRoot(out, b, top, turn) {
  out.copy(b.l); top.drape?.root(out);
  return out.applyQuaternion(turn).add(top.w);
}

export class RigActor {
  // data: the parsed rig file; textures: name -> THREE.Texture (rig mesh `tex` + "_t.png");
  // lineLook: its line's look, as a character material's userData.lineLook ("crayon": outline-crayon.js).
  constructor(data, textures, { light = [.35, .75, .6], lineLook = null, floorGap = .01 } = {}) {
    this.data = data;
    this.shade = contactShade(data);
    this.group = new THREE.Group();
    this.group.name = "Rig actor";
    this.ownLight = new V(...light).normalize(); // its toon light, in its own frame
    this.light = this.ownLight.clone(); // the same in the world (faceGhosts())
    this.lineLook = lineLook;
    this.walk = 0; this.phase = 0; this.clock = 0; this.rest = 0;
    const bones = data.bones;
    this.id = {};
    bones.forEach((b, i) => { this.id[b.n] = i; });
    this.bones = bones.map(b => {
      const o = new V(...b.o);
      return { n: b.n, p: b.p, o, l: o.clone().sub(b.p < 0 ? new V() : new V(...bones[b.p].o)), q: new Q(), w: new V(), wq: new Q(), prev: new V(), len: 0, chain: null };
    });
    this.chains = data.chains;
    const mq = new M4();
    for (const c of this.chains) {
      c.bq = c.bq ? new Q().setFromRotationMatrix(matrix3(c.bq, mq)) : new Q();
      const first = this.bones[c.b[0]];
      if (c.topo) first.l.copy(first.o).sub(new V(...c.topo));
      for (const i of c.b) this.bones[i].chain = c;
    }
    this.drapes = (data.drapes || []).map(spec => new Drape(spec, this.bones));
    this.capsules = (data.capsules || []).map(c => ({ ...c, at: [c.a, c.b].map(([bone, p]) => ({ bone: this.bones[bone], p: new V(...p) })), a: new V(), b: new V() }));
    for (const c of this.chains) { c.k = { ...K, ...c.k }; c.held = 0; c.solids = this.capsules.filter(solid => c.hit?.includes(solid.n)); c.keeps = c.beside && new Beside(c.beside, this.bones); }
    // Scratch for the frame (nothing is made per step).
    const v = () => new V();
    this.s = { rest: v(), own: v(), cur: v(), nx: v(), d: v(), ab: v(), q: v(), la: v(), lb: v(), tw: new Q(), tq: new Q(), up: v() };
    this.floor = FLOOR; // the ground under the actor, rig metres: a height along `up`
    this.floorGap = floorGap;
    // The world's up in the rig's space (its owner sets it: a body laid down by its group, rig-dress.js):
    // what falls falls against it, the floor is square to it.
    this.up = new V(0, 1, 0);
    this.travel = new V(0, 0, 1);
    this.gather = 0; // 0..1: how close to the body the chains are held (leaning())
    this.laid = 1; // 0..1: how much a chain lies on the panels under it again after a hold
    this.inverse = new M4();
    this.matrices = this.bones.map(() => new M4());
    this.boundTo = data.meshes.some(m => m.bound) ? this.bones.map(() => new M4()) : null; // the standing pose undone (bind())
    this.bound = this.boundTo && this.bones.map(() => new M4());
    this.palette = new BonePalette(this.bones.length * (this.boundTo ? 2 : 1)); // the matrices, then those of the standing pose's parts
    this.parts = [];
    this.ghosts = [];
    this.nearer = { value: 0 }; // how far the eye is behind her (0..1)
    this.blink = { value: 0 }; this.wink = { value: 0 }; this.gaze = { value: new THREE.Vector2() }; this.press = pressUniforms();
    this.dizzy = { value: new THREE.Vector2() };
    this.flashAt = { value: new THREE.Vector4(0, 0, 0, 0) };
    const { at, r } = data.face ?? { at: [0, 0], r: [1, 1] };
    this.faceAt = { value: new THREE.Vector4(...at, ...r) };
    this.faceY = { value: 0 }; // the height of its middle (build())
    this.build(textures);
    this.bind();
    this.place();
  }
  build(textures) {
    for (const m of this.data.meshes) {
      const g = new THREE.BufferGeometry();
      // (nested as made, or flat from the packed buffer: rig-file.js)
      g.setAttribute("position", new THREE.Float32BufferAttribute(flat(m.v), 3));
      g.setAttribute("normal", new THREE.Float32BufferAttribute(flat(m.n), 3));
      if (m.uv) g.setAttribute("uv", new THREE.Float32BufferAttribute(flat(m.uv), 2));
      if (m.hp) {
        g.setAttribute("hp", new THREE.Float32BufferAttribute(flat(m.hp), 3));
        g.setAttribute("hn", new THREE.Float32BufferAttribute(flat(m.n), 3));
        g.setAttribute("on", new THREE.Float32BufferAttribute(flat(m.on), 3));
        g.setAttribute("ow", new THREE.Float32BufferAttribute(m.ow, 1));
        g.setAttribute("inn", new THREE.Float32BufferAttribute(m.inn, 1));
      } else if (m.ow) g.setAttribute("ow", new THREE.Float32BufferAttribute(m.ow, 1));
      g.setIndex(indexOf(m.i));
      // (a vertex's bones, the heaviest first)
      const joints = flat(m.j), weights = flat(m.w), most = widthOf(m, "w");
      let rigidBone = joints[0];
      for (let i = 0; i < joints.length && rigidBone >= 0; i += most) if (!(weights[i] > .999 && joints[i] === joints[0])) rigidBone = -1;
      let bent = rigidBone >= 0 ? null : bend(g, { joints, weights, most, first: m.bound ? this.bones.length : 0 }, this.palette);
      if (m.press) bent = pressed(bent, this.press, m.press);
      m.pars = bent ? bent.pars : RIGID_PARS;
      const shared = { nearer: this.nearer, flashAt: this.flashAt, ...bent?.uniforms, L: { value: this.light }, faceAt: this.faceAt, faceY: this.faceY };
      if (m.blink) { g.setAttribute("lidDelta", new THREE.BufferAttribute(m.blink, 3)); shared.blink = this.blink; shared.wink = this.wink; }
      if (m.gaze) { shared.gaze = this.gaze; shared.dizzy = this.dizzy; }
      const part = { m, g, rigid: rigidBone, meshes: [], low: bent?.uniforms.bendLow?.value, up: bent?.uniforms.bendUp?.value };
      const tex = m.tex ? textures[m.tex] : null;
      if (m.k === "head") this.faceY.value = faceCentre(g).y;
      const mat = rigMaterial(m, tex, shared, this.lineLook, this.shade?.apply(m, shared));
      const lined = mat.userData.rigLine;
      const object = new THREE.Mesh(g, mat);
      object.frustumCulled = false;
      object.castShadow = !m.alpha && !m.flat; // the sun's shadow (a face or a lash casts none)
      object.receiveShadow = true;
      if (m.alpha) object.renderOrder = (m.order ?? 2) - FACE_BEFORE; // a face layer (blush, shade) under the scene's particles
      this.group.add(object);
      part.meshes.push(object);
      // Two-layered cloth (`under`): the sides turned away are drawn apart, behind the ones that face the eye.
      if (m.under && !m.underWhole) {
        const back = mat.clone();
        Object.assign(back.uniforms, mat.uniforms); // clone() copied them: link them again
        mat.side = THREE.FrontSide; back.side = THREE.BackSide;
        mat.shadowSide = THREE.DoubleSide; // one caster for both
        back.vertexShader = drawnBehind(mat, m.under).vertexShader;
        const inside = new THREE.Mesh(g, back);
        inside.receiveShadow = true;
        inside.frustumCulled = false;
        this.group.add(inside);
        part.meshes.push(inside);
      }
      if (lined) {
        // Pushed out along its normals, by `ow` where it has it: the common ones (outline.js: averaged where the
        // mesh is split; a split robe's hem tore its line apart), a hair's own (its strands' edges keep their line).
        if (m.hp) g.setAttribute("outlineSmooth", g.attributes.normal);
        if (m.hp || m.ow) g.setAttribute("outlineScale", g.attributes.ow);
        object.userData.ownHull = true;
        if (m.under) object.userData.lineSight = { metres: lineBehind(m.under) };
        else if (m.over) object.userData.lineSight = { metres: overSight({ ...m.over, by: m.over.by - (m.over.line ?? 0) }),
          pars: "uniform float nearer;", uniforms: { nearer: this.nearer } };
      }
      // The eyes seen through the hair (a faint ghost over what is at most THROUGH nearer: hair, not a wall).
      if (/^(lash|lower|crease)/.test(m.k)) {
        const gm = mat.clone();
        Object.assign(gm.uniforms, mat.uniforms); // clone() copied them: link them again
        gm.fragmentShader = mat.fragmentShader.replace(/(gl_FragColor=vec4\(.*?),(ac|al|1\.)\)/g, "$1,($2)*.20)"); // faint, flat parts too
        Object.assign(gm, { alphaToCoverage: false, transparent: true, depthWrite: false, vertexShader: drawnThrough(mat, THROUGH).vertexShader });
        let gg = g;
        if (m.gn) { gg = new THREE.BufferGeometry(); gg.attributes = g.attributes; gg.setIndex(indexOf(m.i.slice(0, m.gn))); }
        const ghost = new THREE.Mesh(gg, gm);
        ghost.frustumCulled = false;
        ghost.renderOrder = 9 - FACE_BEFORE; // after the face layers, still under the particles
        this.group.add(ghost);
        part.meshes.push(ghost);
        this.ghosts.push(ghost);
      }
      if (rigidBone >= 0) for (const o of part.meshes) o.matrixAutoUpdate = false;
      if (bent) for (const o of part.meshes) {
        o.userData.placed = bent; // (placed-vertices.js: the passes that draw it with another material)
        if (o.castShadow) o.customDepthMaterial = placedAs(new THREE.MeshDepthMaterial(), o);
      }
      this.parts.push(part);
    }
    attachOutlines(this.group, (o) => !o.userData.ownHull);
    // Attach ink before proxies stop the main meshes casting. Only a
    // precomputed contour is accurate enough to share with the ink.
    for (const { meshes, m } of this.parts) {
      const proxy = shadowProxy(meshes[0], this.data.shadowCell ?? SHADOW_CELL, m.contour);
      if (!proxy) continue;
      if (m.contour) for (const child of meshes[0].children) if (child.userData.outline) child.geometry = proxy.geometry;
      this.group.add(proxy); meshes.push(proxy);
    }
    for (const part of this.parts) { delete part.m.v; delete part.m.n; delete part.m.uv; delete part.m.j; delete part.m.w; delete part.m.hp; delete part.m.on; }
  }
  // Stand or walk (`amount` 0..1 of the walk), rotations about the T pose's world axes.
  pose(t, amount) {
    const { bones: B, id: ID, data: { relax } } = this;
    for (const b of B) if (!b.chain) b.q.identity();
    const cs = Math.cos(t), a = Math.sin(t) * amount, c = cs * amount, sw = .22 * a;
    setE(B[ID.LeftUpLeg].q, -.34 * a, 0, -.07); setE(B[ID.RightUpLeg].q, .34 * a, 0, .07);
    setE(B[ID.LeftLeg].q, (.08 + .38 * Math.max(0, cs)) * amount, 0, 0);
    setE(B[ID.RightLeg].q, (.08 + .38 * Math.max(0, -cs)) * amount, 0, 0);
    setE(B[ID.Spine].q, .03 * amount, .08 * a, 0); setE(B[ID.Hips].q, 0, -.06 * a, .02 * c);
    setE(B[ID.LeftArm].q, sw, 0, -relax.A1); setE(B[ID.RightArm].q, -sw, 0, relax.A1);
    setE(B[ID.LeftForeArm].q, 0, relax.Y2, relax.A2); setE(B[ID.RightForeArm].q, 0, -relax.Y2, -relax.A2);
    setE(B[ID.Head].q, .02, 0, .055);
    B[ID.Hips].l.copy(B[ID.Hips].o).y -= .008 * Math.abs(a);
  }
  // A rig posed by another skeleton: `source(bones)` sets the world place
  // (`w`, rig metres) and turn from the T pose (`wq`) of the bones marked
  // `driven`; the other bones follow their parents at rest and
  // the chains still swing. Unset: the rig's own walk (pose()).
  drive(source) {
    this.source = source;
    this.driven = this.bones.filter(b => b.driven).map(b => ({ b, w: new V(), q: new Q(), toW: new V(), toQ: new Q() }));
    this.place();
  }
  // Asks the source for its pose; towards(0..1) goes there from the last one.
  follow() {
    for (const d of this.driven) { d.w.copy(d.b.w); d.q.copy(d.b.wq); }
    this.source(this.bones);
    for (const d of this.driven) { d.toW.copy(d.b.w); d.toQ.copy(d.b.wq); }
  }
  towards(t) { for (const { b, w, q, toW, toQ } of this.driven) { b.w.lerpVectors(w, toW, t); b.wq.slerpQuaternions(q, toQ, t); } }
  fk() {
    for (const b of this.bones) {
      if (b.chain || b.driven || b.drape || b.fold) continue;
      if (b.p < 0) { b.wq.copy(b.q); b.w.copy(b.l); } else {
        const p = this.bones[b.p];
        b.wq.copy(p.wq).multiply(b.q);
        b.w.copy(b.l).applyQuaternion(p.wq).add(p.w);
      }
    }
  }
  // The pose the parts were made in: standing, the chains straight from their roots.
  bind() {
    this.pose(0, 0); this.fk();
    for (const drape of this.drapes) drape.bind();
    this.straighten();
    for (const c of this.chains) {
      c.outside = c.sheet && new Sheet(c, this.bones);
      c.wraps = c.wrap && new Wrap(c.wrap, c, this.bones);
      const start = c.wraps ? c.wrap.from ?? 0 : Infinity;
      c.rides = (c.wraps || c.ride) && c.b.map((b, n) => n > start ? c.wraps.ride(n) : c.ride?.[n] ? new Ride(c.ride[n], this.bones) : null);
    }
    for (const c of this.chains) c.strand = c.among && new Strand(c, this.bones[this.data.bones[c.b[0]].p], this.bones);
    for (const c of this.chains) if (c.among) c.strand.by = c.among.with.map(n => this.chains.find(o => o.n === n).strand);
    for (const c of this.chains) c.under = (c.over || []).map(n => this.chains.find(o => o.n === n).outside);
    this.folds = (this.data.folds || []).map(spec => new Fold(spec, this.bones));
    for (const fold of this.folds) fold.pose(0);
    for (const c of this.capsules) for (const at of c.at) at.p.sub(at.bone.w).applyQuaternion(new Q().copy(at.bone.wq).invert());
    if (this.boundTo) { this.transforms(); this.matrices.forEach((m, i) => this.boundTo[i].copy(m).invert()); }
    this.skin();
  }
  place() {
    this.pose(0, 0); if (this.source) this.follow();
    this.fk(); for (const drape of this.drapes) drape.pose();
    this.straighten();
    for (let i = 0; i < 180; i++) this.simulate(STEP, 0);
    this.skin();
  }
  straighten() {
    for (const c of this.chains) for (const i of c.b) {
      const b = this.bones[i], p = this.bones[b.p];
      b.wq.copy(this.bones[this.data.bones[c.b[0]].p].wq).multiply(c.bq);
      b.w.copy(b.l);
      if (i !== c.b[0] && c.hang) hangFrame(b.wq, c.hang, this.up); else p.drape?.root(b.w);
      b.w.applyQuaternion(b.wq).add(p.w);
      if (c.hang) hangFrame(b.wq.copy(this.bones[this.data.bones[c.b[0]].p].wq).multiply(c.bq), c.hang, this.up);
      b.prev.copy(b.w);
      b.len = b.l.length();
    }
  }
  caps() {
    for (const c of this.capsules) for (const [k, at] of c.at.entries()) (k ? c.b : c.a).copy(at.p).applyQuaternion(at.bone.wq).add(at.bone.w);
  }
  // One verlet step of every spring chain; `speed` (rig m/s) drags what lies on the floor back.
  simulate(dt, speed, wind, time) {
    const { bones: B, s, floor, laid, up } = this;
    // A body laid down by its group (up off the rig's own up, by LAID_DOWN): cloth made in the shape it hangs
    // from a standing body (a chain without `hang`: a robe's flaps) keeps less to that shape (its spring
    // LAID_LOOSE weaker, its root frame let go), so it falls to the ground instead of standing up off her;
    // a chain that hangs (`hang`: hair) is held close as in a roll (gather; a `settle` chain lets go over its seconds
    // as she gets up), so it lies on her back, not fanned out.
    const laidDown = THREE.MathUtils.smoothstep(1 - up.y, ...LAID_DOWN);
    this.fk(); for (const drape of this.drapes) drape.pose(this.gather);
    this.caps();
    const load = wind?.load(time), phase = load && wind.phase(time);
    for (const c of this.chains) {
      // How close this chain is held (a `settle` chain lets go more slowly than the body rises), how loose, how whole the body is to it.
      const gather = c.settle ? eased(c.held) : Math.max(this.gather, c.hang ? laidDown : 0), loose = 1 - gather, solid = Math.max(0, 1 - LATE * gather);
      const pull = HELD * (c.settle ? gather * gather * gather : gather), dr = c.settle ? c.k.dr + (1 - c.k.dr) * SETTLE_DRAG * gather : c.k.dr;
      const k = c.k, top = B[this.data.bones[c.b[0]].p], hang = c.hang * loose, lets = c.hang ? 0 : laidDown, own = c.own * (1 - lets), stiff = 1 - LAID_LOOSE * lets;
      for (let n = 0; n < c.b.length; n++) {
        const b = B[c.b[n]], p = B[b.p], ride = gather > 0 && c.rides?.[n];
        s.tw.copy(top.wq).multiply(c.bq);
        if (!n) { chainRoot(b.w, b, top, s.tw); b.prev.copy(b.w); }
        if (hang) hangFrame(s.tw, hang, up);
        if (!n) { b.wq.copy(s.tw); if (gather > 0) c.wraps?.wind(); continue; }
        s.rest.copy(b.l).applyQuaternion(p.wq).add(p.w);
        if (own) s.rest.lerp(s.own.copy(b.l).applyQuaternion(s.tw).add(p.w), own);
        if (n >= c.straight) s.rest.copy(p.w).sub(B[p.p].w).setLength(b.len).add(p.w);
        s.cur.copy(b.w);
        s.nx.copy(s.cur).addScaledVector(s.d.copy(s.cur).sub(b.prev), 1 - dr);
        s.nx.addScaledVector(up, -k.g * dt * dt * 9 * (ride ? loose : 1));
        s.nx.lerp(s.rest, k.st * stiff * (1 - n * k.fall) * (ride ? loose : 1));
        if (load) windStep(s.nx, c, n, p.w, b.len, B[c.b[0]].o.x, top.drape, load * loose, phase);
        if (c.strand) { c.strand.draw(n, s.nx, s.cur); c.strand.close(n, s.nx); }
        if (ride) s.nx.lerp(ride.place(s.own, floor + k.rad, up), pull);
        if (c.trail) trailStep(s.nx, c, n, s.cur.dot(up) - floor - k.rad, this.travel, up, speed, dt, loose);
        this.hold(s.nx, p, b.len);
        let lies = false;
        for (let it = 0; it < 2; it++) {
          if (solid || !ride) for (const cp of c.solids) this.push(s.nx, cp, k.rad, ride ? solid : 1);
          if (solid) { c.keeps?.keep(s.nx); if (laid) for (const sheet of c.under) lies = sheet.keep(s.nx, k.rad, laid) || lies; }
          const under = floor + k.rad - s.nx.dot(up);
          if (under > 0) s.nx.addScaledVector(up, under);
          this.hold(s.nx, p, b.len);
        }
        if (solid) c.keeps?.keep(s.nx);
        const down = s.nx.dot(up) < floor + k.rad + .006;
        b.prev.copy(s.cur);
        if (down || lies) b.prev.lerp(s.nx, .4);
        b.w.copy(s.nx);
        s.d.copy(b.l).applyQuaternion(p.wq).normalize();
        s.q.copy(s.nx).sub(p.w).normalize();
        p.wq.premultiply(s.tq.setFromUnitVectors(s.d, s.q));
        // A train has width. When the last links lie flat, remove the
        // accumulated twist around their tangent. Grounding the centre
        // alone can leave the free edge of a wide panel standing upright.
        if (c.wrap && n >= c.b.length-3 && !ride) {
          const h = Math.max(p.w.dot(up), b.w.dot(up)) - floor;
          if (h < .074 && Math.abs(s.q.dot(up)) < .64) {
            const normal = s.d.set(0,1,0).applyQuaternion(p.wq).projectOnPlane(s.q).normalize();
            const flat = s.own.copy(up).projectOnPlane(s.q).normalize();
            const angle = Math.atan2(s.rest.crossVectors(normal,flat).dot(s.q), normal.dot(flat));
            p.wq.premultiply(s.tq.setFromAxisAngle(s.q, angle*(1-THREE.MathUtils.smoothstep(h,.012,.074))));
          }
        }
        b.wq.copy(p.wq);
        c.strand?.note(n);
      }
    }
    for (const fold of this.folds) fold.pose(this.gather);
  }
  hold(nx, p, len) { nx.sub(p.w).setLength(len).add(p.w); }
  // The floor moved under the chains (`floor`, `up` set anew): what is under it now lies on it.
  ground() {
    const { floor, up } = this;
    for (const c of this.chains) for (let n = 1; n < c.b.length; n++) {
      const b = this.bones[c.b[n]], under = floor + c.k.rad - b.w.dot(up);
      if (under > 0) { b.w.addScaledVector(up, under); b.prev.addScaledVector(up, under); }
    }
  }
  push(nx, cp, rad, solid) {
    const { s } = this;
    s.ab.copy(cp.b).sub(cp.a);
    const u = Math.max(0, Math.min(1, s.q.copy(nx).sub(cp.a).dot(s.ab) / s.ab.lengthSq())), rr = (cp.ra + (cp.rb - cp.ra) * u) * solid + rad;
    s.la.copy(cp.a).addScaledVector(s.ab, u);
    if (nx.distanceTo(s.la) >= rr) return;
    if (cp.dir) nx.z = s.la.z + cp.dir * Math.sqrt(Math.max(0, rr * rr - (nx.x - s.la.x) ** 2 - (nx.y - s.la.y) ** 2));
    else nx.sub(s.la).setLength(rr).add(s.la);
  }
  // ---- skin ---------------------------------------------------------------
  transforms() {
    const { bones: B, matrices: M } = this;
    for (let i = 0; i < B.length; i++) {
      const b = B[i], m = M[i], e = m.elements;
      m.makeRotationFromQuaternion(b.wq);
      e[12] = b.w.x - (e[0] * b.o.x + e[4] * b.o.y + e[8] * b.o.z);
      e[13] = b.w.y - (e[1] * b.o.x + e[5] * b.o.y + e[9] * b.o.z);
      e[14] = b.w.z - (e[2] * b.o.x + e[6] * b.o.y + e[10] * b.o.z);
    }
  }
  skin() {
    this.transforms();
    if (this.boundTo) this.bound.forEach((m, i) => m.multiplyMatrices(this.matrices[i], this.boundTo[i]));
    const { palette, matrices } = this;
    this.shade?.pose(matrices);
    palette.write(matrices);
    if (this.bound) palette.write(this.bound, matrices.length);
    for (const { m, rigid, low, up: way, meshes } of this.parts) {
      if (rigid < 0) { const [gap, up] = m.gap ?? NO_GAP; low.set(this.floor + this.floorGap + gap, up); way.copy(this.up); continue; }
      const matrix = m.bound ? this.bound[rigid] : matrices[rigid];
      for (const o of meshes) { o.matrix.copy(matrix); o.matrixWorldNeedsUpdate = true; }
    }
  }
  // ---- per frame ------------------------------------------------------------
  // Fixed 1/60 s steps. Optional wind samples load (0..1) and phase (rad) at each tick in seconds.
  update(dt, speed, camera, resample = false, wind = null, time = 0) {
    this.rest = Math.min(this.rest + dt, MOST * STEP);
    const steps = Math.floor(this.rest / STEP + 1e-6);
    const target = speed > .05 ? 1 : 0;
    if (steps && this.source) this.follow();
    for (let n = 1; n <= steps; n++) {
      this.rest -= STEP;
      if (this.source) this.towards(n / steps); // a slow frame's movement spread over its steps, or the body jumps through its cloth
      this.gather += Math.max(-STEP / LOOSEN, Math.min(STEP / TIGHTEN, this.leaning() - this.gather));
      const laidDown = THREE.MathUtils.smoothstep(1 - this.up.y, ...LAID_DOWN); // a chain that hangs is held close laid down too (simulate)
      for (const c of this.chains) {
        const want = Math.max(this.gather, c.hang ? laidDown : 0);
        c.held = c.settle && want < c.held ? Math.max(want, c.held - STEP / c.settle) : want;
      }
      this.laid = this.gather > 0 ? 0 : Math.min(1, this.laid + STEP / LAY);
      this.walk += (target - this.walk) * Math.min(1, 8 * STEP);
      this.phase += STEP * 6.4 * Math.max(1, (speed / .55) ** .7);
      if (!this.source) this.pose(this.phase, this.walk);
      this.simulate(STEP, speed, wind, time - this.rest);
    }
    // Between ticks carry both Verlet samples with the posed anchor.
    // Even a large jump must neither stretch the skin nor add velocity.
    const drivenFrame = !steps && (dt > 0 || resample) && this.source;
    if (drivenFrame) {
      this.source(this.bones);
      this.fk(); for (const drape of this.drapes) drape.pose(this.gather);
      for (const c of this.chains) {
        const { bones, s } = this, root = bones[c.b[0]], top = bones[root.p];
        const move = chainRoot(s.d, root, top, s.tw.copy(top.wq).multiply(c.bq)).sub(root.w);
        for (const i of c.b) { bones[i].w.add(move); bones[i].prev.add(move); }
      }
      for (const fold of this.folds) fold.pose(this.gather);
    }
    if (steps || drivenFrame) this.skin();
    if (camera) this.faceGhosts(camera);
    this.glow?.update();
  }
  // 0..1: how far the body is off its feet's upright (a roll, a fall); its chains are held close then.
  leaning() {
    const q = this.bones[this.id.Hips].wq;
    return 1 - THREE.MathUtils.smoothstep(1 - 2 * (q.x * q.x + q.z * q.z), ...UPRIGHT);
  }
  // Each drawn frame (rig-dress.js before its draw, update() with a camera): the light turned as the actor stands
  // now (its group's turn: a bone's turn, the head's, takes no light with it), the eyes through the hair.
  faceGhosts(camera) {
    const { s, group } = this;
    group.updateWorldMatrix(true, false);
    this.light.copy(this.ownLight).transformDirection(group.matrixWorld);
    s.up.setFromMatrixPosition(camera.matrixWorld).applyMatrix4(this.inverse.copy(group.matrixWorld).invert());
    const h = Math.hypot(s.up.x, s.up.z) || 1, front = s.up.z / h > .86 && Math.atan2(s.up.y, h) < .5;
    for (const o of this.ghosts) o.visible = front;
    this.nearer.value = THREE.MathUtils.smoothstep(-s.up.z / h, 0, .5);
  }
  dispose() {
    this.glow?.dispose();
    for (const part of this.parts) { part.g.dispose(); for (const o of part.meshes) { if (o.userData.shadowProxy) { o.geometry.dispose(); if (o.userData.placed) o.customDepthMaterial.dispose(); continue; } o.material.dispose(); o.customDepthMaterial?.dispose(); if (o.geometry !== part.g) o.geometry.dispose(); for (const c of o.children) if (c.userData.outline) c.material.dispose(); } }
    this.palette.dispose();
    this.group.removeFromParent();
  }
}

// Load a rig file and its textures into a RigActor (before the raid; nothing is loaded in it).
export async function loadRigActor({ rig, bin, textures, light, relax, glow, lineLook }, renderer) {
  const { data, maps } = await loadRigFile({ rig, bin, textures }, renderer);
  if (relax) data.relax = { ...data.relax, ...relax }; // the spec's own arm rest (content/actors/rig-players.js)
  const actor = new RigActor(data, maps, { light, lineLook });
  if (glow) actor.glow = new RigGlow(actor, glow);
  return actor;
}
// Actors own their mutable data (structuredClone) and share textures.
// rig: its URL, or the file itself (bundled: then `bin`, its packed points'
// URL); textures: a folder (name + "_t.png") or name -> URL / shared texture.
export async function loadRigFile({ rig, bin, textures, atlas }, renderer) {
  const remote = typeof rig === "string";
  const data = remote ? await (await fetch(rig)).json() : structuredClone(rig);
  // The manifest names the textures and packed hair weights before the point buffer arrives.
  const points = unpackRig(data, remote ? rig : null, remote ? null : bin);
  const maps = {};
  const hair = new Set(data.meshes.filter(m => m.hp || m.packed?.hp).map(m => m.tex));
  const images = [...new Set(data.meshes.map(m => m.tex).filter(Boolean))].map(async name => {
    const url = typeof textures === "string" ? textures + name + "_t.png" : textures[name];
    const t = maps[name] = url?.isTexture ? url : await loadRawMap(url, { forCanvas: atlas?.includes(name) });
    t.anisotropy = 16;
    if (hair.has(name)) { t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; t.wrapS = THREE.RepeatWrapping; }
    renderer?.initTexture(t);
  });
  await Promise.all([points, ...images]);
  return { data, maps };
}
