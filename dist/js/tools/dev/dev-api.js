import * as THREE from "three";
import { gltfLoader } from "../../engine/render/gltf-loader.js";
import { simClock } from "../../engine/core/sim-clock.js";
import { createItem } from "../../rules/inventory/items.js";
import { ITEMS } from "../../content/inventory/items.js";
import { spacingReport } from "../../engine/ui/ui.js";
import { DialogScene } from "../../ui/story/dialog-scene.js";
import { celShade } from "../../view/actors/sd-toon.js";
import { creationSeal } from "../../engine/render/creation-seal.js";
import { shaderTime, shaderSeconds, skipShaderTime } from "../../engine/render/shader-basics.js";
import { enemyFacingRecorder } from "./enemy-facing.js";

// window.reedline: a stable control surface for tests and AI agents
// (enabled by ?dev or ?ai-log). Positions are world metres {x, y, z}; y is
// filled from the floor when omitted. Everything returns plain JSON-able data.
//
//   await reedline.ready()                 raid loaded, physics ready
//   reedline.state()                       player, enemies, items, clock
//   reedline.clock.manual(true); await reedline.step(60)   exact frames
//   reedline.clock.drawEach(true)          step() draws a full frame per step
//                                          (the pre-9c44247 path, for comparison)
//   ?manual-clock                          start on the manual clock, before the
//                                          raid's first real-time step
//   reedline.__observe = (entry) => {}     every logged event, as it happens
//   reedline.player.teleport(x, z) / face(x, z) / setHealth(n) / treat(kind)
//   reedline.give("grenade", 3)
//   reedline.enemy.teleport(id, x, z) / kill(id) / park(id) / get(id)
//   reedline.aimAt(x, y, z); reedline.equip("sidearm"); reedline.fire()
//   reedline.press("KeyQ") (one press) / hold("KeyG") / release("KeyG") / ads(true|false)
//   reedline.throwGrenadeAt(x, z) / explodeAt(x, z)
//   reedline.enemy.parkAll(exceptIds)      clear the area for a test
//   reedline.colliders({ kind: "wall", near: {x, z}, radius })
//   await reedline.previewModel(url, { height, yaw })   look-dev: GLB as the player body
//   reedline.door.list() / toggle(id)
//   reedline.blocked(from, to)             what a bullet would hit
//   reedline.quests()                      side-quest status and task progress
//   reedline.runs()                        finished raids, oldest first ({type, mapId})
//   reedline.uiSpacing()                   UI kit spacing drifts on screen ([] = clean)
//   reedline.creations()                   render resources made in live frames (creation-seal.js)
//   reedline.find(tag) / named(name)       tagged game objects (WorldQuery.tags):
//                                          wall, furniture, crate, tree, door, locked,
//                                          building, exit, station, enemy, <role> ...
// Agent play (one call = one decision):
//   reedline.observe(radius)               player, nearby enemies (distance, bearing,
//                                          line of fire, state), exits, loot
//   reedline.events(clear)                 hits/deaths/enemy state changes since last read
//   reedline.enemy.freeze(id, on) / freezeAll(except)   AI fully stopped (park also freezes)
//   reedline.enemy.facing.start() / report() / stop()   body facing against walking (enemy-facing.js)
//   await reedline.shootAt(id, {maxShots, ads})    fire until a hit; per-shot results
//   await reedline.moveTo(x, z, {maxFrames})       walk the navigation path
export function installDevApi({ getTraversal, getSession, beginRaid, simulate }) {
  // ?manual-clock: nothing advances by real time before the first step(). The
  // state is not fully pinned either — while preparing and every later frame
  // run simulate(0), and dt = 0 work (AI path progress) still happens — which
  // is why dev/step-equivalence.mjs also compares an initial snapshot.
  let drawEachStep = false;
  let dialogScene = null;
  if (new URLSearchParams(location.search).has("manual-clock")) {
    simClock.manual = true;
    simClock.pending = 0;
  }
  const raid = (workerReady = false) => {
    const t = getTraversal();
    if (!t?.combat) throw new Error("no raid running: reedline.start(mapId) first");
    if (t.worker && !workerReady) throw new Error('not available in worker mode; use ?mainthread for local rule inspection');
    return t;
  };
  const rootPosition = root => root.position;
  const round = (n) => Math.round(n * 1000) / 1000;
  const v = (p) => ({ x: round(p.x), y: round(p.y), z: round(p.z) });
  const ground = (x, z, y) => ({ x, z, y: y ?? raid(true).query.floorAt(x, z).y });
  const enemyById = (id) => {
    const e = raid(true).ai.enemies.find((x) => x.id === id);
    if (!e) throw new Error("no enemy " + id);
    return e;
  };
  const frame = () => new Promise((r) => requestAnimationFrame(r));
  const tagged = (q, o) => {
    const at = o.root?.position || o.position || o.entryRecord || o.record || o;
    return { name: q.tags.name(o), tags: q.tags.tags(o), x: round(at.x), z: round(at.z) };
  };
  // Event log for agents: impacts are hooked once per raid; deaths and enemy
  // state changes are diffed after each step().
  const log = [];
  let hooked = null, lastStates = new Map(), observeSeq = 0;
  // The log keeps 400 entries; the observer (dev/step-equivalence.mjs) gets a
  // copy of each new entry with a monotonic seq and does not touch the log.
  const note = (e) => {
    const entry = { t: round(raid().combat.elapsed), ...e };
    log.push(entry);
    if (log.length > 400) log.shift();
    api.__observe?.({ ...entry, seq: ++observeSeq });
  };
  const hook = () => {
    const t = getTraversal();
    if (!t?.combat || t.worker || hooked === t) return;
    hooked = t;
    lastStates = new Map(t.ai.enemies.map((e) => [e.id, e.alive ? e.state : "dead"]));
    const sr = t.combat.shotResolution, apply = sr.applyImpact.bind(sr);
    sr.applyImpact = (shot, hit) => {
      const out = apply(shot, hit);
      note({ kind: "hit", shooter: shot.sourceId, target: hit.target === t.combat.player ? "player" : hit.target.id,
        distance: round(hit.travelledDistance), raw: round(hit.raw), damage: round(hit.damage), weakPoint: Boolean(hit.weakPoint) });
      return out;
    };
  };
  const diffStates = () => {
    const t = getTraversal();
    if (!t?.combat) return;
    hook();
    for (const e of t.ai.enemies) {
      const now = e.alive ? e.state : "dead", before = lastStates.get(e.id);
      if (before !== now) {
        if (before !== undefined) note({ kind: now === "dead" ? "death" : "state", enemy: e.id, from: before, to: now });
        lastStates.set(e.id, now);
      }
    }
    if (t.combat.vitals.dead && !log.some((x) => x.kind === "player-dead")) note({ kind: "player-dead" });
  };

  const api = {
    get worker() { return getTraversal()?.worker; },
    // Recording-only tap for tools (dev/step-equivalence.mjs): every entry the
    // event log receives, with a seq. Null by default; never read by the game.
    __observe: null,
    async start(mapId) {
      beginRaid(mapId);
      return api.ready();
    },
    async ready(timeoutMs = 60000) {
      const until = performance.now() + timeoutMs;
      while (performance.now() < until) {
        const t = getTraversal();
        if (t?.combat?.grenades?.ready && !t.preparing) return true;
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error("raid not ready");
    },
    clock: {
      manual(on = true) {
        simClock.manual = on;
        simClock.pending = 0;
        if (!on) drawEachStep = false;
        return on;
      },
      get isManual() { return simClock.manual; },
      // drawEach(true): run step() through the ordinary frame loop once per
      // step, drawing every frame (the path before 9c44247). Off: simulate the
      // whole run back to back, then draw once.
      drawEach(on = true) { drawEachStep = Boolean(on); return drawEachStep; },
    },
    // Manual clock: advance exactly `frames` fixed steps back to back with no
    // drawing between them (simulate, main.js), then draw once. With drawEach
    // the same frames run one per animation frame, so the full frame() path
    // (render, performance route, overlays, async work) runs between steps.
    // Real-time clock: wait frames.
    async step(frames = 1, dt = 1 / 60) {
      if (!simClock.manual) { for (let i = 0; i < frames; i++) await frame(); return; }
      hook();
      if (drawEachStep) {
        simClock.step = dt;
        simClock.pending += frames;
        while (simClock.pending > 0) await frame();
      } else {
        // A loaded raid's steps are live play: nothing new is made (creation-seal.js).
        const live = getTraversal(), sealed = live && !live.preparing;
        if (sealed) creationSeal.open("raid step");
        try { for (let i = 0; i < frames; i++) simulate(dt); } finally { if (sealed) creationSeal.close(); }
      }
      await frame();
      diffStates();
    },
    state() {
      const t = raid(true), c = t.combat;
      return {
        map: t.map.id,
        exits: (t.map.exits || []).map((e) => ({ x: e.x, z: e.z })),
        time: round(c.elapsed),
        player: {
          ...v(t.player.motion.transform.position), facing: round(t.player.motion.transform.rotation.y),
          health: round(c.vitals.health), bleeding: c.vitals.bleeding, dead: Boolean(c.vitals.dead),
          weapon: c.active?.instance.kind || null, rounds: c.active?.instance.rounds ?? null,
        },
        enemies: t.ai.enemies.map((e) => ({ id: e.id, role: e.route.role, ...v(e.motion.transform.position),
          alive: e.alive, health: round(e.health), state: e.state, corpse: Boolean(e.corpseSearch), seesPlayer: Boolean(e.canSee), yaw: round(e.yaw),
          rounds: e.weaponRuntime?.instance.rounds ?? null,
          vest: Boolean(e.gear?.vest), helmet: Boolean(e.gear?.helmet) })),
        items: Object.fromEntries(Object.keys(ITEMS).map((k) => [k, getSession().count(k)]).filter(([, n]) => n)),
        grenades: { live: c.grenades.live?.length ?? 0, aiming: c.grenades.aiming },
      };
    },
    player: {
      teleport(x, z) {
        const t = raid(true), spot = t.query.findStandable(x, z, 0.42);
        if (t.worker) t.worker.inspect("player.teleport", [x, z]);
        else t.player.place(spot.x, spot.y, spot.z);
        return v(spot);
      },
      face(x, z) {
        const p = raid().player.root.position;
        raid().player.yaw = Math.atan2(x - p.x, z - p.z);
        raid().player.view.mirrorYaw(raid().player.yaw);
        raid().player.root.rotation.y = raid().player.yaw; // At once, also where the shown turn takes time.
      },
      setHealth(n) {
        const t = raid(true);
        if (t.worker) t.worker.inspect("player.setHealth", [n]);
        else t.combat.vitals.health = n;
        return n;
      },
      treat(kind) { raid().player.useItem(kind); },
      hurt(amount) {
        const t = raid(true);
        if (t.worker) return t.worker.inspect("player.hurt", [amount]);
        return t.combat.vitals.hurt(amount, false, null);
      },
    },
    fx: {
      // The shaders' clock (engine/render/shader-basics.js): moved on by `skip` seconds (e.g. hours).
      shaderTime(skip = 0) { skipShaderTime(skip); return { seconds: shaderSeconds(), wrapped: shaderTime.value }; },
      dissolve(target = "nearestEnemy", options) {
        const t = raid(), p = t.player.root.position;
        const root = target === "player" ? t.player.root : target === "nearestEnemy"
          ? t.ai.enemies.filter(e => e.alive).reduce((nearest, e) =>
            !nearest || e.root.position.distanceToSquared(p) < nearest.root.position.distanceToSquared(p)
              ? e : nearest, null)?.root : null;
        if (root) t.fluidDissolve.start(root, options);
      },
      dialog(options = {}) {
        dialogScene?.dispose();
        dialogScene = options === null ? null : new DialogScene(options);
        return Boolean(dialogScene);
      },
      dialogChoice() { return dialogScene?.choice ?? null; },
      // A speech bubble over the player's head (or the nearest enemy's): text, seconds.
      bubble({ text = "여기 봐!", seconds = 0, on = "player" } = {}) {
        const t = raid(), p = t.player.root.position;
        const root = on === "player" ? t.player.root : t.ai.enemies.filter(e => e.alive)
          .reduce((n, e) => !n || e.root.position.distanceToSquared(p) < n.root.position.distanceToSquared(p) ? e : n, null)?.root;
        return Boolean(root && t.bubbles.say(root, text, seconds, rootPosition));
      },
    },
    give(kind, n = 1) {
      if (!ITEMS[kind]) throw new Error("no item " + kind);
      const item = createItem(kind, n);
      if (!getSession().bag.place(item)) throw new Error("bag full");
      getSession().changed();
      return getSession().count(kind);
    },
    enemy: {
      // Facing against walking, per frame (enemy-facing.js).
      facing: enemyFacingRecorder(() => raid()),
      get(id) { return api.state().enemies.find((e) => e.id === id) || null; },
      teleport(id, x, z) {
        const t = raid(true), e = enemyById(id), spot = t.query.findStandable(x, z, 0.43);
        if (t.worker) t.worker.inspect("enemy.teleport", [id, x, z]);
        else { e.place(spot.x, spot.y, spot.z); e.navigator.stop(); }
        return v(spot);
      },
      face(id, x, z) {
        const e = enemyById(id), p = e.position;
        e.yaw = Math.atan2(x - p.x, z - p.z);
        e.view.mirrorYaw(e.yaw);
      },
      // Out of the way for a test: far corner, frozen (a parked enemy used
      // to keep its AI and shoot from the corner), not killed.
      park(id) {
        const t = raid(), m = t.map;
        api.enemy.freeze(id, true);
        return api.enemy.teleport(id, -(m.width ?? 200) / 2 + 3, -(m.depth ?? 200) / 2 + 3 + (t.ai.enemies.indexOf(enemyById(id)) % 40));
      },
      // Stop an enemy's AI, movement and firing entirely (or resume it).
      freeze(id, on = true) {
        raid().ai.freeze(enemyById(id), on);
        return on;
      },
      freezeAll(except = [], on = true) {
        for (const e of raid().ai.enemies) if (e.alive && !except.includes(e.id)) api.enemy.freeze(e.id, on);
      },
      parkAll(except = []) {
        for (const e of raid().ai.enemies) if (e.alive && !except.includes(e.id)) api.enemy.park(e.id);
      },
      kill(id) {
        const e = enemyById(id), c = raid().combat;
        e.takeDamage(e.health + 1000, false, null);
        c.shotResolution.finishEnemyDeath(e);
        return e.alive;
      },
    },
    aimAt(x, y, z) {
      const t = raid(), point = ground(x, z, y);
      const s = t.combat.view.render.worldUI.point(point);
      Object.assign(t.input.pointer, { x: s.x, y: s.y, inside: true });
      t.input.active = true;
      return v(t.combat.aim.sampleTarget(false));
    },
    // Move the locked mouse by dx, dy pixels (third person turns by it). The
    // pointer stays locked after, as a real pointer lock does.
    look(dx = 0, dy = 0) {
      const i = raid().input; i.active = true; i.locked = true;
      i.pointer.inside = true; i.pointer.x += dx; i.pointer.y += dy;
    },
    // Point the third-person rig (degrees: yaw, pitch above the horizon looking down).
    turnCamera(yaw, pitch) { const k = raid().aimFollowCamera; k.yaw = yaw * Math.PI / 180; k.pitch = pitch * Math.PI / 180; },
    // The camera now (position, target, angles, the third-person rig's reach).
    camera() {
      const t = raid(), r = t.render, c = r.camera, k = t.aimFollowCamera;
      return { position: v(c.position), target: v(r.target), yaw: r.yaw, elevation: r.elevation, size: r.size,
        fov: c.fov, near: c.near, far: c.far, reach: k.reach ?? null, pitch: k.pitch ?? null, player: v(t.player.root.position), playerYaw: round(t.player.yaw), shownYaw: round(t.player.root.rotation.y) };
    },
    equip(slot) { raid().combat.equipSlot(slot); return raid().combat.active?.instance.kind || null; },
    fire() { return Boolean(raid().combat.active?.runtime.fire()); },
    press(code) { const i = raid().input; i.active = true; i.pressed.add(code); },
    // Hold or release the right mouse button (aim down sights).
    ads(on = true) { const i = raid().input; i.active = true; if (on) i.buttons.add(2); else i.buttons.delete(2); },
    hold(code) { const i = raid().input; i.active = true; if (!i.keys.has(code)) i.pressed.add(code); i.keys.add(code); },
    release(code) { raid().input.keys.delete(code); },
    throwGrenadeAt(x, z) {
      api.aimAt(x, undefined, z);
      const g = raid().combat.grenades;
      g.hold();
      const thrown = g.throw();
      g.cancel();
      return thrown;
    },
    // Look-dev: show a GLB in place of the player's body (same height),
    // facing like the player. Presentation only; reload to undo.
    async previewModel(url, { height = null, yaw = 0 } = {}) {
      const t = raid(), root = t.player.root;
      const before = new THREE.Box3().setFromObject(root);
      const gltf = await gltfLoader().loadAsync(url);
      const model = gltf.scene;
      const box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3());
      const target = height ?? before.max.y - before.min.y;
      model.scale.setScalar(target / size.y);
      model.position.y = -box.min.y * model.scale.y;
      model.rotation.y = yaw;
      for (const child of root.children) child.visible = false;
      // Drawn like the world: its lit materials on the cel ramp.
      celShade(model);
      model.traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
      root.add(model);
      return { height: round(target), sourceSize: v(size) };
    },
    // Could a character stand here (floor, slope, no collider overlap)?
    canStand(x, z, radius = 0.43) { return raid().query.canStand(x, z, radius); },
    // Blast at a point now (no throw, no fuse).
    explodeAt(x, z) {
      const t = raid(true);
      const p = ground(x, z);
      t.combat.grenades.explode(new THREE.Vector3(p.x, p.y + 0.2, p.z));
    },
    // Static colliders: {kind, x, z, w, d, angle, minY, maxY}, nearest first.
    colliders({ kind = null, near = null, radius = Infinity } = {}) {
      const list = raid().query.records
        .filter((r) => !kind || r.kind === kind)
        .map((r) => ({ kind: r.kind || null, x: round(r.x), z: round(r.z), w: round(r.w), d: round(r.d),
          angle: round(r.angle), minY: round(r.minY), maxY: round(r.maxY),
          distance: near ? round(Math.hypot(r.x - near.x, r.z - near.z)) : 0 }))
        .filter((r) => r.distance <= radius);
      return list.sort((a, b) => a.distance - b.distance);
    },
    door: {
      list() {
        // Position/size of the closed leaf (spec), not the swinging record.
        return raid().query.doors.map((d) => ({ id: d.id, open: Boolean(d.open), locked: Boolean(d.locked), link: d.spec.link || null, extract: Boolean(d.spec.extract),
          ...v({ x: d.entryRecord?.x ?? d.record.x, y: d.record.minY, z: d.entryRecord?.z ?? d.record.z }),
          w: round(d.entryRecord?.w ?? d.record.w), d: round(d.entryRecord?.d ?? d.record.d),
          angle: round(d.entryRecord?.angle ?? d.record.angle) }));
      },
      toggle(id) {
        const q = raid().query, d = q.doors.find((x) => x.id === id);
        if (!d) throw new Error("no door " + id);
        q.interactDoor(d);
        return Boolean(d.open);
      },
    },
    find(tag) {
      const q = raid().query;
      return [...q.tags.findByTag(tag)].map((o) => tagged(q, o));
    },
    named(name) {
      const q = raid().query, o = q.tags.findByName(name);
      return o ? tagged(q, o) : null;
    },
    creations() { return creationSeal.report(); },
    uiSpacing() {
      return spacingReport();
    },
    runs() {
      return getSession().history.map((h) => ({ type: h.type, mapId: h.mapId }));
    },
    blocked(from, to) {
      const sight = raid().ai.sight;
      const a = ground(from.x, from.z, from.y), b = ground(to.x, to.z, to.y);
      const hit = sight.traceSolid(a, b);
      return hit && hit.t < 1 ? { t: round(hit.t), kind: hit.record.kind || null } : null;
    },
    events(clear = true) {
      diffStates();
      const out = log.slice();
      if (clear) log.length = 0;
      return out;
    },
    // One-call situation report for an agent deciding its next action.
    observe(radius = 40) {
      const t = raid(), c = t.combat, p = t.player.root.position, rt = c.active?.runtime;
      const eye = { x: p.x, y: p.y + 1.1, z: p.z };
      const near = (x, z) => Math.hypot(x - p.x, z - p.z);
      const bearing = (x, z) => Math.round((Math.atan2(x - p.x, z - p.z) * 180) / Math.PI);
      return {
        time: round(c.elapsed),
        player: { ...v(p), health: round(c.vitals.health), bleeding: c.vitals.bleeding, dead: Boolean(c.vitals.dead),
          stamina: Math.round(t.player.stamina), crouched: Boolean(t.player.crouched),
          weapon: c.active?.instance.kind || null, rounds: rt?.instance.rounds ?? null,
          capacity: rt?.rules.capacity ?? null, reserve: rt?.instance.reserve ?? null,
          reloading: Boolean(rt?.reloading), range: rt?.rules.range ?? null },
        enemies: t.ai.enemies.filter((e) => e.alive && near(e.root.position.x, e.root.position.z) <= radius)
          .map((e) => {
            const q = e.root.position;
            return { id: e.id, role: e.route.role, name: e.profile.name, distance: round(near(q.x, q.z)),
              bearing: bearing(q.x, q.z), lineOfFire: !api.blocked(eye, { x: q.x, y: q.y + 1.1, z: q.z }),
              state: e.state, health: round(e.health), maxHealth: e.profile.health,
              seesPlayer: Boolean(e.canSee), frozen: Boolean(e.frozen) };
          }).sort((a, b) => a.distance - b.distance),
        exits: (t.map.exits || []).map((e) => ({ name: e.name, distance: round(near(e.x, e.z)), bearing: bearing(e.x, e.z) }))
          .sort((a, b) => a.distance - b.distance),
        loot: Object.values(getSession().raid?.containers || {}).filter((k) => k.grid?.entries.length && Number.isFinite(k.x))
          .map((k) => ({ id: k.id, name: k.name, items: k.grid.entries.length, distance: round(near(k.x, k.z)) }))
          .sort((a, b) => a.distance - b.distance).slice(0, 5),
      };
    },
    // Fire at an enemy until a shot lands (or it dies / maxShots). Reloads
    // when empty. Each entry: fired, distance, and the hit if any.
    async shootAt(id, { maxShots = 8, ads = true, aimHeight = 0.9 } = {}) {
      const t = raid(), c = t.combat, results = [];
      if (!c.active) api.equip(c.session?.equipment.primary ? "primary" : "sidearm");
      api.ads(ads);
      await api.step(ads ? 30 : 2);
      for (let i = 0; i < maxShots; i++) {
        const e = enemyById(id);
        if (!e.alive || c.vitals.dead) break;
        const rt = c.active?.runtime;
        if (rt && !rt.instance.rounds && !rt.reloading) { api.press("KeyR"); await api.step(Math.ceil(rt.rules.reload * 60) + 5); }
        const q = e.root.position, d = Math.hypot(q.x - t.player.root.position.x, q.z - t.player.root.position.z);
        api.aimAt(q.x, q.y + aimHeight, q.z);
        await api.step(2);
        const mark = log.length;
        const fired = api.fire();
        await api.step(Math.ceil((d / (rt?.rules.projectileSpeed || 60)) * 60) + 4);
        const hit = log.slice(mark).find((x) => x.kind === "hit" && x.shooter === "player" && x.target === id) || null;
        results.push({ fired, distance: round(d), hit, enemyHealth: round(e.health) });
        if (hit) break;
        await api.step(20);
      }
      api.ads(false);
      return results;
    },
    // Walk to a point along the navigation path (like a ground click).
    async moveTo(x, z, { maxFrames = 900 } = {}) {
      const t = raid(), goal = t.player.navigation.destination(x, z);
      if (!goal) return { ok: false, reason: "not walkable" };
      t.player.moveTo(goal);
      let frames = 0;
      while (frames < maxFrames) {
        await api.step(10);
        frames += 10;
        const p = t.player.root.position;
        if (Math.hypot(p.x - goal.x, p.z - goal.z) < 0.8) return { ok: true, frames, at: v(p) };
        if (!t.player.destination && !t.player.pathRequest && !t.player.path.length)
          return { ok: false, reason: t.player.lastPathCancellation?.reason || t.player.navigationMessage || "stopped", frames, at: v(p) };
        if (t.combat.vitals.dead) return { ok: false, reason: "dead", frames, at: v(p) };
      }
      return { ok: false, reason: "timeout", frames, at: v(t.player.root.position) };
    },
  };
  window.reedline = api;
  return api;
}
