import { copyHitPose } from "../../rules/simulation/hit-pose.js";
import { actorFrame } from "../game/actor-snapshot.js";
import * as THREE from "three";
import { angleDelta } from "../../engine/lib/math/scalar.js";
import { occupiedSeat, vehicleSeatPoint } from "../../rules/game/vehicle-drive.js";
import { copyPoseMotion } from "./actor-animator.js";
import { createCourier } from "./courier.js";
import { PLAYER_APPEARANCE } from "./appearances.js";
import { createFishingView } from "./fishing-view.js";
import { DodgeRollView } from "./dodge-roll-view.js";

export class PlayerView {
  // floor(x, z): the world ground's height, for the feet (optional).
  // appearance: the player record (appearances.js; a game's own, playerAppearance).
  constructor(render, floor = null, appearance = PLAYER_APPEARANCE, thirdPerson = false) {
    this.render = render;
    this.bodyProfile = appearance.bodyProfile;
    this.model = createCourier({
      optimize: true,
      mergeVisuals: false, // The reveal pass reads the player's original parts.
      appearanceFactory: appearance.appearanceFactory,
      appearanceContext: { player: true }, thirdPerson,
      bodyProfile: appearance.bodyProfile,
    });
    if (floor) this.model.setFloor(floor);
    this.root = this.model.root;
    this.root.name = "Player";
    render.movingRoots?.add(this.root);
    this.raycaster = new THREE.Raycaster();
    this.mouse = new THREE.Vector2();
    this.rider = { seat: null, x: 0, y: 0, z: 0, gun: null, grips: null, swing: 0, yaw: 0,
      headScale: new THREE.Vector3() };
    if (thirdPerson) this.angler = createFishingView(this.root, floor);
    this.seated = {};
    this.mounted = { rider: this.rider };
  }
  bind(player) {
    // Compatibility contacts belong to the view; rule state remains on player.

    player.model = this.model;
    player.root = this.root;
    this.player = player;
    this.model.transform = player.motion.transform;
    this.model.rig.pose = copyHitPose(player.pose);
    this.model.hitPose = player.hitPose;
  }
  mirrorYaw(yaw, writeState = true) {
    if (writeState) this.player.motion.transform.rotation.y = yaw;
    if (!this.turn) this.root.rotation.y = yaw;
  }
  // turn ({ time, aimTime } s, unset: at once): the shown body eases to the
  // rules' yaw, a critically damped spring (Unity's SmoothDampAngle, the
  // time its smoothTime: aimTime while she faces the camera's way; the
  // third-person rig sets it, content/camera/tps.js turn).
  // Shots, strikes and throws go by the rules' yaw; only the picture takes the time.
  sync(dt = 0) {
    this.items?.syncItems(this);
    // Solo sync can follow pose in the same frame. Leave the planted
    // shoulders where the two-hand solve placed them until release.
    if (this.handwheel && !this.handwheel.mobile && this.turning?.handwheel && !this.player.dead && !this.player.vehicle) return;
    const { position, rotation } = actorFrame(this.player).transform;
    this.mirror(position);
    // Shed the reach offset over a short step back. The rule position and
    // weapons are available immediately, including on an interrupted job.
    const reach = this.turning;
    if (reach?.release > 0) {
      reach.release = this.player.dead || this.player.rolling || this.player.vehicle ? 0 : Math.max(0, reach.release - dt/.21);
      const t = reach.release * reach.release * (3 - 2 * reach.release);
      this.root.position.x += reach.dx * t;
      this.root.position.z += reach.dz * t;
    }
    // The body put somewhere since the last step (a return to a checkpoint, a tool): no turn carried on.
    if (this.root.rotation.y !== this.shownYaw) this.turnRate = 0;
    // Facing the camera's way she turns with it (the camera's own turn is
    // hers at once: the gun stays on the crosshair); the spring only takes
    // up the turn she began with (engaging from another way).
    const facing = Boolean(this.player.facingCamera), with_ = facing && this.facedYaw !== undefined ? angleDelta(this.facedYaw, rotation.y) : 0;
    this.facedYaw = facing ? rotation.y : undefined;
    const shown = this.root.rotation.y + with_, turn = angleDelta(shown, rotation.y);
    let yaw = rotation.y;
    const time = this.turn && (facing ? this.turn.aimTime : this.turn.time);
    if (!time || this.player.rolling) this.turnRate = 0; // A roll tumbles about the shown body: at once.
    else if (!(dt > 0)) yaw = shown;
    else {
      const omega = 2 / time, x = omega * dt, decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x),
        rate = this.turnRate || 0, step = (rate - omega * turn) * dt, left = (step - turn) * decay;
      this.turnRate = (rate - omega * step) * decay;
      // Past the goal (a long frame): there, stopped.
      if (left * -turn < 0) { this.turnRate = 0; } else yaw = shown + turn + left;
    }
    this.root.rotation.set(rotation.x, yaw, this.model.ragdolled() ? 0 : rotation.z);
    this.shownYaw = yaw;
    if (!this.player.fishing || this.player.dead) this.stopFishing(dt);
  }
  hide(hidden) {
    // Boarding a pod hides and reuses the fallen model. The solo game
    // suspends normal movement sync while the player is out.
    if (hidden && this.root.visible && this.model.ragdolled()) this.model.resetSpawn(actorFrame(this.player).transform);
    this.root.visible = !hidden;
  }
  mirror(position) { this.root.position.set(position.x, position.y, position.z); }
  roll(player) { return new DodgeRollView(player); }
  aimRay(pointer) {
    const { origin: p, direction: d } = this.render.worldUI.ray(pointer.x, pointer.y, this.raycaster.ray);
    return { x: p.x, y: p.y, z: p.z, dx: d.x, dy: d.y, dz: d.z };
  }
  stopFishing(dt = 0) {
    if (!this.angler?.group.visible) return;
    const p=this.player;
    this.angler.putAway(dt, !p || p.dead || p.vehicle || p.rolling || p.forced || p.extracted);
    if (!this.angler.group.visible) this.model.rig.torso.visible = true;
  }
  pose(name, phase, motion) {
    // The delivery slot supplies this pose, including the cloth simulation.
    if (this.diving && this.player.dead) return;
    const seat = !this.player?.dead && occupiedSeat(this.player);
    const r = this.rider;
    // Both pairs of grips move with the chassis. Solve them only once,
    // after the vehicle rig has applied the latest steering and suspension.
    if (r.gun && seat !== r.seat) {
      if (r.seat.steering) {
        this.root.scale.setScalar(1);
        this.model.headBone()?.scale.copy(r.headScale);
      }
      this.model.rig.torso.visible = true;
      r.seat = r.gun = r.grips = null;
      r.swing = 0;
    }
    if (this.angler && this.player?.fishing && !seat && !this.player.dead) {
      this.model.rig.torso.visible = false;
      this.model.setPose("idle",0,this.angler.pose(this.player.fishing));
      return;
    }
    if (this.angler?.group.visible) {
      this.stopFishing();
      const rising = this.angler.rise(!this.player || this.player.aiming || this.player.mounting || this.handwheel ||
        motion?.action || motion?.walking || motion?.gunPose?.shot < .28 || name !== "idle" && name !== "ready");
      this.model.rig.torso.visible = !rising;
      if (rising) {
        this.model.setPose("idle",0,rising);
        return;
      }
    }
    if (!this.player?.dead && (this.player?.mounting || this.player?.vehicle?.spec.rider?.palm)) return;
    if (this.palmRide) {
      if (this.palmRide.closed && !this.player.dead) this.root.visible = true;
      this.model.rig.torso.visible = true;
      this.palmRide = null;
    }
    if (seat?.role === "gunner" || seat?.steering) return;
    if (this.packing) { this.model.rig.torso.visible=true; this.packing=false; }
    const crank = this.handwheel;
    if (crank && !seat && !this.player?.dead) {
      const { gun, weight, stance } = crank, root = this.root;
      if (crank.part) {
        gun.position.copy(crank.part.position);
        gun.updateMatrix();
      }
      gun.updateWorldMatrix(true, false, true);
      const centre = gun.matrixWorld.elements;
      const position = actorFrame(this.player).transform.position;
      if (stance) {
        // A handoff moves the load past the operator instead of turning
        // the whole body with the item as it leaves the hands.
        root.position.x = stance.x;
        root.position.z = stance.z;
        root.rotation.y = stance.yaw;
      } else {
        const angle = crank.angle ?? 0, back = .47 - crank.grips[0][2] + (crank.clearance ?? 0);
        // The hands sweep the full width of the pad. The planted body only sways.
        const sway = crank.anchorX == null ? centre[12] : THREE.MathUtils.lerp(crank.anchorX, centre[12], .62);
        root.position.x = THREE.MathUtils.lerp(position.x, sway + back*Math.sin(angle), weight);
        root.position.z = THREE.MathUtils.lerp(position.z, centre[14] + back*Math.cos(angle), weight);
        const yaw = this.shownYaw ?? root.rotation.y;
        root.rotation.y = yaw + weight * angleDelta(yaw, Math.PI + angle);
      }
      this.model.rig.torso.visible = false;
      this.turning ||= {};
      this.turning.handwheel = crank;
      this.turning.dx = root.position.x - position.x;
      this.turning.dz = root.position.z - position.z;
      this.turning.release = 1;
      if (crank.mobile) {
        const run=copyPoseMotion(this.packed ||= {},motion);
        run.parcel=true;
        run.handwheel=crank;
        this.model.setPose(name,phase,run);
      } else this.model.setPose("idle", 0, this.turning);
      return;
    }
    if (this.turning?.handwheel) {
      this.turning.handwheel = null;
      this.model.rig.torso.visible = true;
    }
    if (seat && seat.role !== "driver") {
      r.seat = seat;
      const car = this.player.vehicle, v = car.displayPose ?? car;
      const angle = v.yaw - this.root.rotation.y, c = Math.cos(angle), s = Math.sin(angle);
      // Outward normal of the door or deck, in the aiming body's frame.
      if (seat.role === "window") {
        r.x = Math.sign(seat.at[0]) * c; r.y = 0; r.z = -Math.sign(seat.at[0]) * s;
      } else {
        const bank = v.roll || 0, slope = v.pitch || 0;
        const x = -Math.sin(bank), z = Math.sin(slope) * Math.cos(bank);
        r.x = c * x + s * z; r.y = Math.cos(slope) * Math.cos(bank); r.z = c * z - s * x;
      }
      motion = copyPoseMotion(this.seated, motion);
      motion.rider = r;
      motion.walking = false;
    }
    if (this.parcel && !this.player.facingCamera && !seat && !this.bite && !this.player.dead && !this.player.rolling &&
        !motion.action && !motion.handItem && !motion.gunPose?.ads && !(motion.gunPose?.shot < .4)) {
      // Keep the normal lower-body pose and free arm. Firing, aiming or
      // rolling immediately takes the right hand back from the bag.
      motion=copyPoseMotion(this.packed ||= {},motion);
      this.packing=motion.parcel=true;
      this.model.rig.torso.visible=false;
      motion.handwheel=this.parcel;
      this.parcel.gun.updateWorldMatrix(true,false,true);
    }
    if (this.bite && (!motion.action || motion.action === "useItem")) {
      motion = copyPoseMotion(this.eating ||= {}, motion);
      motion.bitePhase = this.bitePhase;
    }
    this.model.setPose(name, phase, motion);
  }
  // After animateVehicles: anchor to the same interpolated vehicle as its
  // wheels and turret. The gun's yaw pivot also carries the bed's shake.
  seatRider(seat, rig, dt) {
    const car = this.player.vehicle, v = car.displayPose ?? car;
    const mount = seat.role === "gunner" && rig?.sentry, wheel = seat.steering && rig?.steering;
    const root = this.root, r = this.rider;
    if (wheel) {
      if (r.seat !== seat) {
        // Keep the ears and hair inside the raked side glass without
        // shortening the arms that have to reach the wheel.
        const head = this.model.headBone();
        if (head) {
          r.headScale.copy(head.scale);
          head.scale.multiplyScalar(wheel.userData.headScale ?? 1);
        }
      }
      r.gun = wheel;
      r.grips = wheel.userData.grips;
      r.swing = wheel.rotation.z;
      wheel.updateWorldMatrix(true, false, true);
      root.position.fromArray(wheel.userData.driver).applyMatrix4(rig.body.matrixWorld);
      root.quaternion.setFromRotationMatrix(rig.body.matrixWorld);
      root.scale.setScalar(wheel.userData.driverScale ?? 1);
    } else if (mount?.aimPivot && mount.elevationPivot && car.spec.sentry.model.grips) {
      const pivot = mount.aimPivot, at = car.spec.sentry.at;
      const yaw = pivot.rotation.y;
      const turn = r.gun === mount.elevationPivot && dt > 0 ? angleDelta(r.yaw, yaw) / dt : 0;
      r.swing += (Math.tanh(turn * .26) - r.swing) * (1 - Math.exp(-dt * 13));
      r.yaw = yaw;
      r.grips = car.spec.sentry.model.grips;
      r.gun = mount.elevationPivot;
      r.gun.updateWorldMatrix(true, false, true);
      root.position.set(seat.at[0] - at[0], seat.at[1] - at[1], seat.at[2] - at[2]).applyMatrix4(pivot.matrixWorld);
      root.quaternion.setFromRotationMatrix(pivot.matrixWorld);
    } else {
      vehicleSeatPoint(v, seat, root.position);
      return;
    }
    r.seat = seat;
    // The third-person skin is a sibling of the handheld weapon mount.
    this.model.rig.torso.visible = false;
    this.model.setPose("ready", 0, this.mounted);
  }
  dispose() {
    this.render.movingRoots?.delete(this.root);
    this.angler?.dispose();
    this.model.dispose();
  }
}
