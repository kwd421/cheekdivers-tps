import { siteCargo } from "./job-cargo.js";
import { contentText } from "../../content/pack.js";
import { ITEMS } from "../../content/inventory/items.js";
import { clamp } from "../../engine/lib/math/scalar.js";
import { FIELD_JOBS } from "../../content/campaign/field-jobs.js";

// Resolve the field's local controls once, in the simulation and in its view.
export function fieldWorks(mission) {
  if (!mission?.job) return [];
  return (mission.second ? [mission, mission.second] : [mission]).map(fieldWork).filter(Boolean);
}
function fieldWork(mission, index) {
  const site = mission?.origin ?? mission?.objective;
  if (!site) return null;
  const job = FIELD_JOBS.find(j => j.id === mission.job);
  if (!job?.work) return null;
  const points = job.work.points.map(p => ({
    ...p, ...(p.branch ? mission.branch : { x: p.x + site.x, z: p.z + site.z }),
    ...(p.mast && { reply:{ x:site.x+p.mast.x, z:site.z+p.mast.z, soundHeight:p.mast.y } }),
    value: 0, operator: p.motion && p.motion + "By", area: "work:" + index + ":" + p.bit,
  }));
  const at=({x,z})=>({x:site.x+x,z:site.z+z});
  const machine=job.work.machine ? at(job.work.machine) : mission.objective;
  const runs=job.work.runs.map(run=>({...run,source:run.source ? at(run.source) : machine}));
  return { ...job.work, machine, runs, cargo:siteCargo(job.work.cargo,site,mission.warp,mission.yard), departure:mission.departure,
    id: job.id, key: job.site.blocks[0][0], region: mission.region, index, objective: mission.objective, name: job.name, points };
}

// Equal spans on the replicated progress bar, with real time per machine pass.
export const workStage = (work, progress) => Math.floor(progress * work.runs.length + 1e-6);
export function activeWork(work, mask, progress) {
  if (mask & 8) return 0;
  const stage = workStage(work, progress);
  let available = 0;
  for (const p of work.points) {
    if (p.stage > stage || (p.after & ~mask) || (p.any && !(mask&p.any)) || mask&p.until) continue;
    available |= p.bit;
  }
  return available & ~mask;
}

export const toolCount = p => p.lanes?.length ?? p.laps ?? p.strokes ?? 1;
export const toolLever = (value, throws) => 1-Math.abs(1-value*(throws ?? 1)%2);
export const typeKey = x => x<-.34 ? 0 : x>.34 ? 2 : 1;
// Only settle on the lamp when both commanded axes are inside its capture
// range. A fast sweep past it does not latch a dish still in motion.
export const onAxis = delta => Math.abs(delta) <= .12;

// Drop an unfinished stroke when interrupted. The completed strokes are
// latched on the station itself so another operator can take over.
export function releaseTool(point) {
  if (point.mast) return; // A geared head holds both angles when let go.
  const count = toolCount(point);
  point.value = Math.floor(point.value*count+1e-6)/count;
}

// Absolute input survives repeated network samples. Follow the physical
// handle to its stop, never advance a row just for touching the destination.
export function moveTool(ch, cursor, dt, clock) {
  const { x, y } = cursor ?? {};
  if (!(Math.abs(x)<=1.25 && Math.abs(y)<=1.25)) return;
  const p = ch.workPoint, w = ch.work, kind = p.gesture, count = toolCount(p);
  const start = p.value*count, i = Math.floor(start+1e-6);
  if (i >= count) return;
  let t = Math.max(0, start-i), selectCue;
  if (kind === "tune") {
    const a = w[p.pan] ?? 0, b = w[p.tilt] ?? 0;
    const u = onAxis(p.targetX-x) ? p.targetX : clamp(x,-1,1);
    const v = onAxis(p.targetY-y) ? p.targetY : clamp(y,-1,1);
    const pan = w[p.pan] = a+clamp(u-a,-dt*.79,dt*.79);
    const tilt = w[p.tilt] = b+clamp(v-b,-dt,dt);
    const dx=p.targetX-pan, dy=p.targetY-tilt;
    const latched = u===p.targetX && v===p.targetY && Math.abs(dx)+Math.abs(dy)<1e-6;
    // Signal strength follows the actual motors. The two encoders survive
    // interruption and are shared even when another operator takes over.
    p.value = latched ? 1 : clamp(1-Math.sqrt(dx*dx+dy*dy),0,.98);
    ch.remaining = 1-p.value;
    if (latched) return p.cue;
    if ((a!==pan || b!==tilt) && (ch.whirr ?? 0)<=clock) {
      ch.whirr=clock+.21;
      return "tool:servo";
    }
    return;
  }
  if (kind === "wheel") {
    if (x*x+y*y < .12) { ch.grip=false; return; }
    // A late first packet may already be past twelve o'clock.
    if (ch.grip===undefined) { ch.x=0; ch.y=-1; ch.grip=true; }
    if (ch.grip) {
      const delta = Math.atan2(ch.x*y-ch.y*x,ch.x*x+ch.y*y);
      if (Math.abs(delta)<1.7) ch.spin = clamp((ch.spin ?? 0)+delta/(2*Math.PI),-.14,.4);
    }
    ch.x=x; ch.y=y; ch.grip=true;
    const turn = clamp(ch.spin ?? 0,-dt*1.5,dt*1.5);
    ch.spin = (ch.spin ?? 0)-turn;
    t = Math.max(0,t+turn);
    // Catch the last tooth even if the final mouse chord ends just shy of it.
    if (i+1===count && turn>0 && t>=.96) t=1;
  } else if (kind === "polish") {
    // Rub either way on the lit strip. Cap speed over input samples, not
    // over simulation ticks (a guest may send one sample per three ticks).
    const aligned = Math.abs(y-(i-1)*.55) < .315;
    p.offset=clamp(x,-1,1);
    ch.elapsed = Math.min(.14,(ch.elapsed ?? 0)+dt);
    if (x!==ch.x) {
      if (aligned && ch.grip) t += Math.min(Math.abs(x-ch.x),ch.elapsed*4.8)/6.6;
      ch.elapsed=0; ch.x=x;
    }
    ch.grip=aligned;
  } else if (kind === "balance") {
    // The lever opens the valve. The shaft follows it with inertia, and
    // each new circuit pulls it down until the operator admits more water.
    const target=clamp((x+1)*.5,0,1);
    w.flow+=clamp(target-w.flow,-dt*1.42,dt*1.42);
    ch.grip=true;
    const acquired=Math.abs(w.rpm-.5)<=w.dial.width*.5;
    t = Math.max(0,t+(acquired ? dt : -dt*.72)/p.lock);
  } else {
    const line = p.lanes ? (p.lanes[i]-1)*.65 : 0;
    const aligned = !p.lanes || Math.abs(x-line)<.32;
    const u = kind==="type" ? y/.78 : .5 + (i%2 && !p.lanes ? -y : y)/1.5;
    // A direct pull grasps the lever at interact. A guest's first pointer
    // packet can already contain the downward stroke.
    if (aligned && (u<=.19 || (kind==="pull" && p.direct))) {
      ch.grip=true;
      if (p.choices) {
        // The two type cases are the digits of one edition (3 × 3).
        // Either operator can set a line without touching the other one.
        const before = Math.floor(w.edition / p.place) % p.choices.length;
        const step = typeKey(x) - before;
        if (step) {
          w.edition += step*p.place;
          if (clock >= (ch.nextDetent ?? 0)) {
            selectCue = p.selectCue;
            ch.nextDetent = clock+.125;
          }
        }
      }
    }
    if (!aligned) ch.grip=false;
    if (!ch.grip) return;
    const speed=dt/(p.travel ?? .95);
    t += clamp(clamp(u,0,1)-t,-speed,speed);
  }
  const pass = t>=1-1e-6;
  if (pass && kind!=="wheel") ch.grip = kind==="pull";
  // One sample can straddle a complete revolution. Keep the excess.
  p.value = pass && i+1===count ? 1 : (i+(pass && kind!=="wheel" ? 1 : t))/count;
  ch.remaining = 1-p.value;
  if (kind==="balance") w.turn = i+Number(pass);
  if (pass && kind!=="polish" && kind!=="wheel") return p.cue ?? (kind==="type"?"tool:stamp":"tool:lever");
  if (selectCue) return selectCue;
  if (kind==="wheel" || kind==="polish") {
    const step = Math.floor(p.value*count*4+1e-6);
    if (step <= (ch.sounded ?? Math.floor(start*4+1e-6))) return;
    ch.sounded=step;
    if (kind==="polish") return pass ? "tool:foil" : "tool:polish";
    return ch.remaining ? p.travelCue ?? "tool:gear" : p.cue ?? "tool:lever";
  }
}

// Exit ring's outer radius (marker RingGeometry 1.05-1.14 m).
export const EXIT_ZONE = 1.14;
export const PROMPT_RADIUS = 3.8;
export const TRANSMIT_RADIUS = 3;
export const FLOOR_GAP = 2;
export const CHANNEL_DRIFT = 0.65;
export const CHANNEL_SOUND_GAP = 1;
export const EXTRACT_SECONDS = Object.freeze({
  free: 4, repair: 4, powered: 6, radio: 10, fuel: 6,
});
export const PREP_VERBS = Object.freeze({
  repair: contentText("prep.repair"),
  powered: contentText("prep.powered"),
  radio: contentText("prep.radio"),
  fuel: contentText("prep.fuel"),
});
// Radio noise (transmit, radio alarm, radio extraction): one radius.
export const RADIO_ALARM = 65;
export const TRANSMIT = Object.freeze({ title: contentText("mission.transmitTitle"), seconds: 8, sound: RADIO_ALARM });
export const MISSION_TEXT = Object.freeze({
  primary: contentText("mission.primary"),
  fieldGoal: contentText("mission.fieldGoal"),
  padLocked: contentText("mission.padLocked"),
  shuttle: contentText("mission.shuttle"),
  portal: contentText("mission.portal"),
  boarding: contentText("mission.boarding"),
  explore: contentText("mission.explore"),
  acquired: contentText("mission.acquired"),
  transmit: contentText("mission.transmit"),
  recover: contentText("mission.recover"),
  deliver: contentText("mission.deliver"),
});

export function exitReady(exit, upgrades, raid) {
  return exit.type === "free" || (exit.type === "repair" && upgrades[exit.upgrade]) || !!raid?.exitStates[exit.id];
}
export function exitRequirement(exit, upgrades, count) {
  if (exit.type === "radio")
    return upgrades.medicalRadio || upgrades.radio ? "" : contentText("mission.radioRequired");
  const cost = exit.requires || {};
  const missing = Object.entries(cost).filter(([k, n]) => count(k) < n);
  return missing.length
    ? missing.map(([k, n]) => `${ITEMS[k]?.name || k} ${count(k)}/${n}`).join(" · ")
    : "";
}
export function extractSeconds(type) {
  return EXTRACT_SECONDS[type] || 4;
}
export function extractTitle(exit) {
  return exit.name.endsWith("귀환") ? exit.name : contentText("mission.return", { name: exit.name });
}
export function extractSound(type) {
  return type === "radio" ? RADIO_ALARM : type === "powered" || type === "fuel" ? 40 : 0;
}
export function prepSeconds(type) {
  return type === "repair" ? 4 : 3;
}
export function prepSound(type) {
  return type === "repair" ? 25 : type === "radio" ? 55 : 18;
}
export function exitPrompt(keyLabel, name, need) {
  return contentText("mission.exitPrompt", { key: keyLabel, name, need: need || contentText("mission.prepare") });
}
