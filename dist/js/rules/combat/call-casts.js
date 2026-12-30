import { playerSound } from "../simulation/audio-events.js";
import { random as simulationRandom } from "../simulation/context.js";
import { Vec3 } from "../../engine/lib/math/vec3.js";
import { pickCallTarget } from "./call-targets.js";
import { actorAimHeight } from "./aim-rig.js";
import { placeSupportCover } from "./support-cover.js";
import { WEAPONS } from "../../content/weapons.js";
import { rulesOf } from "../../content/games/rules-of.js";
import { FLYOVER } from "./flyover-cast.js";
import { beaconPoint, traceBeacon } from "./ballistics.js";

// A support call's cast kinds (content/calls.js cast; support-calls.js):
// each its cast's length, whether a fleet comes in on landing, the scope's
// look (call-scope.js: an aimed ring or a cut-in clip), its first hit (the
// beacon stays lit till then: grenades.js), and its start (the
// cast, or nothing: out unspent), per-frame update and fire.

export const CASTS = {
  // A plane's run (flyover-cast.js: the Eagles).
  flyover: FLYOVER,
  cover: {
    length: () => 0,
    firstHit: () => 0,
    start(support, kind, call, at, floor) {
      if (!placeSupportCover(support, kind, at, floor)) return;
      support.finish(kind, call);
      return true;
    },
  },
  delivery: {
    length: call => call.castSeconds,
    firstHit: call => call.castSeconds,
    fleet: false,
    start(support, kind, call, at, floor, from) {
      const cargo = support.deliveries?.dispatch(call, at, from);
      if (!cargo) return;
      const c = { kind, call, at: cargo.at, age: 0, fired: false, cargo };
      support.casts.push(c);
      return c;
    },
    update(support, c) {
      if (c.fired) return;
      if (c.cargo.pending) {
        // A beacon can land after the rider's clock advanced this frame.
        // Match that clock until launch instead of counting this step twice.
        if (support.combat.reinforcing) c.age = support.combat.deathAge - support.deliveries.reinforceDelay;
        if (c.age < -1e-8) return;
        c.age = Math.max(0, c.age);
        c.cargo.pending = false;
      }
      c.cargo.descent = Math.max(0, 1 - c.age / c.call.castSeconds);
      if (c.cargo.breach) support.deliveries.hitRoof(c, support.combat);
    },
    fire(support, c) {
      support.deliveries.land(c.cargo, support.combat);
      support.finish(c.kind, c.call);
    },
  },
  snipe: {
    length: (call) => call.castSeconds,
    firstHit: (call) => call.castSeconds,
    fleet: false,
    scope: "aimed",
    // A targeted cast (the snipe) finds its target by the call's rule
    // (call.target: { pick, search }; call-targets.js), followed until the
    // shot; none, the call goes out unspent, its cooldown cleared (user
    // 2026-11-10). A salvo needs none.
    // aim: m up the target her shot from the sky is aimed (rules callsInWorld),
    // its laser heard from the start (cue "<call>:aim"); null: the scope's.
    start(support, kind, call, at, floor) {
      const target = pickCallTarget(call.target, support.combat.ai.enemies, at);
      if (!target) { support.cooldowns.delete(kind); return; }
      const aim = rulesOf(support.combat.ai.map).callsInWorld ? actorAimHeight(target) : null;
      const c = { kind, call, target, aim, at: new Vec3(at.x, floor, at.z), age: 0, fired: false, sent: false };
      support.casts.push(c);
      if (aim !== null) support.combat.ai.audio.cue?.(`${kind}:aim`, { at: c.at });
      return c;
    },
    // From the sky she fires as her round must leave to land at castSeconds
    // (skyFire): the weapon's shot, heard from up the sky above the target.
    update(support, c) {
      if (!c.fired && c.target?.alive) c.at.set(c.target.position.x, c.target.position.y, c.target.position.z);
      if (c.aim === null || c.sent || c.age < skyFire(c.call)) return;
      c.sent = true;
      shotFrom.set(c.at.x, c.at.y + c.call.sky.height, c.at.z);
      support.combat.ai.audio.weapon?.("shot", c.call.weapon, c.call.sky.shotLevel ?? 1, shotFrom);
    },
    fire(support, c) { this.land(support, c); },
    // The call lands: its hit (call.hit: raw damage, armorPiercing, tier) on the
    // target alone, then its splash (call.splash: radius, damage) on everyone
    // else round where it hit (across the ground), the player too for a
    // strike; the shot heard, the cooldown started.
    land(support, c) {
      const { combat } = support, { ai, player } = combat, { call, at, target } = c;
      const struck = call.hit && target?.alive ? target : null; // no hit: the splash takes it too
      if (struck) combat.damage.deal({ target: struck, raw: call.hit.damage, armorPiercing: Boolean(call.hit.armorPiercing), tier: call.hit.tier,
        source: player, sourceId: player.eventActor ?? "player", from: { x: at.x, y: at.y + 40, z: at.z }, normal: { x: 0, y: 1, z: 0 } });
      if (call.splash) combat.grenades.explode(at, call.splash, { ignore: struck });
      if (c.aim === null) ai.audio.weapon?.("shot", call.weapon, 1);
      else ai.audio.cue?.(`${c.kind}:land`, { at });
      combat.quake = Math.min(0.25, combat.quake + 0.1);
      support.finish(c.kind, c.call);
    },
  },
  salvo: {
    length: (call) => Math.max(call.blasts.start + call.blasts.seconds, call.flagship ? call.flagship.at + call.flagship.grow : 0),
    firstHit: (call) => Math.min(call.blasts.start, call.flagship ? call.flagship.at : Infinity),
    fleet: true,
    scope: "clip",
    start(support, kind, call, at, floor) {
      const fleet = support.fleets.find((f) => f.kind === kind && !f.cast);
      const c = { kind, call, fleet, at: new Vec3(at.x, floor, at.z), age: 0, fired: false };
      c.shells = this.salvo(support, call, c.at);
      if (fleet) fleet.cast = c;
      support.casts.push(c);
      if (call.voice?.cast) playerSound(support.combat, "line", call.voice.cast);
      return c;
    },
    // The area's shells: impact points lit at random spots, then a blast on
    // each in the order they lit, quickening to the last; then the
    // flagship's beam on the beacon (hit), its blast growing to its full
    // radius (time) and bursting.
    salvo(support, call, at) {
      const { world } = support.combat.ai, { marks, blasts, area, flagship } = call;
      if (call.orbital) return [{ at, hit: blasts.start, time: blasts.start + blasts.seconds, blast: blasts.blast, landed: false, fired: false }];
      const shells = [], n = marks.count;
      for (let i = 0; i < n; i++) {
        const a = simulationRandom() * Math.PI * 2, r = Math.sqrt(simulationRandom()) * area, x = at.x + Math.cos(a) * r, z = at.z + Math.sin(a) * r;
        const spot = new Vec3(x, world.floorAt(x, z).y, z), u = n > 1 ? i / (n - 1) : 1;
        shells.push({ at: spot, lit: marks.start + (i * marks.seconds) / n, time: blasts.start + blasts.seconds * u ** 1.4,
          warn: blasts.warn, blast: blasts.blast, fired: false });
      }
      if (flagship) shells.push({ at: new Vec3(at.x, at.y, at.z), hit: flagship.at, time: flagship.at + flagship.grow,
        warn: flagship.warn, blast: flagship.blast, grow: flagship, pulse: { ...flagship.pulse, radius: 0 }, ticks: 0, fired: false });
      return shells;
    },
    update(support, c) {
      for (const shell of c.shells ?? []) {
        if (c.call.orbital && !shell.fired) {
          const { combat } = support, { at } = shell;
          // The cast owns the attachment after the beacon has left its pool.
          // Only world coordinates enter the multiplayer shell snapshot.
          if (c.anchor && !beaconPoint(c.anchor, at, combat.ai.world)) {
            c.anchor = null;
            shell.attached = false;
          }
          if (!shell.landed && c.age >= shell.hit) {
            // A vehicle can drive under a beacon already lying on the ground.
            // Trace the drop once at impact, then follow that spot until ignition.
            const y = at.y, top = new Vec3(at.x, y + c.call.orbital.height, at.z);
            const contact = traceBeacon(combat, top, at, at);
            if (contact || at.y > y + .001) c.anchor = contact; // a roof can intercept the drop
            shell.attached = Boolean(c.anchor);
            shell.landed = true;
            combat.ai.audio.cue?.(`${c.kind}:land`, { at });
          }
        }
        // A growing shell hurts everyone in its radius so far, each tick.
        const grow = shell.grow;
        while (grow && !shell.fired && shell.hit + (shell.ticks + 1) * grow.tick <= Math.min(c.age, shell.time)) {
          shell.ticks++;
          shell.pulse.radius = shell.blast.radius * ((shell.ticks * grow.tick) / grow.grow);
          support.combat.grenades.explode(shell.at, shell.pulse);
        }
        if (!shell.fired && c.age >= shell.time) {
          shell.fired = true;
          support.combat.grenades.explode(new Vec3(shell.at.x, shell.at.y + 0.2, shell.at.z), shell.blast);
        }
      }
    },
    fire(support, c) { support.finish(c.kind, c.call); },
  },
};
// A call's shot from the sky (call.sky): how long its round takes from up
// there to the target at its weapon's bullet speed, and when, into the
// cast, it must leave to land at castSeconds.
export const skyFlight = (call) => call.sky.height * Math.hypot(1, call.sky.lean, call.sky.slant ?? 0) / WEAPONS[call.weapon].rules.projectileSpeed;
export const skyFire = (call) => call.castSeconds - skyFlight(call);
const shotFrom = new Vec3();
// How long a cast runs from the call time's end to its last hit.
export const castLength = (call) => CASTS[call.cast].length(call);
