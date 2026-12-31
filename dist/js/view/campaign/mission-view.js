import { machineSound } from "../audio/cue-sound.js";
import { prepareUiSound, uiSound } from "../../ui/audio/ui-audio.js";
import { cargoRoute } from "./cargo-route.js";
import { WorkControl } from "./work-control.js";
import { actionKey } from "../../rules/settings/settings.js";
import { occupiedSeat } from "../../rules/game/vehicle-drive.js";
import { LaunchRing } from "../game/homecoming.js";
import { returnGate, drawGate, Recall } from "../combat/warp-gate.js";
import { missionPhoto } from "./map-photo.js";
import { GrassBend } from "../../engine/render/grass-bend.js";
import { smooth } from "../../engine/lib/math/scalar.js";
import { setText, setHidden } from "../../engine/ui/core/dom.js";
import { ITEMS } from "../../content/inventory/items.js";
import { MISSION_TEXT, fieldWorks, activeWork, workStage, toolCount } from "../../rules/campaign/mission-rules.js";
import { RoundMap, ROUTE_SIGNS } from "./round-map.js";
import { markerRing, EXIT_MARK, OBJECTIVE_MARK } from "./mission-marker.js";
import { rulesOf } from "../../content/games/rules-of.js";
import { FRONT_PAGES } from "../../content/campaign/field-jobs.js";
import { CHAPTER_ORNAMENT } from "../../ui/story/dialog-scene.js";
const WORK_MOTION = ["progress", "finish", "rpm", "flow"];

export class MissionView {
  constructor(mode, session) {
    Object.assign(this, { mode, session });
    this.rings = [];
  }
  initialize(mission, exits, exitReady, requirement) {
    Object.assign(this, { mission, exits, exitReady, requirement });
    this.text = { ...MISSION_TEXT, ...mission?.text };
    this.task = this.text.task ?? (mission?.item && ITEMS[mission.item].name + this.text.recover);
    const { extraction, fixedHour, reinforceDelay, thirdPerson } = rulesOf(this.mode.map);
    const padSize = extraction?.size;
    this.waitAnywhere = extraction?.stay === false;
    for (const exit of exits) {
      const ring = this.marker(exit, EXIT_MARK, padSize);
      if (padSize && exits.length === 1) {
        ring.userData.boarding(false);
        if (extraction.portal) {
          const { render, map, viewLifecycle, players } = this.mode;
          this.chargeSeconds = extraction.seconds;
          this.gate = returnGate(render.scene, padSize / 2, ring.position, map.root?.userData.groundSurfaceHeight);
          this.launch = new LaunchRing(render.scene, this.gate);
          this.gates = players.map(actor => new Recall(render.scene, actor, this.launch));
          this.grass = GrassBend.forRoot(map.root);
          this.recall = this.gates.find(r => r.actor === this.mode.player);
          this.apertures = [this.gate, ...this.gates.map(r => r.gate)];
          let time = 0;
          viewLifecycle.add({ lateUpdate: dt => {
            time += dt;
            drawGate(this.gate, time, this.open ?? 0, this.charge);
            ring.visible = !this.gate.visible;
            if (!this.launch.hub.visible && (this.gate.visible || this.mode.combat?.elapsed>2.82)) this.launch.pose(0);
            this.grass?.clearDiscs();
            for (const r of this.gates) {
              r.update(this.mode, dt, reinforceDelay, this.gate);
              const g = r.gate;
              if (g.visible && !r.air) this.grass?.pressDisc(g.position, r.normal, g.scale.x,
                smooth(0, .45, g.material.uniforms.open.value));
            }
          } });
        } else this.boarding = ring.userData.boarding;
      }
    }
    this.works = fieldWorks(mission);
    if (this.works.length) {
      this.controls = new WorkControl();
      if (thirdPerson) {
        for (const work of this.works) work.photo = missionPhoto(work, this.mode.query);
        prepareUiSound(true);
        const card=this.chapter=document.createElement("div");
        card.className="story-title field-chapter";
        card.setAttribute("role","status");
        card.innerHTML=CHAPTER_ORNAMENT+'<b></b><strong class="story-title__text"></strong>';
        card.hidden=true;
        document.body.append(card);
        this.chapters=[]; this.nextChapter=0;
      }
      this.workPoints = this.works.flatMap(w => w.cargo ? w.points.concat(w.cargo.goods,w.cargo.dock) : w.points);
      for (const w of this.works) if (w.cargo?.warp) this.workPoints.push(w.cargo.warp);
      for (const p of this.workPoints) p.y = this.mode.query.floorAt(p.x, p.z).y + (p.y ?? .32);
    } else if (mission?.objective) this.objectiveRing = this.marker(mission.objective, OBJECTIVE_MARK);
    this.hud = document.createElement("section"); this.hud.className = "mission-hud";
    this.hud.dataset.aimThrough = "";
    document.body.append(this.hud);
    this.hud.hidden = !mission;
    if (mission?.transmit && !mission.item && mission.objective && exits.length) {
      this.hud.classList.add("mission-field");
      this.hud.classList.toggle("no-clock", fixedHour !== undefined);
      if (!this.works.length) this.station = this.bearing("station", mission.objective, this.text.primary);
      this.hud.classList.toggle("mission-flight", !!this.works.length);
      for (const w of this.works) {
        if (w.dial || w.lathe || w.edition) {
          for (const r of w.runs) r.source.y = this.mode.query.floorAt(r.source.x,r.source.z).y+1;
          if (w.edition) {
            const dock = w.cargo.dock;
            dock.y = this.mode.query.floorAt(dock.x,dock.z).y+1;
          }
        }
        w.station = this.bearing("station", w.objective, w.name, w.index);
        w.other = this.bearing("station", w.objective);
        w.other.row.className = "mission-route mission-side";
        w.other.row.hidden = true;
      }
      this.pad = this.bearing("pad", exits[0]);
      if (this.works.length) {
        this.hud.insertAdjacentHTML("beforeend",
          `<div class="mission-keys"><kbd data-action-key="inventory">${actionKey("inventory")}</kbd>지도 <span><kbd>Ctrl</kbd>지원 호출</span></div>`);
        this.callHint = this.hud.lastElementChild.lastElementChild;
      }
    } else if (mission) {
      this.hud.innerHTML = '<span class="mission-status"></span><small class="mission-distance"></small>';
      this.status = this.hud.firstElementChild;
      this.distance = this.hud.lastElementChild;
    }
    if (rulesOf(this.mode.map).minimap) this.roundMap = new RoundMap(this.mode, exits, mission?.objective ?? this.mode.map.objective);
    if (thirdPerson && this.roundMap?.party && this.mode.combat.hudView?.prepareFlight) {
      this.flight = this.mode.combat.hudView;
      this.flight.prepareFlight(this.roundMap.party, this.roundMap.ownSeat);
    }
  }
  marker(point, color, size) {
    const { x, z } = point, y = this.mode.query.floorAt(x, z).y;
    const ground = size ? this.mode.map.root?.userData.groundSurfaceHeight : null;
    const mesh = markerRing(color, size, ground, x, z, y);
    mesh.position.set(x, y + .075, z);
    this.mode.render.scene.add(mesh);
    this.rings.push(mesh);
    return mesh;
  }
  bearing(kind, point, caption = "", route) {
    const row = document.createElement("div");
    row.className = "mission-route mission-" + kind;
    row.innerHTML = `<span class="mission-bearing" aria-hidden="true">
        <svg viewBox="-22 -22 44 44">
          <circle r="12.7"/><path class="mission-sign" fill-rule="evenodd" d="${ROUTE_SIGNS[kind]}"/>
          <path class="mission-needle" d="M-6-14 0-22 6-14Q0-16-6-14Z"/>
        </svg>${route == null ? "" : `<i class="flight-id" data-route="${route}">${route ? "B" : "A"}</i>`}</span>
      <span class="mission-copy"><b></b><span></span></span>
      <small><strong></strong> m</small>`;
    if (route != null) row.dataset.route = route;
    const copy = row.children[1];
    setText(copy.firstElementChild, caption);
    this.hud.append(row);
    return { point, row, arrow: row.querySelector(".mission-needle"), sign: row.querySelector(".mission-sign"),
      caption: copy.firstElementChild, name: copy.lastElementChild, distance: row.lastElementChild.firstElementChild };
  }
  follow(target, p, name) {
    const { point, arrow, distance } = target;
    const x = point.x - p.x, z = point.z - p.z;
    const yaw = this.mode.aimFollowCamera?.yaw ?? this.mode.render.yaw;
    const angle = Math.round((Math.atan2(x, -z) + yaw) * 180 / Math.PI);
    if (target.angle !== angle) {
      target.angle = angle;
      // Rotate around the centre of the signed SVG viewBox. The symbol
      // stays upright while the pointer orbits it at a constant radius.
      arrow.setAttribute("transform", `rotate(${angle})`);
    }
    const metres = Math.round(Math.hypot(x, z));
    if (target.metres !== metres) {
      target.metres = metres;
      setText(distance, String(metres));
      arrow.classList.toggle("near", metres < 3);
    }
    setText(target.name, name);
  }
  // Guests sample the machine on the same frames as the hands. Only its
  // moving parts blend. Latches, operator changes and prompts are authoritative.
  drawWork(dt) {
    for (const w of this.works) if (w.blend || (w.transit && w.pose.clock < w.target.clock+.12)) this.drawMachine(w, dt);
  }
  drawMachine(work, dt) {
    const { pose, target } = work, f = work.blend ? Math.min(1, dt / work.blend) : 1;
    // Cargo follows rendered feet between snapshots. Only the visual clock
    // coasts, bounded by one missed packet. Ownership is never predicted.
    if (work.transit) pose.clock=Math.min(target.clock+.12,Math.max(pose.clock+dt,target.clock-.08));
    else pose.clock=Math.max(pose.clock,pose.clock+(target.clock-pose.clock)*f);
    for (const k of work.motion) pose[k] += (target[k] - pose[k]) * f;
    work.blend = Math.max(0, work.blend - dt);
    const site = this.mode.map.worksites[work.key];
    site.moveGoods?.(pose.clock, pose, this.mode);
    site.workUpdate(pose.clock, target.workMask, target.turn, pose.progress, pose);
  }
  updateWork(work, frame) {
    const { station, other } = work, p = frame.jobs[work.index];
    const { workMask: mask, turn, progress, done } = p;
    if (work.dial || work.lathe || work.edition) machineSound(this.mode.ai.audioView, work, p, frame);
    const site = this.mode.map.worksites?.[work.key];
    if (site && this.mode.worker?.playerIndex) {
      const to = work.target ??= {}, pose = work.pose ??= {};
      const reset = mask !== to.workMask || turn !== to.turn || frame.clock - to.clock > .25 || frame.clock < to.clock;
      work.motion ??= WORK_MOTION.concat(work.points.flatMap(p => [p.motion,p.axis,p.pan,p.tilt]).filter(Boolean));
      work.blend = .05;
      for (const k of work.motion) to[k] = p[k] ?? 0;
      to.clock = frame.clock;
      to.workMask = mask;
      to.turn = turn;
      pose.done = done; pose.edition = p.edition;
      pose.saved=p.saved; pose.parked=p.parked; pose.sent=p.sent; pose.unloaded=p.unloaded;
      pose.taken = p.taken;
      if (work.cargo) {
        pose.truck=p.truck; pose.sample=frame.clock; work.transit=false;
        for (let i=0;i<4;i++) {
          pose["load"+i]=p["load"+i];
          if (work.cargo.escape) pose["flight"+i]=p["flight"+i];
          pose["carrier"+i]=p["carrier"+i];
          pose["handoff"+i]=p["handoff"+i];
          work.transit ||= !!(pose["load"+i] || pose["flight"+i]);
        }
      }
      if (reset) {
        Object.assign(pose, to);
        work.blend=0;
        this.drawMachine(work, 0);
      }
    } else {
      site?.moveGoods?.(frame.clock,p,this.mode);
      site?.workUpdate(frame.clock, mask, turn, progress, p);
    }
    // Two players can work opposite sides in the same frame. Release only
    // the grip that still belongs to this control, even on a direct swap.
    const active = done || p.failed ? 0 : activeWork(work, mask, progress);
    let first, second, tool;
    for (const point of work.points) {
      const grip = site?.handles?.[point.motion];
      if (grip) {
        const id = p[point.operator];
        const operator = id && (this.mode.partyById ? this.mode.partyById.get(id) : this.mode.player)?.view;
        if (point.user !== operator) {
          if (point.user?.handwheel === grip) point.user.handwheel = null;
          point.user = operator; point.start = frame.clock;
        }
        if (operator) {
          grip.operate(point,p,frame.clock-point.start);
          operator.handwheel = grip;
          if (point.yank && operator === this.mode.player?.view) tool = point;
        }
      }
      point.active = !!(active & point.bit);
      if (point.branch) this.roundMap?.setGoal(this.roundMap.branch, !!(mask & point.bit));
      const distance = Math.hypot(point.x-frame.x,point.z-frame.z);
      point.indicate = point.active && !frame.mapOpen && !p.tool && distance > 1.68 && distance <= 10;
      if (!point.active) continue;
      if (point.bit === p.tool) tool = point;
      if (!first) first = point;
      else if (!second) second = point;
    }
    if (work.cargo) {
      const route = work.route ??= {};
      route.first=first; route.second=second; route.tool=tool;
      if (!p.failed) cargoRoute(work,frame,p,route,this.mode.query.vehicles);
      if (work.cargo.escape && this.roundMap?.warp) setHidden(this.roundMap.warp,done || !!p.failed || !p.saved);
      first=route.first; second=route.second;
    }
    if (!frame.mapOpen && tool) {
      this.tool = this.controls;
      this.controls.update(tool, work, p, frame.clock);
      this.activePanel = true;
    }
    this.roundMap?.setGoal(this.roundMap.goals[work.index], !!done, !!p.failed);
    if (p.failed) {
      setHidden(station.row, true);
      setHidden(other.row, true);
      return;
    }
    if (work.photo?.ready(p,frame) && !this.mode.player.dead) this.exposure = work.photo;
    if (this.chapter && done && !work.recorded) {
      work.recorded=true;
      this.chapters.push(p.edition===undefined ? work.result : FRONT_PAGES[Math.floor(p.edition/3)].episode);
    }
    const far = Math.hypot(work.objective.x-frame.x, work.objective.z-frame.z) > 45 && !work.haul;
    if (far && !second?.branch) second = null;
    setHidden(station.row, !!done);
    setHidden(other.row, !second);
    if (done) return;
    // When a machine is finishing there is nowhere else to walk.
    setHidden(station.row.lastElementChild, !first);
    station.arrow.style.display = first ? "" : "none";
    if (second) {
      if (other.point !== second) {
        other.sign.setAttribute("d", second.branch ? ROUTE_SIGNS.branch : ROUTE_SIGNS.station);
        other.row.dataset.route = work.index;
      }
      other.point = second;
      this.follow(other, frame, second.name);
    }
    const stage = workStage(work,progress), run = work.runs[stage];
    station.row.classList.toggle("onsite", !far || !!first?.branch);
    const running = run && !(run.after & ~mask);
    const fraction=Math.max(0,progress*work.runs.length-stage);
    const phase = running ? run.phases[Math.floor(fraction*run.phases.length)]+"  "+Math.ceil((1-fraction)*run.seconds)+"초" : work.manifest || work.name;
    setText(station.caption, far && first && !first.branch ? work.region : phase);
    if (!first) {
      setText(station.caption, work.name);
      setText(station.name, work.haul || (running ? phase : work.finishing));
      return;
    }
    if (station.point !== first) {
      station.row.classList.toggle("branch", !!first.branch);
      station.sign.setAttribute("d", first.branch ? ROUTE_SIGNS.branch : ROUTE_SIGNS.station);
    }
    station.point = first;
    const total = toolCount(first);
    const stroke = total>1 ? Math.floor((p[first.motion]??0)*total+1e-6) : 0;
    const title = work.haul || (first===work.nearStock && work.cargo.sweep ? "진열대에서 간식 담기" : first.name)
      + (stroke && first!==tool ? "  "+stroke+"/"+total+" 완료" : "");
    this.follow(station, frame, far && !first.branch ? work.name : title);
  }
  updateField(p, mapOpen) {
    const { text, station, pad } = this;
    const done = Boolean(p.transmitted);
    if (this.works.length) {
      this.mode.combat.feedback.workPoints = this.workPoints;
      this.tool = null;
      this.activePanel = false;
      for (const work of this.works) this.updateWork(work, p);
      if (!this.activePanel) this.controls.update(null);
      // Queue simultaneous finishes without covering the map or tools.
      if (this.chapter) {
        if (!this.chapter.hidden) {
          if (p.clock>=this.chapterUntil) setHidden(this.chapter,true);
        } else if (!mapOpen && !this.activePanel && this.nextChapter<this.chapters.length) {
          setText(this.chapter.lastElementChild,this.chapters[this.nextChapter++]);
          setText(this.chapter.querySelector("b"),String(this.nextChapter));
          this.chapterUntil=p.clock+3.1;
          setHidden(this.chapter,false);
          uiSound("missionSuccess",.24);
        }
      }
    } else {
      if (!done) this.follow(station, p, text.fieldGoal);
      this.objectiveRing.visible = !done;
      setHidden(station.row, done);
    }
    const locked = !done && !!this.mission.requireTransmit;
    const label = p.shuttle === 0 ? (this.gate ? text.portal : text.shuttle) : p.shuttle > 0 && !this.waitAnywhere ? text.boarding : pad.point.name;
    this.follow(pad, p, label);
    setHidden(pad.caption, locked && !mapOpen);
    if (this.completed !== done) {
      this.completed = done;
      pad.row.classList.toggle("current", done);
      pad.row.classList.toggle("locked", locked);
      pad.sign.setAttribute("d", locked ? ROUTE_SIGNS.lock : ROUTE_SIGNS.pad);
      setText(pad.caption, locked ? text.padLocked : done ? text.primary : "");
      this.roundMap?.setComplete(done, locked);
    }
  }
  update(clock, mapOpen, p) {
    const { mode, session, mission: m } = this;
    if (this.gate) {
      this.open = p.portal;
      this.charge = p.shuttle >= 0 ? Math.max(.015, 1 - p.shuttle / this.chargeSeconds) : 0;
    }
    if (this.boarding && this.called !== (p.shuttle >= 0)) {
      this.called = p.shuttle >= 0;
      this.boarding(this.called);
    }
    if (this.pad) this.updateField(p, mapOpen);
    else if (m) {
      // A map document's own mission may word its lines (text.task/acquired/deliver).
      let has = session.count(m.item) > 0;
      if (!has) for (const slot in session.equipment) if (session.equipment[slot]?.kind === m.item) { has = true; break; }
      const text = this.text, done = Boolean(session.progress[m.id]);
      setText(this.status, done ? text.explore : has ? text.acquired
        : m.transmit && !session.raid.transmitted ? text.transmit : this.task);
      const distance = has ? -1 : Math.round(Math.hypot(m.objective.x - p.x, m.objective.z - p.z));
      if (this.lastDistance !== distance) {
        this.lastDistance = distance;
        setText(this.distance, has ? text.deliver : distance + "m");
      }
    }
    for (let i = 0; i < this.rings.length; i++) {
      const ring = this.rings[i];
      ring.material.opacity = (ring.userData.boarding ? .63 : .34) + Math.sin(clock * 2 + i) * .12;
    }
    if (this.flight) {
      const engaged = this.flight.updateFlight(p, mapOpen, mode.aimFollowCamera?.yaw ?? mode.render.yaw);
      this.hud.classList.toggle("engaged", !mapOpen && !this.activePanel && engaged);
      this.hud.classList.toggle("charted", mapOpen);
      if (this.callHint) setHidden(this.callHint, !!occupiedSeat(p));
    }
    if (mapOpen) this.roundMap?.update(clock, p);
  }
  // The round map's mouse drag and wheel (view/game/tps-camera.js).
  dragMap(x, y) { this.roundMap?.drag(x, y); }
  zoomMap(delta) { this.roundMap?.zoomBy(delta); }
  showMap(mapOpen) { this.roundMap?.show(mapOpen); }
  dispose() {
    this.grass?.clearDiscs();
    this.launch?.dispose();
    for (const r of this.apertures ? this.rings.concat(this.apertures) : this.rings) {
      r.removeFromParent(); r.geometry.dispose(); r.material.dispose();
    }
    if (this.workPoints) this.mode.combat.feedback.workPoints = null;
    for (const w of this.works ?? []) for (const r of w.runs) r.sound?.stop();
    this.controls?.root.remove();
    this.chapter?.remove(); this.hud.remove();
    this.roundMap?.dispose();
  }
}
