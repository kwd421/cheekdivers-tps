import { gameView } from "../simulation/view-events.js";
import { stepStamina } from "../simulation/player-stamina.js";
import { seatFree } from "./vehicle-drive.js";

const DOOR_HOLD = 0.1;
export const SEATED_KEYS = ["KeyT", "KeyG", "KeyV", "KeyR", "KeyC", "Space"];

// Reserve just the chosen seat until its door shuts. A delivery cannot
// stow a vehicle while any rider is still passing through it.
function reserve(mode, v, seat, out) {
  const door = v.doors.length ? (v.spec.seats ? v.spec.seats[seat].door : 0) : undefined;
  if (v.spec.rider?.palm && !v.broken) {
    mode.player.mounting = v;
    v.transfer = out ? -.001 : .001;
    if (v.spec.walker) {
      v.speed = 0;
      v.velocity = null;
      v.draw = v.hold = v.gestureTime = 0;
      v.pendingShot = 0;
      v.gesture = "";
    }
    v.events.push("bend");
  }
  v.boarding[seat] = mode.player;
  v.boardingPlayer ||= mode.player;
  mode.boarding = { v, seat, door, out, through: false };
}
function release(mode) {
  const { v, seat, door } = mode.boarding;
  if (mode.player.mounting === v) {
    v.transfer = 0;
    mode.player.mounting = null;
  }
  v.boarding[seat] = null;
  v.boardingPlayer = v.boarding.find(Boolean) ?? null;
  if (door != null) v.doorOpen[door] = 0;
  mode.boarding = null;
}
function start(v) {
  v.engineOn = true;
  v.starting = v.spec.start || 0;
  v.events.push("start");
}
function stop(v) {
  if (v.engineOn) v.events.push("stop");
  if (v.horn) v.events.push("hornOff");
  Object.assign(v, { braking: false, handbrake: false, horn: false, engineOn: false, starting: 0 });
}

export const vehicleBoardingMethods = {
  enterVehicle(v, seat = 0) {
    if (this.boarding || this.player.vehicle || v.broken || v.stowed || v.carried || !seatFree(v, seat)) return;
    this.player.cancelPath("vehicle");
    reserve(this, v, seat, false);
  },
  leaveVehicle() {
    const v = this.player.vehicle;
    if (!v || this.boarding) return;
    if (this.driving) {
      stop(v);
      this.touch(v);
    }
    reserve(this, v, this.player.vehicleSeat ?? 0, true);
  },
  board(dt) {
    const { input, player, boarding: b } = this, { v, door, seat } = b;
    for (const code of SEATED_KEYS) input.consume(code);
    input.cancelButtons?.();
    player.sprinting = false;
    stepStamina(player, dt, false, player.loadWeight, player.carryLimit);
    player.look(dt);
    if (this.driving) player.place(v.x, v.y, v.z);
    // Remain at the takeoff point until the hand closes. On exit the
    // cleared landing spot is authoritative as soon as she springs free.
    if (player.mounting === v && !v.broken) {
      const { contact, scoop, latch, lift, leap, launch, land } = v.spec.rider;
      const previous = Math.abs(v.transfer), time = previous + dt;
      v.transfer = b.out ? -time : time;
      if (b.out) {
        if (!b.through && time >= launch) {
          this.stepOut(v);
          b.through = true;
          v.events.push("spring");
        }
        if (previous < land && time >= land) v.events.push("land");
        if (time < leap) return 0;
      } else {
        if (previous < contact && time >= contact) v.events.push("palm");
        if (previous < scoop && time >= scoop) v.events.push("scoop");
        if (previous < latch && time >= latch) v.events.push("latch");
        if (time < lift) return 0;
      }
    }
    if (!b.through) {
      if (!b.out && v.broken) { release(this); return 0; }
      if (door != null && v.doors[door] < 1) {
        v.doorOpen[door] = DOOR_HOLD;
        return 0;
      }
      b.through = true;
      if (door != null) v.doorOpen[door] = 0;
      b.out ? this.stepOut(v) : this.stepIn(v, seat);
      if (b.out && this.runOver(v, player)) { release(this); return 0; }
    }
    if (door != null && v.doors[door] > 0) return 0;
    if (door != null && !v.broken && !v.events.includes("shut")) v.events.push("shut");
    release(this);
    if (!b.out && seat === 0 && !v.broken && !v.spec.walker) start(v);
    return 0;
  },
  stepIn(v, seat = 0) {
    const { player, combat } = this;
    if (combat?.grenades?.held) combat.grenades.cancel();
    combat?.fireBuffer?.clear();
    combat?.altFireBuffer?.clear();
    player.vehicle = v;
    player.vehicleSeat = seat;
    v.occupants[seat] = player;
    this.driving = seat === 0 ? v : null;
    if (this.driving) v.lastDriver = player;
    player.damageBody = v.collider;
    player.sprinting = false;
    player.lastMovement = 0;
    if (this.driving) player.place(v.x, v.y, v.z);
    else this.seatRider();
    gameView(this, "game.hide", seat === 0 && !v.spec.rider && !v.spec.seats?.[0]?.steering);
    v.occupied = true;
    v.collider.occludes = false;
    this.query.movingRevision++;
  },
  stepOut(v) {
    const { player } = this, i = player.vehicleSeat ?? 0, seat = v.spec.seats?.[i];
    const door = seat ? seat.door : 0;
    // Clear the swing of the adjacent panel too when the whole squad gets out.
    const gap = door != null && v.doors.length ? 1.3 : .6;
    const side = seat?.exit ? seat.exit[0] : seat?.rear ? seat.entry[0] : (seat?.entry[0] < 0 ? -1 : 1) * (v.spec.w / 2 + gap);
    const ahead = seat?.exit ? seat.exit[1] : seat?.rear ? -v.spec.d / 2 - .6 : door == null ? seat.entry[2] : v.spec.doors?.[door]?.exitZ ?? 0;
    const c = Math.cos(v.yaw), s = Math.sin(v.yaw);
    const spot = this.query.findStandable(v.x + c * side + s * ahead, v.z - s * side + c * ahead, 0.46);
    this.driving = player.vehicle = null;
    player.vehicleSeat = -1;
    player.damageBody = null;
    v.occupants[i] = null;
    v.occupied = v.occupants.some(Boolean);
    if (!v.occupied) delete v.collider.occludes;
    this.query.movingRevision++;
    player.place(spot.x, spot.y, spot.z);
    gameView(this, "game.hide", false);
  },
  releaseVehicle() {
    if (this.driving) stop(this.driving);
    if (this.player.vehicle) this.stepOut(this.player.vehicle);
    if (this.boarding) release(this);
  },
};
