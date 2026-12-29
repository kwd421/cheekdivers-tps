import { releaseLoads, moveCargo, canHandOff, packSnapshot, bindHauler, haulCargo } from "./job-cargo.js";
import { emitView } from "../simulation/view-events.js";
import { localCue } from "../simulation/audio-events.js";
import { contentText } from "../../content/pack.js";
import { EXTRACTION_CODE } from "../../content/calls.js";
import { mapFor } from "../../content/campaign/definitions.js";
import { createItem } from "../inventory/items.js";
import { InventoryGrid } from "../inventory/grid.js";
import { actionKey } from "../settings/settings.js";

import { EXIT_ZONE, PROMPT_RADIUS, TRANSMIT_RADIUS, FLOOR_GAP, CHANNEL_DRIFT, CHANNEL_SOUND_GAP, PREP_VERBS, TRANSMIT, RADIO_ALARM, exitReady, exitRequirement, extractSeconds, extractTitle, extractSound, prepSeconds, prepSound, exitPrompt, fieldWorks, moveTool, activeWork, workStage, releaseTool } from "./mission-rules.js";
import { rulesOf } from "../../content/games/rules-of.js";

export class MissionRuntime {
  // A worker or a host doesn't know the physical key on a guest's keyboard.
  get interactKey() { return rulesOf(this.mode.map).thirdPerson ? "{interact}" : actionKey("interact"); }
  constructor(mode, session, onExit, view, team = null) {
    this.team = team;
    team?.push(this);
    Object.assign(this, { mode, session, onExit, view });
    const doc = mode.map.mission;
    this.mission = doc ? { ...doc, ...mapFor(mode.map.id) } : null;
    this.events = mode.events;
    this.eventActor = mode.playerIndex ? `mission:${mode.playerIndex}` : "mission";
    this.channel = null;
    this.clock = 0;
    this.mapOpen = false;
    this.extraction = rulesOf(mode.map).extraction;
    if (this.extraction)
      this.extractionCall = { code: EXTRACTION_CODE, label: contentText(this.extraction.portal ? "mission.openPortal" : "mission.extractCommandLabel") };
    const raid = session.raid;
    raid.exitStates ||= {};
    this.exits = (mode.map.exits || []).map((e) => ({
      ...e, ...this.mission?.exitOverrides?.[e.id],
    }));
    // Exit rings, their prompt range and the transmit spot are engine areas.
    for (const e of this.exits) {
      this.zoneArea(`exit:${e.id}:prompt`, e, PROMPT_RADIUS);
      if (this.extraction) {
        const { size } = this.extraction;
        if (this.extraction.portal) this.zoneArea(`exit:${e.id}:ring`, e, size / 2);
        else mode.areas.add(`exit:${e.id}:ring`, { shape: "box", x: e.x, z: e.z, w: size, d: size });
      } else this.zoneArea(`exit:${e.id}:ring`, e, EXIT_ZONE);
    }
    this.works = team?.[0]?.works ?? fieldWorks(this.mission);
    for (const w of this.works) {
      if (!team || team[0] === this) Object.assign(w, { mask: 0, turn: 0, rpm: 0, flow: 0, progress: 0, finish: 0 });
      for (const point of w.points) this.zoneArea(point.area, point, 1.35);
      if (w.cargo && (!team || team[0] === this)) {
        if (w.cargo.escape) bindHauler(w.cargo,mode);
        for (const item of [...w.cargo.goods,w.cargo.dock]) {
          const y=mode.floorAt(item.x,item.z).y;
          item.minY=y-FLOOR_GAP; item.maxY=y+FLOOR_GAP;
        }
      }
    }
    if (!this.works.length && this.mission?.transmit && this.mission.objective)
      this.zoneArea("mission:transmit", this.mission.objective, TRANSMIT_RADIUS);
    view?.initialize(this.mission, this.exits, e => this.exitReady(e),
      e => this.requirement(e));
  }
  // A round area at point, its floor within FLOOR_GAP of the player's feet.
  zoneArea(id, point, radius) {
    const y = this.mode.floorAt(point.x, point.z).y;
    this.mode.areas.add(id, { shape: "round", x: point.x, z: point.z, radius, minY: y - FLOOR_GAP, maxY: y + FLOOR_GAP });
  }
  near(id) {
    return this.mode.areas.overlaps(id, this.mode.areaBody());
  }
  get awaitingReport() {
    return this.mission?.requireTransmit && !this.session.raid?.transmitted;
  }
  exitReady(exit) {
    return !this.awaitingReport && exitReady(exit, this.session.upgrades, this.session.raid);
  }
  requirement(exit) {
    if (this.awaitingReport) return contentText(this.works.length ? "mission.workLocked" : "mission.fieldLocked");
    return exitRequirement(exit, this.session.upgrades, (k) => this.session.count(k));
  }
  begin(title, duration, complete, { sound = 0, exit = null, passive = false } = {}) {
    const p = this.mode.position(this.mode.playerIndex ?? 0);
    if (!passive) {
      this.mode.cancelPath();
      this.mode.cancelReload();
    }
    this.channel = {
      title,
      remaining: duration,
      duration,
      start: { x: p.x, y: p.y, z: p.z },
      complete,
      exit,
      sound,
      nextSound: 0,
    };
  }
  cancel() {
    // One player cannot recall a shared shuttle for the rest of the team.
    if (this.team && this.channel?.exit) return;
    if (this.channel?.workPoint) releaseTool(this.channel.workPoint);
    if (this.channel?.transmitting) localCue(this, "radio:cancel");
    this.channel = null;
  }
  // The raid ends as a successful extraction: an exit's countdown, or F at a
  // door that leads out of the raid (spec.extract, rules/game/linked-doors.js).
  extract() {
    if (!this.session.raid) return;
    this.session.extract();
    queueMicrotask(() => this.onExit());
  }
  waitForExit(exit, passive, opening) {
    const seconds = this.extraction?.seconds ?? extractSeconds(exit.type);
    const title = this.extraction?.portal ? contentText("mission.portalCharging") : this.extraction?.stay === false
      ? this.mission?.text?.boarding ?? contentText("mission.boarding") : extractTitle(exit);
    this.begin(title, seconds, () => {
      if (this.extraction?.portal) {
        // Reserve the nearest free chair on the host. The next entrant in
        // this very tick sees the reservation, even before the next snapshot.
        const { players, playerIndex } = this.mode, rider = players[playerIndex];
        const { x, z } = this.mode.position();
        const score = [z-exit.z, x-exit.x, exit.z-z, exit.x-x];
        let best = -Infinity;
        for (let i = 0; i < score.length; ++i) {
          if (score[i] <= best || players.some(p => p.launchSeat === i)) continue;
          rider.launchSeat = i;
          best = score[i];
        }
        rider.vitals.sheltered = true;
      }
      this.extract();
    }, { exit, sound: extractSound(exit.type), passive });
    if (!this.extraction) return;
    this.channel.outsideRemaining = null;
    // The first rider still in the raid plays it once, even if the caller left.
    if (this.extraction.portal) this.channel.opening = opening ?? { cue: "tool:dispatch" };
    localCue(this, "shuttle:called");
  }
  interactExit(exit) {
    if (this.exitReady(exit)) {
      if (this.channel?.exit || !this.session.raid) return;
      // A single call starts all waits after this tick's player updates.
      // Each player boards separately. The drop clock is keyed by exit id.
      this.waitForExit(exit, false);
      if (this.team) for (const member of this.team) {
        // A waiting rider shares the flight clock. update() keeps them out of the ring until they return.
        if (member === this || !member.session.raid || (member.mode.isDead() && !member.mode.waitingForReinforcement)) continue;
        const pad = member.exits.find(e => e.id === exit.id);
        if (pad) member.waitForExit(pad, true, this.channel.opening);
      }
      return;
    }
    const need = this.requirement(exit);
    if (need) {
      this.mode.toast(need);
      return;
    }
    this.begin(
      PREP_VERBS[exit.type],
      prepSeconds(exit.type),
      () => {
        if (this.exitReady(exit)) return;
        if (this.requirement(exit)) {
          this.mode.toast(contentText("mission.missing"));
          return;
        }
        if (exit.type !== "radio")
          for (const [kind, n] of Object.entries(exit.requires || {}))
            this.session.consume(kind, n);
        this.session.raid.exitStates[exit.id] = true;
        this.session.changed();
        this.mode.toast(contentText("mission.prepared", { name: exit.name }));
        if (exit.type === "radio")
          this.mode.alarm(this.mode.position(this.mode.playerIndex ?? 0), RADIO_ALARM);
      },
      { sound: prepSound(exit.type) },
    );
  }
  // The exit being called to (the enemies' pressure on it, patrol-waves.js):
  // while its channel lasts; a shuttle waited for (extraction `stay` false) once it has landed no more.
  get defendedExit() {
    const ch = this.extraction ? this.channel : null;
    return ch && !(this.extraction.stay === false && ch.remaining <= 0) ? ch.exit ?? null : null;
  }
  exitInReach() { return this.exits.find(e => this.near(`exit:${e.id}:prompt`)); }
  extractionCommand() {
    if (!this.extractionCall || !this.session.raid || this.channel) return null;
    const exit = this.exitInReach();
    if (!exit || !this.exitReady(exit)) return null;
    return { kind: "extraction", source: exit, call: this.extractionCall, complete: () => this.interactExit(exit) };
  }
  transmit() {
    if (this.works.length) return;
    const field = this.mission.transmit && !this.mission.item;
    if (this.session.raid.transmitted || this.channel) return;
    this.begin(
      field ? contentText("mission.fieldGoal") : TRANSMIT.title,
      this.mission.seconds ?? TRANSMIT.seconds,
      () => {
        if (this.session.raid.transmitted) return;
        // Only a campaign transmission leaves an inventory record.
        if (this.mission.item) {
          const grid = new InventoryGrid(3, 2);
          grid.place(createItem(this.mission.item));
          const p = this.mission.objective;
          this.session.raid.containers["relay-record"] = {
            id: "relay-record",
            name: contentText("mission.record"),
            x: p.x,
            y: this.mode.floorAt(p.x, p.z).y,
            z: p.z,
            grid,
            searched: 1,
          };
        }
        this.session.raid.transmitted = true;
        this.session.changed();
        for (const member of this.team ?? [this]) {
          if (member.channel?.transmitting) member.channel = null;
          localCue(member, "radio:sent");
        }
        if (!field) this.mode.toast(contentText("mission.transmitted"));
      },
      { sound: TRANSMIT.sound },
    );
    this.channel.transmitting = true;
    localCue(this, "radio:start");
  }
  // Emit once at the equipment. The existing world mix places it for each listener.
  machineSound(point, cue, noise, height) {
    const { x, z } = point, at = { x, z, y: height ?? this.mode.floorAt(x,z).y+(point.soundHeight ?? 1) };
    this.mode.cue(cue, at, noise);
  }
  // One clock per site, advanced once by the first slot even when down.
  advanceWork(w, dt) {
    if (w.failed || w.finish >= w.finishSeconds) return;
    const c=w.cargo;
    if (c && !(w.mask&c.bit)) {
      releaseLoads(c,this.mode.players);
      if (c.escape) {
        haulCargo(w,this,dt);
        if (w.failed) return this.resolveWork();
      }
      if (c.alarm && !c.arrived && c.alarmAt<=this.clock && !(w.mask&c.alarm)) {
        this.machineSound(w.objective,"tool:alarm",75);
        c.alarmAt=this.clock+9;
      }
    }
    const stage = workStage(w,w.progress), run = w.runs[stage];
    if (run) {
      if (run.after & ~w.mask) return;
      const cycle = Math.floor((w.progress*w.runs.length-stage)*(run.cycles ?? run.phases.length)+1e-6);
      if (w.started!==run || cycle!==w.cycle) {
        const cue=Array.isArray(run.cue) ? run.cue[cycle] : run.cue;
        this.machineSound(run.source, cue, cycle ? undefined : run.noise);
        w.started=run; w.cycle=cycle;
      }
      const edge = (stage+1)/w.runs.length, next = w.progress + dt/(run.seconds*w.runs.length);
      w.progress = next >= edge-1e-6/w.runs.length ? edge : next;
      return;
    }
    // A connected feeder keeps drawing power even when someone lets go.
    if (w.dial) {
      const load=w.dial.loads[Math.min(w.turn,w.dial.loads.length-1)];
      const speed=Math.max(0,Math.min(1,.5+1.7*(w.flow-load)));
      w.rpm+=(speed-w.rpm)*Math.min(1,dt*4.5);
    }
    if (!(w.mask & 8) || c && !(w.mask & c.bit)) return;
    if (!w.finish) this.machineSound(c?.warp ?? (c?.finishAtDock ? c.dock : w.machine), w.finishCue);
    w.finish += dt;
    if (w.finish < w.finishSeconds) return;
    this.resolveWork();
  }
  // Free extraction after every job has an outcome. The report still
  // counts only actual finishes, never a lost truck.
  resolveWork() {
    const done = this.works.every(task => task.failed || task.finish >= task.finishSeconds);
    for (const member of this.team ?? [this]) {
      if (!member.session.raid) continue;
      member.session.raid.transmitted = done;
      member.session.changed();
    }
  }
  workPrompt(w,p) {
    const mode = this.mode;
    if (w.failed || mode.players[mode.playerIndex]?.vehicle) return "";
    if (w.cargo && !(w.mask&w.cargo.bit) && workStage(w,w.progress)>=(w.cargo.stage??0)) {
      const hint=moveCargo(this,w,p);
      if (hint) return hint;
    }
    const active = activeWork(w,w.mask,w.progress);
    for (const point of w.points) {
      if (!(active & point.bit) || !this.near(point.area)) continue;
      this.promptAt = point;
      if (this.team?.some(m => m.channel?.workPoint === point)) return contentText("mission.workInUse");
      if (mode.consume("KeyF")) {
        this.begin(point.name, point.seconds ?? 1, ch => {
          if (!point.gesture) this.machineSound(point,point.cue);
          w.mask |= point.bit;
          for (const other of w.points) if (other!==point && other.until & point.bit) other.value=0;
        });
        Object.assign(this.channel,{workPoint: point, work:w, remaining:this.channel.duration*(1-point.value)});
      }
      return this.interactKey + " · " + point.name;
    }
    return "";
  }
  *update(dt) {
    // World point of the returned prompt (an exit or objective), drawn there.
    this.promptAt = null;
    const { mode, session } = this;
    if (!this.team || this === this.team[0]) for (const w of this.works) this.advanceWork(w, dt);
    const waiting = mode.waitingForReinforcement;
    if (!session.raid || (mode.isDead() && !waiting)) {
      if (this.channel?.workPoint || this.channel?.handoff) this.cancel();
      this.setMapOpen(false);
      return "";
    }
    this.clock += dt;
    const p = mode.position(), m = this.mission;
    if (waiting) this.setMapOpen(false);
    else if (mode.consume("Tab") || (this.mapOpen && mode.consume("Escape"))) this.setMapOpen(!this.mapOpen);
    const display = this.events?.take("mission.update", this.eventActor ?? this.id ?? "player");
    if (display) {
      display.clock = this.clock; display.mapOpen = Number(this.mapOpen);
      display.x = p.x; display.y = p.y; display.z = p.z;
      display.transmitted = Number(Boolean(session.raid.transmitted));
      if (this.works.length) {
        const jobs = display.jobs ??= [];
        for (const w of this.works) {
          const out = jobs[w.index] ??= {};
          out.workMask = w.mask;
          out.turn = w.turn;
          out.done = Number(w.finish >= w.finishSeconds);
          if (w.cargo?.escape) out.failed = Number(!!w.failed);
          out.progress = w.progress;
          out.finish = w.finish;
          out.tool = this.channel?.work === w && this.channel.workPoint.gesture ? this.channel.workPoint.bit : 0;
          out.grip = Number(!!(out.tool && this.channel.grip));
          if (w.cargo) packSnapshot(out,w.cargo,this);
          if (w.dial) { out.rpm = w.rpm; out.flow = w.flow; }
          if (w.edition !== undefined) out.edition = w.edition;
          for (const point of w.points) if (point.motion) {
            out[point.motion] = point.value;
            if (point.axis) out[point.axis] = point.offset ?? 0;
            if (point.mast) {
              out[point.pan] = w[point.pan] ?? 0;
              out[point.tilt] = w[point.tilt] ?? 0;
            }
            out[point.operator] = "";
          }
        }
        for (let i = 0; i < (this.team?.length ?? 1); i++) {
          const ch = (this.team ? this.team[i] : this).channel;
          if (!ch?.workPoint) continue;
          const out = jobs[ch.work.index];
          out[ch.workPoint.operator] = mode.players[i].eventActor;
        }
      }
      display.stockMask = mode.stockMask ?? 0;
      display.shuttle = this.channel?.exit ? Math.ceil(this.channel.remaining) : -1;
      if (this.extraction?.portal) display.portal = this.channel?.exit ? Math.max(0, 1 - this.channel.remaining) : 0;
    }
    yield;
    // Falling interrupts the rider's own work. A called shuttle keeps flying.
    if (waiting && !(this.channel?.exit && this.extraction?.stay === false)) {
      if (this.channel && !this.channel.exit) this.cancel();
      return "";
    }
    if (this.channel) {
      const ch = this.channel;
      const aboard = ch.exit && this.extraction?.portal && mode.players[mode.playerIndex]?.vehicle;
      const outside = ch.exit && (waiting || aboard || !this.near(`exit:${ch.exit.id}:ring`));
      // Held in its ring (`stay`, the field's Helldivers 1 shuttle) or only
      // waited for: a Helldivers 2 shuttle lands after its time wherever she
      // is, and she boards once in its ring (stay false).
      if (ch.exit && this.extraction && this.extraction.stay !== false) {
        ch.outsideRemaining = outside ? (ch.outsideRemaining ?? this.extraction.grace) - dt : null;
        if (outside && ch.outsideRemaining <= 1e-9) {
          this.cancel();
          mode.toast(contentText("mission.extractionStopped"));
          return "";
        }
      }
      const moving = mode.isDown("KeyW","KeyA","KeyS","KeyD","ArrowUp","ArrowDown","ArrowLeft","ArrowRight") ||
        (mode.clickMovement && mode.clicked(0));
      const tool = ch.workPoint?.gesture;
      if (tool && ch.workPoint.until & ch.work.mask) { this.cancel(); return ""; }
      if (ch.handoff) mode.consume("KeyF"); // A repeat on the contact frame must not board the truck.
      const firing = tool ? mode.consume("KeyF") || this.mapOpen : mode.buttonDown(0) || mode.clicked(0);
      let drift = 0;
      if (!ch.exit) {
        const dx = p.x - ch.start.x, dy = p.y - ch.start.y, dz = p.z - ch.start.z;
        drift = Math.sqrt(dx * dx + dy * dy + dz * dz);
      }
      // Defended extraction keeps counting through the return window.
      // Other exits cancel on leaving; other work breaks on moving, firing or damage.
      if (ch.exit ? outside && !this.extraction : (
        (ch.handoff && (this.mapOpen || mode.isDown("KeyX") || !canHandOff(ch.handoff,mode,p))) ||
        (!ch.throwing && (moving || drift > CHANNEL_DRIFT)) ||
        mode.lastDamage() > 0 ||
        firing
      )) {
        this.cancel();
        return contentText("mission.cancelled");
      }
      if (ch.sound && this.clock > ch.nextSound) {
        ch.nextSound = this.clock + CHANNEL_SOUND_GAP;
        mode.alarm(p, ch.sound);
      }
      const coming = ch.remaining > 0;
      // End the channel on the same tick as the last countdown interval.
      // At 60 Hz, subtracting dt 7200 times otherwise leaves 5e-12 s and
      // the AI schedules one last drop on the landing tick.
      if (tool) {
        const cue=moveTool(ch,mode.workCursor,dt,this.clock);
        const point = ch.workPoint;
        if (cue) this.machineSound(point,cue);
        if (point.reply && !ch.remaining) this.machineSound(point.reply,"tool:response");
      } else {
        ch.remaining = ch.remaining <= dt + 1e-9 ? 0 : ch.remaining - dt;
        if (ch.workPoint) ch.workPoint.value=1-ch.remaining/ch.duration;
      }
      if (ch.opening?.cue && ch.remaining <= 1) {
        this.machineSound(ch.exit, ch.opening.cue);
        ch.opening.cue = null;
      }
      if (coming && ch.remaining === 0 && ch.exit && this.extraction?.stay === false) {
        if (!this.extraction.portal) mode.toast(contentText("mission.shuttleLanded"));
        localCue(this, "shuttle:ready");
      }
      if (ch.remaining === 0 && !outside) {
        this.channel = null;
        ch.complete(ch);
        return "";
      }
      return ""; // the channel shows on the cast bar
    }
    const exit = this.exitInReach();
    if (exit) {
      this.promptAt = exit;
      // A ready exit counts down by itself once the player walks into its
      // ring; a raid that starts inside one waits until they step out and back.
      if (this.exitReady(exit)) {
        if (this.extraction) return mode.callHeld ? "" : "Ctrl · " + this.extractionCall.label;
        const inside = this.near(`exit:${exit.id}:ring`);
        if (inside && exit.leftRing) this.interactExit(exit);
        if (!inside) exit.leftRing = true;
        return exit.name;
      }
      if (this.awaitingReport) return this.requirement(exit);
      if (mode.consume("KeyF")) this.interactExit(exit);
      const need = this.requirement(exit);
      return exitPrompt(this.interactKey, exit.name, need);
    }
    if (this.works.length) {
      for (const w of this.works) {
        const hint = this.workPrompt(w,p);
        if (this.promptAt) return hint;
      }
      return "";
    }
    if (
      m?.transmit &&
      !session.raid.transmitted &&
      this.near("mission:transmit")
    ) {
      if (mode.consume("KeyF")) this.transmit();
      this.promptAt = m.objective;
      return contentText(!m.item ? "mission.fieldPrompt" : "mission.transmitPrompt", { key: this.interactKey });
    }
    return "";
  }
  setMapOpen(open) {
    if (open === this.mapOpen) return;
    this.mapOpen = open;
    emitView(this, "mission.map", { open: Number(open) });
  }
  dispose() { this.view?.dispose(); }
}
