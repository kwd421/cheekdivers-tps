import { PAIL, CAST, FISH } from "../../content/anim/fishing.js";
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

function cast(f, t) {
  f.cast = t;
  f.pull = -1;
  f.caught = false;
  f.kind = Math.floor(random() * FISH.length);
  f.nips = 1 + Math.floor(random() * 3);
  f.bite = CAST.splash + .95 + random() * .85 + f.nips * CAST.nibble;
}

const walking = input => input.isDown("KeyW","KeyA","KeyS","KeyD","ArrowLeft","ArrowRight","ArrowUp","ArrowDown");

export function beginFishing(mode, spot) {
  const { player, combat } = mode;
  // Let go of the previous stride as the chair opens. Fresh movement
  // still cancels the action immediately, including during the cast.
  mode.fishingApproach = walking(mode.input);
  const { yaw, d, level } = spot;
  const f = player.fishing = { yaw, d, level, age:0, hp:combat.vitals.health };
  cast(f, -CAST.open);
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
  const pull = input.active && !input.uiBlocked && input.consume("KeyF");
  if (!mode.canAct || player.forced || player.downed || player.vehicle || player.extracted ||
      combat.vitals.health < f.hp || input.callHeld || mode.mission.channel ||
      (moving && (!mode.fishingApproach || f.age >= CAST.open)) ||
      input.isDown("KeyX","Space","KeyV","KeyC","KeyG","KeyQ","KeyR","Digit0","Digit1","Digit2","Digit3","Digit4")) {
    player.fishing = null;
    return;
  }
  f.hp = combat.vitals.health;
  // The rod stays with its owner. Others hear the float across the water.
  const sound = (name, reach, side = 0, height = f.level) => {
    const p = player.position;
    if (reach == null) return playerSound(player, "cue", name, { at: p });
    const s = Math.sin(f.yaw), c = Math.cos(f.yaw);
    playerSound(player, "cue", name, { at: { x: p.x+s*reach+c*side, y: height, z: p.z+c*reach-s*side } });
  };
  const crossed = (t, edge) => t >= edge && t - dt < edge;
  f.age += dt;
  if (crossed(f.age,.26)) sound("fish:chair");
  if (crossed(f.age,.63)) sound("fish:sit");
  const t = f.cast += dt;
  if (f.pull >= 0) {
    const reel = t - f.pull;
    if (f.caught) {
      if (crossed(reel,CAST.breach)) sound("fish:breach", f.d-.24);
      if (crossed(reel,CAST.show)) sound("fish:catch");
      if (crossed(reel,CAST.toss+.38)) sound("fish:pail", PAIL.z, PAIL.x, player.position.y+PAIL.rim);
    }
    if (reel > (f.caught ? CAST.recast : CAST.retry)) cast(f,0);
    return;
  }
  if (crossed(t,CAST.release)) sound("fish:cast");
  if (crossed(t,CAST.splash)) sound("fish:plop", f.d);
  if (t < CAST.splash) return;
  for (let i=1; i<=f.nips; i++) if (crossed(t,f.bite-i*CAST.nibble)) sound("fish:tap", f.d);
  if (crossed(t,f.bite)) sound("fish:splash", f.d);
  if (pull || t >= f.bite + CAST.window) {
    f.pull = t;
    f.caught = pull && t >= f.bite && t < f.bite + CAST.window;
    sound(f.caught ? "fish:reel" : "fish:slip");
  }
}

export function fishingPrompt(f) {
  if (f.pull < 0) return f.cast < CAST.splash ? "이동 · 일어서기" : "{interact} · 챔질";
  if (!f.caught) return "앗, 놓쳤다!";
  return f.cast - f.pull >= CAST.show ? FISH[f.kind] + "!" : "";
}
