import { Vec3 } from "../../engine/lib/math/vec3.js";

// Screen distances from Duckov (user, 2026-10-26, a 16:10 screen, whole
// metres): ground seen from the player to the screen edge 16.5 m left/right,
// 12.5 m up/down, 22.5 m to the top corners and 19 m to the bottom ones.
// They are the aim readout with the cursor at the edge, so they include the
// aim-follow lookahead. A perspective camera (renderer CAMERA_FOV 30 deg)
// fits them: looking down 61 deg at a point 0.05 of the view's height from
// the player toward the camera, with the view 18.6 m high there
// (12.6/12.7/16.9/22.3/18.6 m).
export const GAMEPLAY_CAMERA_SIZE = 18.6;
export const GAMEPLAY_CAMERA_ELEVATION = (61 * Math.PI) / 180;
export const GAMEPLAY_CAMERA_FOCUS_SHIFT = 0.05;

// The wheel only zooms in from the default: zooming out showed ground past
// the sun shadow box, where shadows stop. Past the former zoom-in limit
// (11.4, CLOSE_START) the camera closes on the head, swooping down to an
// almost level view: at the closest the head (0.78 on screen seen level,
// Butter) spans the screen from 1/5 to 3/5 of its height (size 0.78 / 0.4).
// Authored observer cameras keep their independent size and limits.
export const GAMEPLAY_CAMERA_CLOSE_START = GAMEPLAY_CAMERA_SIZE * (1 - 1.5 * (6 / 24));
export const GAMEPLAY_CAMERA_ZOOM_MIN = 0.78 / 0.4;
export const GAMEPLAY_CAMERA_ZOOM_MAX = GAMEPLAY_CAMERA_SIZE;
// The close-up frames the head: its centre (the head bone, raised by `lift`
// m; without a head bone, `height` m above the feet) held at this screen
// height (NDC y, 2/5 down from the top). The camera's elevation falls to
// `elevation` (rad) along an exponential curve of the close-up (flat, then
// steep: e^(curve k)), and everything nearer than `clear` m in front of the
// head is cut away (the camera is then looking in level past walls).
export const CLOSE_UP = Object.freeze({ lift: 0.31, height: 1.5, screenY: 0.2, elevation: 0.1, curve: 4, clear: 2.5 });

// Screen-space lookahead stays independent of aimTarget: that target already
// contains the camera translation through the aim ray and must not drive it.
export class GameplayCameraPolicy {
  constructor(render, { followX = 1, followZ = 1, height = null, response = 8 } = {}) {
    this.anchor = render.target.clone();
    this.goal = new Vec3();
    this.x = 0;
    this.y = 0;
    this.velocityX = 0;
    this.velocityY = 0;
    this.followX = followX;
    this.followZ = followZ;
    this.height = height;
    this.response = response;
    this.motionSicknessRelief = false;
    this.zoomAnchor = new Vec3();
    this.zoomOffset = new Vec3();
    this.zoomBaseOffset = new Vec3();
    this.zoomBaseInverse = 1;
    this.zoomReleaseFraction = 0;
    this.zoomAiming = false;
    // 0..1 toward the head close-up (TraversalMode easeZoom).
    this.closeUp = 0;
    this.headPoint = new Vec3();
    // The view's CameraFraming (camera-framing.js), when it has one.
    this.framing = null;
    this.framedPoint = new Vec3();
  }
  update(dt, render, player, input, observerCamera, paused = false, uiBlocked = false, headPosition = null) {
    this.uiBlocked = uiBlocked;
    const position = player.position;
    if (observerCamera) this.goal.fromArray(observerCamera.at);
    else {
      // The view centres a little in front of the feet toward the camera
      // (GAMEPLAY_CAMERA_FOCUS_SHIFT of its height), as Duckov frames it.
      const shift = GAMEPLAY_CAMERA_FOCUS_SHIFT * render.size;
      this.goal.set(position.x * this.followX + Math.sin(render.yaw) * shift,
        this.height === null ? position.y : this.height,
        position.z * this.followZ + Math.cos(render.yaw) * shift);
    }
    // A camera framing (camera-framing.js) moves the centre to its point,
    // following the player by its share.
    const framing = this.framing, at = !observerCamera && framing?.weight > 0 ? framing.held.at : null;
    if (at) {
      const follow = framing.held.follow ?? 0;
      this.framedPoint.set(at[0] + (position.x - at[0]) * follow, at[1] + (position.y - at[1]) * follow,
        at[2] + (position.z - at[2]) * follow);
      this.goal.lerp(this.framedPoint, framing.weight);
    }
    if (this.closeUp > 0 && !observerCamera) {
      const head = headPosition?.();
      if (head) this.headPoint.copy(head).y += CLOSE_UP.lift;
      else this.headPoint.set(position.x, position.y + CLOSE_UP.height, position.z);
      this.goal.lerp(this.headPoint, this.closeUp);
    }
    const fixedPlayer = this.motionSicknessRelief && !observerCamera;
    if (fixedPlayer) this.anchor.copy(this.goal);
    else this.anchor.lerp(this.goal, 1 - Math.exp(-dt * this.response));

    const c = Math.cos(render.yaw), s = Math.sin(render.yaw);
    const elevation = Math.sin(render.elevation);
    // Lookahead uses the unzoomed viewport: ADS must not change its input or
    // displacement, otherwise it would independently pull the aimed point away.
    // The view's extent at its target (either projection).
    const height = render.size, width = height * render.width / render.height;
    let x = 0, y = 0;
    if (!this.motionSicknessRelief && !observerCamera && !paused && !uiBlocked && input.active && input.pointer.inside &&
        !player.inventoryOpen && !player.dead) {
      // Project the torso against the NEUTRAL tracking anchor analytically.
      // Neither last frame's lookahead nor recoil can feed back into this input.
      const dx = position.x - this.anchor.x;
      const dz = position.z - this.anchor.z;
      const neutralX = (dx * c - dz * s) * 2 / width;
      const neutralY = ((position.y + 0.9 - this.anchor.y) * Math.cos(render.elevation) -
        (dx * s + dz * c) * elevation) * 2 / height;
      x = input.pointer.x / render.width * 2 - 1 - neutralX;
      y = 1 - input.pointer.y / render.height * 2 - neutralY;
      const length = Math.hypot(x, y);
      if (length > 1) { x /= length; y /= length; }
      // Reference edge displacement: roughly 8% width and 10% height.
      x *= 0.164;
      y *= 0.212;
    }
    // The close-up drops the lookahead (the head is held 2/5 down the
    // screen below).
    // A framed centre drops it too.
    const hold = (1 - this.closeUp) * (at ? 1 - framing.weight : 1);
    x *= hold;
    y *= hold;
    if (paused || this.motionSicknessRelief) {
      this.x = x;
      this.y = y;
      this.velocityX = this.velocityY = 0;
    }
    else {
      // Exact critically damped integration for a frame-constant pointer goal.
      // Keep velocity through mouse changes so reversing direction does not
      // abruptly change camera speed. Omega 18 settles like the old response 8.
      const step = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0;
      const omega = 18, decay = Math.exp(-omega * step);
      const errorX = this.x - x, errorY = this.y - y;
      const motionX = (this.velocityX + omega * errorX) * step;
      const motionY = (this.velocityY + omega * errorY) * step;
      this.x = x + (errorX + motionX) * decay;
      this.y = y + (errorY + motionY) * decay;
      this.velocityX = (this.velocityX - omega * motionX) * decay;
      this.velocityY = (this.velocityY - omega * motionY) * decay;
    }
    // Translate along the ground plane, preserving yaw, elevation and zoom.
    // Its screen projection is exactly the bounded NDC offset above.
    const right = this.x * width * 0.5;
    const forward = -this.y * height * 0.5 / Math.max(0.1, elevation);
    render.target.copy(this.anchor);
    render.target.x += right * c + forward * s;
    render.target.z += -right * s + forward * c;
    render.target.add(this.zoomOffset);
    // Close-up: the view centre sits below the head so the head shows 2/5
    // down the screen (straight down the screen, at any elevation).
    render.target.y -= CLOSE_UP.screenY * this.closeUp * height * 0.5 / Math.max(0.1, Math.cos(render.elevation));
  }
  updateZoom(render, input, ads, profileZoom, aiming) {
    const camera = render.camera;
    // Exponential ADS recovery never reaches zero mathematically. Finish below
    // a subpixel threshold to clear the offset completely at neutral zoom.
    // A bare gun zooms 1.02x: Duckov's cursor-at-edge readouts (user,
    // 2026-10-26) drop from 22.5/19/16.5/12.5 to about 22/18/16/13 m,
    // pressed at the edge or at the centre alike.
    const zoom = ads < 0.000001 ? 1 : 1 + ads * (0.02 + profileZoom);
    if (aiming && !this.zoomAiming) {
      // Every press captures the current screen, even during an unfinished
      // release. Rebase against its actual zoom and offset to avoid a jump.
      const pointer = input.aimPointer || input.pointer;
      // Remove the projection's screen translation (a view offset): the
      // orthographic matrix carries it in [12]/[13], the perspective one as
      // -[8]/-[9].
      const { shiftX, shiftY } = camera;
      this.zoomAnchor.set(pointer.x / render.width * 2 - 1 - shiftX,
        1 - pointer.y / render.height * 2 - shiftY);
      this.zoomBaseOffset.copy(this.zoomOffset);
      this.zoomBaseInverse = 1 / camera.zoom;
    } else if (!aiming && this.zoomAiming) {
      this.zoomBaseOffset.copy(this.zoomOffset);
      this.zoomReleaseFraction = 1 - 1 / camera.zoom;
    }
    this.zoomAiming = aiming;
    render.target.sub(this.zoomOffset);
    // Unzoomed extents of the view at its target (render.size). The captured
    // anchor already accounts for its translation.
    const halfHeight = render.size / 2, halfWidth = halfHeight * render.width / render.height;
    const fraction = aiming ? this.zoomBaseInverse - 1 / zoom : 0;
    const right = this.zoomAnchor.x * halfWidth * fraction;
    const forward = -this.zoomAnchor.y * halfHeight * fraction /
      Math.max(0.1, Math.sin(render.elevation));
    const c = Math.cos(render.yaw), s = Math.sin(render.yaw);
    this.zoomOffset.set(right * c + forward * s, 0, -right * s + forward * c);
    if (aiming) this.zoomOffset.add(this.zoomBaseOffset);
    // Release scales the captured offset to neutral continuously. For an
    // ordinary press this also preserves the same pivot throughout release.
    else this.zoomOffset.copy(this.zoomBaseOffset).multiplyScalar(
      this.zoomReleaseFraction > 0 ? (1 - 1 / zoom) / this.zoomReleaseFraction : 0);
    render.target.add(this.zoomOffset);
    camera.zoom = zoom;
  }
}
