import { PAIL, CAST, FISH, FIGHT, RUN, fishRun, fishRushAge } from "../../content/anim/fishing.js";
import { clamp, angleDelta } from "../../engine/lib/math/scalar.js";
import { random } from "./context.js";
import { playerSound } from "./audio-events.js";

// Do the cheap river-index queries first. Only trace a real cast, never
// ask the pathfinder for a substitute spot or move the player to the water.
const BEARINGS = [0, .44, -.44, .88, -.88, 1.32, -1.32];
export function fishingSpot(mode) {
  const { player: p, combat: c, query, input } = mode;
  const water = query.space?.waterAt;
  if (!water?.surfaceAt || p.rolling || p.forced || p.downed || p.extracted || c.grenades?.held ||
      c.melee?.strike || c.box?.worn || c.vitals?.treatment || input.uiBlocked || input.callHeld ||
      p.aiming || input.buttons?.size || mode.mission.works?.some(w => w.cargo?.loads[mode.playerIndex ?? 0])) return;
  const { x, y, z } = p.position, heading = input.camera ? input.camera.yaw + Math.PI : p.yaw;
  const old = mode.bank;
  if (old && old.until > mode.elapsed && old.water === water) {
    if (old.x === x && old.z === z && old.y === y && old.heading === heading) return old.spot;
    // Away from shore sample once per short step. Always resolve an actual
    // interaction at the current feet and aim, including a turn in place.
    if (!old.spot && !input.isDown("KeyF") && Math.abs(heading-old.heading)<.12 &&
        (x-old.x)**2 + (z-old.z)**2 < .32 && Math.abs(y-old.y)<.25) return;
  }
  const bank = mode.bank ||= {};
  bank.x = x; bank.y = y; bank.z = z; bank.water = water;
  bank.heading = heading; bank.until = mode.elapsed + .11; bank.spot = null;
  const here = water.surfaceAt(x,z);
  if (here != null && y < here - .06) return;
  for (const offset of BEARINGS) {
    const yaw = heading + offset, dx = Math.sin(yaw), dz = Math.cos(yaw);
    for (let d = 3.65; d >= 2.4; d -= 1.15) {
      const tx = x + dx*d, tz = z + dz*d, level = water.surfaceAt(tx,tz,.21);
      if (level == null || y < level - .06 || y > level + 1.65 ||
          water.surfaceAt(x + dx*(d-.4),z + dz*(d-.4),.065) == null || query.floorAt(tx,tz).surface) continue;
      if (mode.ai.sight.trace({ x, y: y+1, z }, { x:tx, y:level+.12, z:tz }, { vision:false })) continue;
      return bank.spot = { yaw, d, level, x:x+dx*1.3, y:y-.14, z:z+dz*1.3 };
    }
  }
}

// Keep the shore, chair and bag fixed. The player can look about freely.
// Only change the destination when the cursor sweeps over open water.
function selectWater(mode, f) {
  const { camera } = mode.input;
  if (!camera) return;
  const yaw = camera.yaw+Math.PI, pitch = camera.elevation ?? .22;
  const {x,y,z} = mode.player.position, {query} = mode;
  // Cast along the centre of the view, not through the angler’s head.
  // The right axis works from either shoulder, also on a guest's frame.
  const m = mode.input.frame?.world?.elements;
  const side = m ? clamp((x-m[12])*m[0]+(z-m[14])*m[2],-1.18,1.18) : 0;
  const bank = mode.bank ||= {};
  if (bank.lastYaw === yaw && bank.pitch === pitch && Math.abs(side-bank.side)<.015) return;
  bank.lastYaw = yaw;
  bank.pitch = pitch;
  bank.side = side;
  const turn = angleDelta(f.yaw, yaw);
  if (Math.abs(turn)>1.51) return;
  const water = query.space.waterAt;
  const want = clamp(7.38-pitch*13.6,CAST.near,CAST.far);
  // Search outwards in alternating steps. Test each limit once, including
  // the last short strip of a narrow pool.
  for (let i=0; i<29; i++) {
    const offset = Math.ceil(i/2)*(i%2 ? -.48 : .48);
    if (i>0 && (offset<0 ? want+offset+.48<=CAST.near : want+offset-.48>=CAST.far)) continue;
    const d = clamp(want+offset,CAST.near,CAST.far), aim = Math.asin(side/d);
    if (Math.abs(turn+aim)>1.07) continue;
    const dx = Math.sin(yaw+aim), dz = Math.cos(yaw+aim);
    const tx = x+dx*d, tz = z+dz*d, level = water.surfaceAt(tx,tz,.22);
    if (level == null || y < level-.06 || y > level+1.65 ||
        water.surfaceAt(tx-.46*dx,tz-.46*dz,.08) == null || query.floorAt(tx,tz).surface) continue;
    if (mode.ai.sight.trace({x,y:y+1,z},{x:tx,y:level+.12,z:tz},{vision:false})) return;
    f.turn = turn+aim;
    f.d = d;
    f.level = level;
    return;
  }
}

function prepare(f) {
  f.cast = -.001;
  f.hook = f.pull = -1;
  f.wound = f.stress = f.wind = f.spin = 0;
  f.lastTap = -1;
  f.caught = f.flee = false;
  f.kind = Math.floor(random()*FISH.length);
  f.tempo = f.direction = 1;
  f.nips = 0;
  f.gap = .65;
  f.arrive = f.bite = f.splash = 0;
}

// The first visitor can investigate without swallowing. Let it leave in
// full view and send a different fish, without making the player recast.
function approach(f, first) {
  const offset = Math.hypot(f.d*Math.sin(f.turn),f.d*Math.cos(f.turn)-f.shoal);
  const close = first && offset < 1.24;
  if (!first) f.kind = (f.kind+1+Math.floor(random()*2))%FISH.length;
  f.flee = first && random() < (close ? .13 : .43);
  f.nips = Math.floor(random()*(f.flee ? 3 : 4));
  f.gap = .42+.49*random();
  f.tempo = .89+.29*random();
  f.direction = random()<.5 ? -1 : 1;
  f.arrive = first ? f.splash : f.cast;
  const inspect = close ? 1.03+random()*1.65 : 1.65+random()*2.8;
  f.bite = f.arrive + inspect + f.nips*f.gap;
}

function reel(f, pressed, dt, sound) {
  const { drag, turns } = FIGHT[f.kind];
  const age = f.cast-f.hook, rush = fishRushAge(f,fishRun(f));
  const resisting = rush>=0 && rush<RUN.pull;
  if (resisting && rush<dt) sound("fish:run", f.d-.19);
  f.stress = Math.max(0,f.stress-dt*RUN.recover);
  if (pressed && age>.14 && f.cast-f.lastTap>=RUN.cadence) {
    f.lastTap = f.cast;
    f.stress += resisting ? .59 : drag;
    if (!resisting) f.wound++;
    if (f.stress<1) sound(resisting ? "fish:drag" : "fish:wind");
  }
  f.wind = Math.max(0,1-(f.cast-f.lastTap)/.22);
  f.spin += (f.wound-f.spin)*(1-Math.exp(-18*dt));
  if (f.stress>=1 || age>=RUN.timeout || f.spin>turns-.1) {
    f.pull = f.cast;
    f.caught = f.stress<1 && f.wound>=turns;
    if (!f.caught) sound("fish:snap");
  }
}

const walking = input => input.isDown("KeyW","KeyA","KeyS","KeyD","ArrowLeft","ArrowRight","ArrowUp","ArrowDown");

export function beginFishing(mode, spot) {
  const { player, combat } = mode;
  // Let go of the previous stride as the chair opens. Fresh movement
  // still cancels the action immediately, including during the cast.
  mode.fishingApproach = walking(mode.input);
  const { yaw, d, level } = spot;
  // Fit once when the chair opens. A dry seat doesn't guarantee that the
  // case beside it is on dry land. Send the same choice with the cast.
  const { x, z } = player.position, s = Math.sin(yaw), c = Math.cos(yaw);
  const water = mode.query.space.waterAt;
  const dry = (u,v) => water.surfaceAt(x+c*u+s*v,z-s*u+c*v,-.035) == null;
  const clear = (u,v) => dry(u-.17,v-.2) && dry(u+.17,v-.2) && dry(u-.17,v+.2) && dry(u+.17,v+.2);
  let kit = 0;
  for (;kit<PAIL.layouts.length-1;kit++) {
    const a = PAIL.layouts[kit];
    if (clear(a.boxX,a.boxZ) && clear(a.x,a.z)) break;
  }
  const f = player.fishing = { yaw, d, level, kit, age:0, hp:combat.vitals.health };
  f.turn = 0;
  f.shoal = d;
  f.shoalLevel = level;
  prepare(f);
  if (mode.bank) mode.bank.lastYaw = null;
  player.operating = true;
  player.crouched = player.sprinting = player.sprintToggle = false;
  player.character.aim(yaw);
  combat.emoteAt = null;
  combat.active?.runtime?.cancelReload();
  combat.offhand?.runtime?.cancelReload();
  combat.fireBuffer.clear();
  combat.altFireBuffer.clear();
}

export function tickFishing(mode, dt) {
  const { player, combat, input } = mode, f = player.fishing;
  const moving = walking(input);
  if (!moving) mode.fishingApproach = false;
  const pull = input.active && !input.uiBlocked && (input.consume("KeyF") ||
    input.singleFire || input.clicks.some(click => click.button===0));
  if (!mode.canAct || player.forced || player.downed || player.vehicle || player.extracted ||
      combat.vitals.health < f.hp || input.callHeld || mode.mission.channel ||
      (moving && (!mode.fishingApproach || f.age >= CAST.open)) ||
      input.isDown("KeyX","Space","KeyV","KeyC","KeyG","KeyQ","KeyR","Digit0","Digit1","Digit2","Digit3","Digit4")) {
    if (f.age>.56 && mode.canAct && !player.forced && !player.vehicle && combat.vitals.health >= f.hp &&
        (moving || input.isDown("KeyX"))) playerSound(player,"cue","fish:pack",{ at:player.position });
    player.fishing = null;
    return;
  }
  f.hp = combat.vitals.health;
  // The rod stays with its owner. Others hear the float across the water.
  const sound = (name, reach, side = 0, height = f.level) => {
    const p = player.position;
    if (reach == null) return playerSound(player, "cue", name, { at: p });
    const angle = name==="fish:pail" ? f.yaw : f.yaw+f.turn;
    const s = Math.sin(angle), c = Math.cos(angle);
    playerSound(player, "cue", name, { at: { x: p.x+s*reach+c*side, y: height, z: p.z+c*reach-s*side } });
  };
  const crossed = (t, edge) => t >= edge && t - dt < edge;
  f.age += dt;
  if (crossed(f.age,.088)) sound("fish:poof");
  if (crossed(f.age,.26)) sound("fish:chair");
  if (crossed(f.age,.353)) sound("fish:bucket");
  if (crossed(f.age,.475)) sound("fish:box");
  if (crossed(f.age,.63)) sound("fish:sit");
  if (f.cast<0) {
    selectWater(mode,f);
    f.cast = Math.min(-.001, f.age-CAST.open);
    if (pull && f.age>.43) f.ready = true;
    if (f.age<CAST.open || !f.ready) return;
    f.ready = false;
    f.cast = 0;
    f.splash = CAST.release+.34+.096*Math.sqrt(f.d-2.12);
    approach(f,true);
  }
  const t = f.cast += dt;
  if (f.pull >= 0) {
    const reel = t - f.pull;
    if (f.caught) {
      if (crossed(reel,CAST.breach)) sound("fish:breach", f.d-.24);
      if (crossed(reel,CAST.show)) sound("fish:catch");
      if (crossed(reel,CAST.toss+.38)) {
        const { x, z } = PAIL.layouts[f.kit];
        sound("fish:pail", z, x, player.position.y+PAIL.rim);
      }
    }
    const over = !f.caught && f.hook>=0;
    if (over) {
      if (crossed(reel,CAST.impact)) sound("fish:flop");
      if (crossed(reel,CAST.seat)) sound("fish:box");
      if (crossed(reel,CAST.pole)) sound("fish:heel");
      if (crossed(reel,1.056)) sound("fish:drop");
      if (crossed(reel,1.398)) sound("fish:chair");
      if (crossed(reel,2.029)) sound("fish:spring");
      if (crossed(reel,2.377)) sound("fish:sit");
    }
    if (reel > (f.caught ? CAST.recast : over ? CAST.right : CAST.retry)) prepare(f);
    return;
  }
  if (f.hook >= 0) {
    reel(f,pull,dt,sound);
    return;
  }
  if (crossed(t,.14)) sound("fish:flex");
  if (crossed(t,CAST.release-.047)) sound("fish:cast");
  if (crossed(t,f.splash)) sound("fish:plop",f.d);
  if (t < f.splash) return;
  for (let i=1; i<=f.nips; i++) if (crossed(t,f.bite-i*f.gap)) sound("fish:tap",f.d);
  if (f.flee && !pull) {
    if (t>=f.bite+.87) approach(f,false);
    return;
  }
  if (!f.flee && crossed(t,f.bite)) sound("fish:splash",f.d);
  if (pull && !f.flee && t>=f.bite && t<f.bite+CAST.window) {
    f.hook = t;
    sound("fish:reel");
  } else if (pull || t>=f.bite+CAST.window) {
    f.pull = t;
    sound("fish:slip");
  }
}

export function fishingPrompt(f) {
  if (f.cast<0) return f.age<.64 ? "" : "마우스 조준 · 좌클릭 / {interact} 던지기";
  if (f.pull<0 && f.hook>=0) {
    const rush = fishRushAge(f,fishRun(f));
    return rush>=-RUN.warn && rush<RUN.pull || f.stress>.76
      ? "잠깐 힘 빼기" : "좌클릭 / {interact} 연타";
  }
  if (f.pull<0) return f.cast<f.splash ? "" : "좌클릭 / {interact} 챔질";
  if (!f.caught) return f.hook>=0 ? "" : "앗, 놓쳤다!";
  return f.cast-f.pull>=CAST.show ? FISH[f.kind]+"!" : "";
}
