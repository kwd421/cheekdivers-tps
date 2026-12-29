import { partsSignature } from "./weapon-mods.js";
import { canUsePersonalGun, occupiedSeat } from "../game/vehicle-drive.js";
const ROLL_RETURN = 10, RECOIL_DEAD_ZONE = 0.3;
export function updateAimInput(dt, cameraController = null) {
    const { player, input } = this.combat;
    const active = canUsePersonalGun(player) ? this.combat.active : null;
    // A mounted trigger keeps its own kick across shots, with the handheld gun stowed.
    const mounted = occupiedSeat(player)?.role === "gunner";
    const identity = active ? active.instance.id + ":" + partsSignature(active.instance) : mounted ? "gunner" : null;
    if (this.activeIdentity !== identity) {
      this.activeIdentity = identity;
      this.reset();
    }
    if (!input.active || !input.pointer.inside || input.uiBlocked ||
        !identity || player.inventoryOpen || (player.rolling && !player.proneFire) || player.dead) this.reset();
    this.aiming = Boolean(
      input.active &&
        input.buttons.has(2) &&
        !this.combat.grenadeInputLock &&
        !this.combat.box?.worn &&
        // With a grenade in hand the right button aims the throw.
        !this.combat.grenades?.held &&
        // Akimbo fires from the hip; right click is the second pistol.
        (mounted || !this.combat.offhand) &&
        !input.uiBlocked &&
        (active || mounted) &&
        !player.inventoryOpen &&
        (!player.rolling || player.proneFire) &&
        !player.dead,
    );
    player.aiming = this.aiming;
    const mapped = active?.runtime.rules.handling;
    if (mapped) {
      active.runtime.updateHandling(dt, this.aiming);
      this.ads = active.runtime.handling.ads;
    } else this.ads +=
        ((this.aiming ? 1 : 0) - this.ads) *
        (1 - Math.exp(-dt * 12 * this.profile.aimSpeed));
    // Recovery ignores mouse drift under RECOIL_DEAD_ZONE metres of ground.
    this.recoil.quietDeadZone = RECOIL_DEAD_ZONE * this.combat.frameInput.height * this.combat.frameInput.cameraZoom /
      Math.max(0.001, this.combat.frameInput.viewSize);
    // A game with its kick in angles, with the locked third-person camera
    // (rules angleRecoil): the gun's lead offsets the crosshair, and the
    // camera's easing turn this frame moves the pointer, which the camera
    // turns by (view/game/tps-camera.js look()).
    const frame = this.combat.frameInput;
    this.anglesKick = Boolean(this.profile.angle && input.locked && frame.thirdPerson);
    if (this.anglesKick) {
      const p = input.pointer, focal = frame.height / 2 * frame.projection.elements[5];
      // The pointer's offset from the centre is the player's own turn since the last frame.
      const step = this.angle.update(dt, -Math.atan((p.y - frame.height / 2) / focal), Math.atan((p.x - frame.width / 2) / focal));
      // A mirror can skip steps between snapshots. Accumulate only the
      // camera's turn, never the player's correction included in angle.taken.
      this.recoilPitch += step.pitch;
      this.recoilYaw += step.yaw;
      const lead = this.angle.lead;
      this.screen.x = p.x + focal * Math.tan(lead.yaw + step.yaw);
      this.screen.y = p.y - focal * Math.tan(lead.pitch + step.pitch);
      p.x += focal * Math.tan(step.yaw);
      p.y -= focal * Math.tan(step.pitch);
    } else this.recoil.update(dt, input.pointer.x, input.pointer.y, this.combat.frameInput.width, this.combat.frameInput.height, this.screen);
    // With the mouse locked the kick moves the pointer itself: no offset
    // is left between the pointer and the crosshair.
    if (input.locked && !this.anglesKick) {
      input.pointer.x = this.screen.x;
      input.pointer.y = this.screen.y;
      this.recoil.offset.x = this.recoil.offset.y = 0;
      this.recoil.lastRaw = { x: this.screen.x, y: this.screen.y };
    }
    this.roll = (this.roll || 0) * Math.exp(-dt * ROLL_RETURN);
    // Bare hands have no spread: the crosshair keeps its hip size, walking,
    // crouched or striking.
    if (!active) this.radius = this.profile.hip;
    else if (!mapped) {
      this.bloom = Math.max(0, this.bloom - dt * this.profile.settle);
      const base = (1 - this.ads) * this.profile.hip + this.ads * this.profile.ads;
      const moving = Math.min(1, player.lastMovement / 3.25) * 12 * (1 - this.ads * 0.6);
      this.radius = Math.min(this.profile.max,
        (base + moving) +
        this.bloom * (this.profile.max - base));
      if (player.crouched) this.radius *= 0.8;
    }
    // Absolute pointer movement remains immediate and 1:1. Tracking neither
    // erases the kick nor subtracts the same mouse delta a second time.
    input.aimPointer = { x: this.screen.x, y: this.screen.y };
    if (!cameraController) this.refreshWeakTargets();
  }
