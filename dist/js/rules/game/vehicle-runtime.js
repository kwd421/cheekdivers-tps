import { driveVehicle, coastVehicle, tickVehicle, vehicleHp, occupiedSeat, personalGunSeat, vehicleSeatPoint, aimingIntoCab } from "./vehicle-drive.js";
import { seatName } from "./interaction-target.js";
import { rulesOf } from "../../content/games/rules-of.js";
import { readMoveCommand, facesSight } from "./move-command.js";
import { contentText } from "../../content/pack.js";
import { stepStamina } from "../simulation/player-stamina.js";
import { Vec3 } from "../../engine/lib/math/vec3.js";
import { vehicleBoardingMethods, SEATED_KEYS } from "./vehicle-boarding.js";
import { vehicleTouchMethods } from "./vehicle-touch.js";
import { vehicleNoiseMethods } from "./vehicle-noise.js";
import { publishVehicleEvents } from "./vehicle-events.js";
const riderPoint = new Vec3();

// The player and the vehicles (TraversalRuntime mixin): getting in and out
// (vehicle-boarding.js); at the wheel W/S/A/D drive, Space the handbrake,
// T the horn, and her own attacks wait; the box against characters
// (vehicle-touch.js); what the AI hears (vehicle-noise.js). Every vehicle
// ticks each frame, and what happened to them goes out as events
// (vehicle-events.js) by one path, publishVehicleEvents.
export const vehicleRuntimeMethods = {
  ...vehicleBoardingMethods,
  ...vehicleTouchMethods,
  ...vehicleNoiseMethods,
  seatRider() {
    const { player } = this, v = player.vehicle;
    if (v && player.vehicleSeat > 0) {
      const seat = occupiedSeat(player);
      const p = vehicleSeatPoint(v, seat, riderPoint);
      player.place(p.x, p.y, p.z);
      if (seat.role === "gunner") player.face(v.yaw + (v.aimYaw || 0));
      player.snapshot?.write(player);
      return;
    }
    if (!v?.restSeat || !v.spec.rider) return;
    const [x, y, z] = v.restSeat, c = Math.cos(v.yaw), s = Math.sin(v.yaw);
    Object.assign(this.player.motion.transform.position, {
      x: v.x + c * x + s * z, y: v.y + y - v.spec.rider.hip, z: v.z - s * x + c * z,
    });
    this.player.motion.transform.rotation.y = v.yaw;
    this.player.snapshot?.write(this.player);
  },
  ride(dt) {
    const { player, input } = this;
    player.sprinting = false;
    stepStamina(player, dt, false, player.loadWeight, player.carryLimit);
    for (const code of SEATED_KEYS) if (code !== "KeyR") input.consume(code);
    return 0;
  },
  drive(dt) {
    const { input, player } = this, v = this.driving;
    player.sprinting = false;
    stepStamina(player, dt, false, player.loadWeight, player.carryLimit);
    const yaw = input.camera?.yaw ?? v.yaw - Math.PI;
    const command = readMoveCommand(input, this.driveInput ||= {}, v.spec.walker ? yaw : 0);
    command.handbrake = input.isDown("Space");
    const horn = !v.spec.walker && input.isDown("KeyT") && !v.broken;
    if (v.spec.walker) {
      const heading = command.x || command.z ? Math.atan2(command.x, command.z) : null;
      const aim = facesSight(player, heading);
      if (heading != null || aim) this.combat.emoteAt = null;
      command.face = aim ? yaw + Math.PI : this.combat.emoteAt != null ? this.combat.emoteYaw : heading;
    }
    for (const code of SEATED_KEYS) input.consume(code);
    if (!v.spec.walker) input.cancelButtons?.();
    const moved = driveVehicle(v, command, dt);
    if (horn !== v.horn) v.events.push(horn ? "hornOn" : "hornOff");
    v.horn = horn;
    this.query.poseVehicle(v);
    this.touch(v, dt);
    this.vehicleNoise(v, dt);
    player.place(v.x, v.y, v.z);
    player.lastMovement = moved / Math.max(dt, 0.001);
    if (!player.deferAim) player.look(dt);
    return moved;
  },
  // Every vehicle's doors, starter and HP, driven or parked; a car that
  // breaks goes off once (spec.blast); one no one drives follows its body
  // (left under way it rolls on and hits who it meets, parked it holds
  // still); then the frame's events go out.
  tickVehicles(dt) {
    const vehicles = this.query.vehicles || [];
    for (const v of vehicles) {
      if (tickVehicle(v, dt) && v.spec.blast) {
        const { grenades } = v.lastDriver?.combat ?? this.combat;
        grenades.explode(new Vec3(v.x, v.y + v.spec.blast.height, v.z), v.spec.blast, { ignore: v.collider });
      }
      if (v.occupants[0] && !v.boarding[0]) continue;
      const was = v.speed, y = v.y, pitch = v.pitch, roll = v.roll;
      if (!coastVehicle(v, dt) && !was) {
        // A parked body can still settle on its springs.
        if (v.y !== y || v.pitch !== pitch || v.roll !== roll) this.query.poseVehicle(v);
        continue;
      }
      this.query.poseVehicle(v);
      this.touch(v, dt);
    }
    publishVehicleEvents(this.ai.audio, vehicles);
  },
  // The existing prompt line is private to each rider. Rebuild only on
  // arrival or when the occupied window blocks the line of fire.
  vehiclePrompt() {
    const player = this.player, v = player.vehicle;
    if (!v || v.spec.hp === undefined) return "";
    const key = v.spec.prompt;
    if (v.broken) return contentText(`${key}.broken`);
    const seat = occupiedSeat(player);
    if (!seat || !rulesOf(this.map).thirdPerson)
      return contentText(`${key}.hp`, { hp: Math.ceil(vehicleHp(v)), max: v.spec.hp });
    if (this.boarding) return "";
    const blocked = aimingIntoCab(player);
    if (seat !== this.promptSeat || blocked !== this.promptBlocked) {
      this.promptSeat = seat; this.promptBlocked = blocked;
      const fire = v.spec.walker ? " · 좌클릭 사격 · 우클릭 조준" : blocked ? " · 창밖을 향해 조준" : seat.role === "gunner" ? " · 우클릭 조준 · 좌클릭 포탑 사격" : personalGunSeat(player) ? " · 좌클릭 개인화기 사격" : "";
      this.seatHint = `${seatName(v, player.vehicleSeat)}${fire} · {interact} 하차`;
    }
    return this.seatHint;
  },
};
