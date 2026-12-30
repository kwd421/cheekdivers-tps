import { trim } from "../../engine/lib/object-shape.js";
import { copyViewValues } from "../simulation/view-events.js";
import { localCue, playerSound } from "../simulation/audio-events.js";
import { combatEvent, combatKey } from "../simulation/combat-events.js";
import { CALLS, CALL_GROUPS } from "../../content/calls.js";
import { CASTS, castLength } from "./call-casts.js";
import { BEACON_RISE } from "../simulation/grenade-rules.js";
import { SupportSentries } from "./support-sentries.js";
import { rulesOf } from "../../content/games/rules-of.js";
import { occupiedSeat } from "../game/vehicle-drive.js";

// Support calls (content/calls.js; user 2026-11-10). Holding Ctrl lists the
// available calls over the player's head; WASD / the arrows enter a code
// (a wrong key starts over). A complete code hands the call's beacon to the
// grenade hand (grenades.js, held from "call"): aim and throw it like one.
// Landed, it beams up for the call time (its fuse); then the call casts.
// A snipe (castSeconds) takes the enemy its target rule picks round the
// beacon, follows it until the shot and lands: its hit on it, its splash round it, the
// player included for a strike. A salvo's fleet arrives on landing,
// coming in over the player; its shells then hit round the beacon: impact
// points light up, then burst in turn (grenades.explode); the fleet warps
// out. Its cooldown then runs. A call's voice lines
// (voice.landed, voice.cast) play on landing and on casting; every
// call keys in (callKey) as its laser lights. Calls of a group (CALL_GROUPS:
// the Eagles) are rearmed together: once every one of them in hand has no
// use left, none is ready for the group's rearm s, then all are full again.
// A Lifecycle object, owned by the raid.
const FAIL_SECONDS = 0.3, AFTER_SECONDS = 0.45;
const KNOWN_CALLS = Object.keys(CALLS).filter(kind => !CALLS[kind].mapOnly);

export class SupportCalls {
  constructor(combat, input, view, deliveries) {
    this.combat = combat;
    this.input = input;
    this.cooldowns = new Map();
    // Groups rearming: group -> s left.
    this.rearming = new Map();
    this.spent = new Map();
    this.entered = [];
    this.inputKeys = [];
    this.deliveries = deliveries;
    this.deliveryFrame = null;
    // The calls as this game has them (rules callChanges over CALLS: rules-of.js).
    this.calls = rulesOf(combat.ai?.map).calls ?? CALLS;
    // A raid with its own calls (kit-session.js): those; else every known one and the map's.
    this.mapCalls = combat.session?.raid?.calls ?? [...new Set([...KNOWN_CALLS, ...(rulesOf(combat.ai?.map).supportCalls ?? [])])];
    this.sentries = new SupportSentries(combat);
    this.availableCalls = this.mapCalls.slice();
    this.failAge = Infinity;
    this.casts = [];
    this.fleets = [];
    // Landed calls waiting for their laser to top out: [seconds left, start].
    this.rising = [];
    this.view = view;
    combat.supportCalls = this;
    combat.grenades.onBeaconLanded = (g) => this.landed(g);
    combat.grenades.onBeaconCall = (kind, at, from, anchor) => this.cast(kind, at, from, anchor);
  }
  // Calls the player can make (all of them until calls are learned).
  get known() { return this.mapCalls; }
  get available() {
    const contextual = this.contextual;
    if (!contextual) return this.known;
    this.availableCalls[this.known.length] = contextual.kind;
    return this.availableCalls;
  }
  callFor(kind) { return kind === this.contextual?.kind ? this.contextual.call : this.calls[kind]; }
  // Thrown, landed or casting: one of each call at a time.
  busy(kind) {
    const { grenades } = this.combat;
    if (grenades.held === kind) return true;
    for (const g of grenades.live) if (g.call === kind) return true;
    for (const cast of this.casts) if (cast.kind === kind) return true;
    return false;
  }
  usesLeft(kind) {
    const call = this.callFor(kind);
    if (call?.reinforce) return this.deliveries?.reserves ?? 0;
    const uses = call?.uses;
    return uses === undefined ? undefined : uses - (this.spent.get(kind) ?? 0);
  }
  ready(kind) {
    const call = this.callFor(kind);
    if (call?.reinforce && !this.deliveries?.waiting.length) return false;
    return kind === this.contextual?.kind ||
      (this.usesLeft(kind) !== 0 && !this.cooldowns.has(kind) && !this.rearming.has(call?.group) && !this.busy(kind));
  }
  // s until the call may be made again: its cooldown or its group's rearm.
  // The whole of that wait: the group's rearm while it rearms, else the cooldown.
  span(kind) {
    const call = this.callFor(kind), group = this.rearming.has(call?.group) ? CALL_GROUPS[call.group] : null;
    return group ? group.rearm : call?.cooldown || 1;
  }
  wait(kind) {
    const call = this.callFor(kind);
    if (call?.reinforce) return this.deliveries?.refill ?? 0;
    return Math.max(this.cooldowns.get(kind) || 0, this.rearming.get(call?.group) || 0);
  }
  matches(kind, keys) {
    const code = this.callFor(kind).code;
    if (keys.length > code.length) return false;
    for (let i = 0; i < keys.length; i++) if (keys[i] !== code[i]) return false;
    return true;
  }
  press(key) {
    const next = this.entered;
    next.push(key);
    let matched = false, done = null;
    for (const kind of this.available) {
      if (!this.ready(kind) || !this.matches(kind, next)) continue;
      matched = true;
      if (this.callFor(kind).code.length === next.length) { done = kind; break; }
    }
    if (!matched) {
      next.length = 0;
      this.failAge = 0;
      localCue(this.combat, "command:miss");
      return;
    }
    if (!done) return localCue(this.combat, "command:key");
    this.entered.length = 0;
    if (done === this.contextual?.kind) {
      this.contextual.complete();
      this.contextual = null;
      return true;
    }
    this.combat.grenades.hold(done, "call");
    localCue(this.combat, "command:ready");
  }
  rows(target = []) {
    const kinds = this.available;
    trim(target, kinds.length);
    for (let i = 0; i < kinds.length; i++) {
      const kind = kinds[i], row = target[i] ||= { call: {} };
      const call = this.callFor(kind);
      if (row.kind !== kind || row.call.label !== call.label) copyViewValues(row.call, call);
      row.kind = kind;
      row.cooldown = this.wait(kind);
      row.uses = this.usesLeft(kind);
      row.ready = this.ready(kind);
      if (call.reinforce) {
        // On a wipe the next step dispatches automatically. Don't briefly
        // tell a solo rider to wait for a teammate to throw a beacon.
        const queued = this.deliveries.waiting.length;
        row.waiting = queued && this.combat.ai.players.some(p => !p.dead && !p.extracted) ? queued : 0;
        row.rider = !!this.combat.reinforcing?.cast && (this.combat.deathAge ?? 0) >= this.deliveries.reinforceDelay;
      }
      row.matched = row.ready && this.matches(kind, this.entered) ? this.entered.length : 0;
    }
    return target;
  }
  // A beacon lying still raises its laser; as it tops out the call starts:
  // its line, and a salvo's fleet called. Keep the beacon position; the
  // view fixes its heading from the player when the first warp opens.
  landed(g) {
    combatEvent(this.combat, "support.beam", g.id, g.call);
    if (g.anchor) this.combat.ai.audio.cue?.("beacon:latch", { at: g.current });
    playerSound(this.combat, "line", "callKey");
    // The call-in is heard as far as the map says (enemyRules.callInRadius): enemies go and look.
    const { ai } = this.combat, radius = rulesOf(ai.map).enemyRules?.callInRadius;
    if (radius) ai.sounds?.emit(g.current, radius, "callIn", g.source ?? this.combat.player);
    const id = g.id;
    this.rising.push([BEACON_RISE, () => { if (g.id === id) this.started(g); }]);
  }
  started(g) {
    const call = this.calls[g.call];
    if (!this.combat.grenades.live.includes(g)) return;
    if (call.voice?.landed) playerSound(this.combat, "line", call.voice.landed);
    if (!CASTS[call.cast].fleet || !call.warps) return;
    const v = g.drawn;
    this.fleets.push({ kind: g.call, call, target: { x: v.x, z: v.z }, age: 0 });
  }
  // from: where its beacon was thrown from (a delivery pod faces it), if thrown.
  cast(kind, at, from = null, anchor = null) {
    if (this.calls[kind].reinforce) return this.deliveries?.reinforce(at, from) ?? false;
    const call = this.calls[kind], { world } = this.combat.ai, floor = world.floorAt(at.x, at.z).y;
    if (call.uses !== undefined && (this.cooldowns.has(kind) || this.usesLeft(kind) === 0)) return false;
    // false: out unspent (its beacon burns away: grenades-view.js burn);
    // else seconds to the cast's first hit, its beacon lit till then.
    const c = CASTS[call.cast].start(this, kind, call, at, floor, from);
    if (call.orbital && c) {
      c.at.y = at.y ?? floor;
      c.anchor = anchor;
    }
    return c === undefined ? false : CASTS[call.cast].firstHit(call);
  }
  finish(kind, call) {
    if (call.uses !== undefined) this.spent.set(kind, (this.spent.get(kind) ?? 0) + 1);
    const group = call.group;
    if (group && this.usesLeft(kind) === 0 && this.mapCalls.every(other => CALLS[other].group !== group || this.usesLeft(other) === 0))
      this.rearming.set(group, CALL_GROUPS[group].rearm);
    if (call.cooldown > 0 && !(call.allowUnlimited && this.combat.ai.map.unlimitedSupport))
      this.cooldowns.set(kind, call.cooldown);
  }

  // Lifecycle: code entry, casts and the cooldowns.
  update(dt) {
    for (const [kind, left] of this.cooldowns) {
      if (left - dt <= 1e-8) this.cooldowns.delete(kind);
      else this.cooldowns.set(kind, left - dt);
    }
    for (const [group, left] of this.rearming) {
      if (left - dt > 1e-8) { this.rearming.set(group, left - dt); continue; }
      this.rearming.delete(group);
      for (const kind of this.mapCalls) if (CALLS[kind].group === group) this.spent.delete(kind);
    }
    const { input, combat } = this, { grenades } = combat;
    // Calling again with a call's beacon in hand puts it back and opens the
    // panel for a new code (user 2026-11-13).
    const pressed = Boolean(input.callHeld) && !this.callWasHeld;
    this.callWasHeld = Boolean(input.callHeld);
    if (pressed && grenades.heldFrom === "call" && CALLS[grenades.held]) grenades.cancel();
    const calling = CALLS[grenades.held],
      open = Boolean(input.callHeld) && !calling && !combat.dead && !combat.player.extracted &&
        !combat.player.inventoryOpen && !occupiedSeat(combat.player);
    const contextual = open ? this.commandInReach?.() : null;
    if (contextual?.source !== this.contextual?.source) this.entered.length = 0;
    this.contextual = contextual;
    const keys = this.inputKeys;
    keys.length = 0;
    if (open) for (const key of input.callKeys) keys.push(key);
    if (input.callKeys) input.callKeys.length = 0;
    for (const key of keys) if (this.press(key)) break;
    if (!open) {
      this.entered.length = 0;
    }
    this.failAge += dt;
    for (let i = this.rising.length - 1; i >= 0; i--)
      if ((this.rising[i][0] -= dt) <= 0) this.rising.splice(i, 1)[0][1]();
    for (let i = this.casts.length - 1; i >= 0; i--) {
      const c = this.casts[i];
      c.age += dt;
      const cast = CASTS[c.call.cast];
      cast.update(this, c);
      const end=c.endAt ?? castLength(c.call);
      if (!c.fired && c.age >= end) {
        c.fired = true;
        cast.fire(this, c);
      }
      if (c.age >= end + AFTER_SECONDS) this.casts.splice(i, 1);
    }
    // A fleet stays until it has warped out after its cast (or its beacon
    // is gone uncast); out: seconds since the cast's last hit.
    for (let i = this.fleets.length - 1; i >= 0; i--) {
      const f = this.fleets[i];
      f.age += dt;
      if (f.cast?.fired) f.out = (f.out ?? 0) + dt;
      const gone = f.cast ? f.out > f.call.warpOut : f.age > f.call.callSeconds + 1;
      if (gone) this.fleets.splice(i, 1);
    }
    this.sentries.update(dt);
    const event = combat.events?.take("support.update", combat.eventActor ?? "combat");
    if (!event) return;
    event.a = dt;
    const state = event.b ||= { keys: [], rows: [], casts: [], fleets: [], cooldowns: [], live: [] };
    state.open = open; state.failing = this.failAge < FAIL_SECONDS;
    trim(state.keys, keys.length); for (let i = 0; i < keys.length; i++) state.keys[i] = keys[i];
    this.rows(state.rows);
    supportValues(combat, this.casts, state.casts, true);
    supportValues(combat, this.fleets, state.fleets, false);
    let index = 0;
    for (const [kind, left] of this.cooldowns) {
      const pair = state.cooldowns[index++] ||= []; pair[0] = kind; pair[1] = this.wait(kind) || left; pair[2] = this.span(kind);
    }
    if (this.rearming.size) for (const kind of this.mapCalls) if (!this.cooldowns.has(kind) && this.rearming.has(CALLS[kind].group)) {
      const pair = state.cooldowns[index++] ||= []; pair[0] = kind; pair[1] = this.wait(kind); pair[2] = this.span(kind);
    }
    trim(state.cooldowns, index);
    trim(state.live, combat.grenades.live.length);
    for (let i = 0; i < combat.grenades.live.length; i++) state.live[i] = combat.grenades.live[i].id;
    if (this.deliveries) this.deliveryFrame = state.deliveries ||= [];
  }
  // All riders advance their own casts in update. Sample their shared
  // pods afterwards so everyone sees the full formation on the same frame.
  lateUpdate() {
    if (!this.deliveryFrame) return;
    this.deliveries.snapshot(this.deliveryFrame, this.input.player);
    this.deliveryFrame = null;
  }
}

function supportValues(combat, source, target, cast) {
  let count = 0;
  for (let i = 0; i < source.length; i++) {
    const value = source[i];
    if (value.age < 0) continue; // reserved delivery, no world effects yet
    const out = target[count++] ||= cast ? { call: {}, at: {}, shells: [] } : { call: {}, target: {} };
    out.id = combatKey(combat, value); out.age = value.age;
    out.owner = combat.input?.player ?? 0;
    out.fired = value.fired; out.out = value.out;
    if (out.kind !== value.kind) copyViewValues(out.call, value.call);
    out.kind = value.kind;
    if (cast) {
      out.aim = value.aim ?? null; // m up the target a shot from the sky is aimed
      if (value.dir) copyViewValues(out.dir ||= {}, value.dir); // a plane's course (flyover-cast.js)
      copyViewValues(out.at, value.at);
      trim(out.shells, value.shells?.length || 0);
      copyViewValues(out.shells, value.shells);
    } else copyViewValues(out.target, value.target);
  }
  trim(target, count);
}
