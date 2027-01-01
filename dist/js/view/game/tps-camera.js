import * as THREE from "three";
import { directLookEnabled, settings, hipGain } from "../../rules/settings/settings.js";
import { emoteFor } from "../../content/anim/chibi-humanoid.js";
import { TPS_CAMERA } from "../../content/camera/tps.js";
import { frameWork, placeWork, frameDriver, roadRise, seatAnchor } from "./camera-work.js";
import { smoothDamp } from "../../engine/lib/math/scalar.js";
import { SpatialCandidates } from "../../engine/spatial-grid.js";
import { occupiedSeat } from "../../rules/game/vehicle-drive.js";
import { frameFall, frameShoulder, fitShoulder, overSeat } from "./camera-framing.js";
import { actorFrame } from "./actor-snapshot.js";
import { rulesOf } from "../../content/games/rules-of.js";
import { gameFor } from "../../content/games/index.js";

const DEG = Math.PI / 180, NEAR = .08;
// Ground probe spacing, free sight clearance (m), and arm samples.
const GROUND_STEP = 0.25, SEEN_OVER = 0.05, HIDDEN_STEPS = 8;

// Third Person Follow (docs/tps-camera.md). Locked mouse deltas and recoil
// turn the view while the sight stays in the centre.
export class TpsCamera {
  constructor(render, { query: world = null, solid = null, ground = null, numbers = TPS_CAMERA } = {}) {
    this.n = numbers;
    // solid(from, to) → { t } | null: what stops the camera (Jolt's bullet query).
    this.solid = solid;
    this.query = world;
    this.contacts = new SpatialCandidates();
    // ground(x, z) → the drawn ground's height, or undefined where there is none.
    this.ground = ground;
    const query = new URLSearchParams(globalThis.location?.search ?? "");
    this.smoothLook = lookOverride(query, "smoothlook");
    this.rawLook = lookOverride(query, "rawlook");
    this.direct = directLookEnabled();
    this.autoSmooth = /^Mac/i.test(globalThis.navigator?.userAgentData?.platform ?? globalThis.navigator?.platform ?? "");
    this.horizontal = new LookAxis();
    this.vertical = new LookAxis();
    this.firing = false;
    this.yaw = render.yaw;
    this.pitch = numbers.startPitch * DEG;
    this.side = 1;
    this.ads = 0;
    this.adsGoal = 0;
    this.zoom = { value: 0, rate: 0 };
    this.work = { value: 0, rate: 0, yaw: 0, pitch: 0, rise: 0, back: 0 };
    this.sprint = { value: 0, rate: 0 };
    this.gesture = { value: 0, rate: 0 };
    this.reach = numbers.distance;
    this.clear = 1; this.offset = null; this.fittedSide = 0;
    this.fittedYaw = this.yaw; this.nearVehicle = false;
    // Like AimFollowCamera's anchor, follow the player through passage jumps.
    this.anchor = new THREE.Vector3();
    this.placed = false;
    this.uiBlocked = false;
    // The held map keeps the pointer locked (viewSteps).
    this.mapHeld = false;
    this.shoulderHeld = false;
    this.spectating = null;
    this.fall = { active: false, delay: 0, mix: 0, at: new THREE.Vector3() };
    // At the wheel (TPS_CAMERA.vehicle): the vehicle ridden, its camera
    // numbers this frame, the eased speed share and the un-followed turn.
    this.ride = null;
    this.riding = { want: 0, fov: 0, pitch: 0, x: 0, y: 0, z: 0, lift: 1,
      passenger: null, seatPoint: new THREE.Vector3(), cabin: {}, mix: 0, start: 0, step: 1, dx: 0, dy: 0, dz: 0, back: 0, wide: 0, spec: null };
    this.rideSpeed = { value: 0, rate: 0 };
    this.bend = { value: 0, rate: 0 };
    this.looking = false;
    this.lead = new THREE.Vector3();
    this.hand = new THREE.Vector3();
    this.eye = new THREE.Vector3();
    this.from = new THREE.Vector3();
    this.to = new THREE.Vector3();
    this.far = new THREE.Vector3();
    this.body = new THREE.Vector3();
    this.closeUp = 0;
    this.framing = null;
    this.fov = 0;
    // The distance the shake is made for: the raid's own camera at the start.
    this.shakeDistance = render.cameraDistance;
    // No screen-circle cutaway (traversal.js cutawayNear).
    this.cutaway = false;
  }
  mouseGain() {
    const n = this.n, g = settings.general, zoom = this.zoom.value;
    // Narrowing FOV already magnifies motion in direct ADS.
    if (this.direct) return hipGain(n, true) * (1 + (g.directAdsScale - 1) * zoom);
    const rig = this.fov * n.fov / (g.tpsFov ?? n.fov);
    const aim = 1 + ((g.tpsAdsScale ?? 1) - 1) * zoom;
    return hipGain(n, false) * aim *
      Math.tan(rig * DEG / 2) / Math.tan(n.fov * DEG / 2);
  }
  // Turn by the pointer's offset from the centre; put it back there.
  look(render, input, paused, uiBlocked, dt = 0) {
    const p = input.pointer, cx = innerWidth / 2, cy = innerHeight / 2;
    const turning = input.locked && !paused && !uiBlocked;
    const direct = directLookEnabled();
    const smooth = this.smoothLook ?? settings.controls.tpsSmooth;
    // Commit the full aim on the trigger edge, including a tap between frames.
    // Tracking while the trigger remains down uses the same transfer as ADS.
    const held = turning && !!input.buttons?.has(0);
    const shot = (held && !this.firing) || input.clicks?.some(primary);
    this.firing = held;
    const filter = !direct && (smooth === "auto" ? this.autoSmooth : smooth) && dt > 0 && dt <= 1 / 30 && !shot;
    if (!turning || this.lockEpoch !== input.lockEpoch || this.direct !== direct) {
      this.horizontal.reset();
      this.vertical.reset();
      this.lockEpoch = input.lockEpoch;
      this.direct = direct;
    }
    if (turning) {
      // Treat recoil as a screen displacement at the current FOV. The mouse
      // uses uncapped counts, even when a flick hits the pointer's edge.
      const n = this.n, m = input.lockedMove, mx = m?.x ?? 0, my = m?.y ?? 0, c = input.lockedCounts ?? m,
        focal = cy / Math.tan(this.fov * DEG / 2), k = this.mouseGain();
      const dx = this.horizontal.turn(c?.x ?? 0, k, filter ? dt : 0);
      const dy = this.vertical.turn(c?.y ?? 0, k, filter ? dt : 0);
      this.yaw -= Math.atan((p.x - cx - mx) / focal) + dx;
      this.pitch += Math.atan((p.y - cy - my) / focal) + dy;
      const pitch = Math.min(n.pitchMax * DEG, Math.max(n.pitchMin * DEG, this.pitch));
      if (pitch !== this.pitch) this.vertical.reset();
      this.pitch = pitch;
    }
    // A held map owns the deltas (RoundMap.drag).
    else if (input.locked && !paused && this.mapHeld) {
      const c = input.lockedCounts ?? input.lockedMove;
      if (c?.x || c?.y) {
        // Hip turn in CSS pixels. ADS and backing-store DPR stay out.
        const gain = hipGain(this.n, direct) * Math.max(1 / this.n.radiansPerCount,
          cy / Math.tan((settings.general.tpsFov ?? this.n.fov) * DEG / 2));
        this.dragMap?.(c.x * gain, c.y * gain);
      }
    }
    // Centre only a locked pointer.
    if (input.lockedMove) input.lockedMove.x = input.lockedMove.y = 0;
    if (input.lockedCounts) input.lockedCounts.x = input.lockedCounts.y = 0;
    if (!input.locked) return;
    p.x = cx; p.y = cy; p.inside = true;
  }
  swapShoulder() { this.side = -this.side; if (!this.ride?.spec.walker) this.offset = null; }
  // Keep the sortie click's lock. The gesture may expire before the first draw.
  prepareDraw(mode) {
    mode.input.centredPointer = true;
    mode.input.rawLook = rawLock(this.rawLook);
    this.follow(0, mode.render, mode.player, true, false);
  }
  // Track first, then aim the centred command along the same ray on all peers.
  viewSteps(mode, base) {
    const { track, updateCamera } = base, none = () => {};
    this.mode = mode;
    const rules = rulesOf(mode.map);
    this.fall.delay = rules.reinforceDelay ?? 0;
    this.dragMap = (x, y) => mode.mission?.view?.dragMap?.(x, y);
    // Keep health and stamina on the HUD to clear the shoulder view.
    if (mode.combat?.feedback) mode.combat.feedback.selfOnHud = true;
    if (mode.combat?.feedback) mode.combat.feedback.overheadBars = this.n.overheadBars;
    if (mode.player?.view) mode.player.view.turn = this.n.turn;
    return {
      // The wheel zooms the held map, not the camera.
      rotate: none, zoom: (delta) => mode.mission?.view?.zoomMap?.(delta), easeZoom: none, closeUp: none,
      track: (dt, paused, mapOpen) => {
        track(dt, paused, mapOpen);
        const pointer = mode.commands[mode.localPlayerIndex].pointer, tool = mode.mission?.view?.tool;
        if (tool && !paused && !mapOpen) { pointer.x=tool.x; pointer.y=tool.y; }
        else Object.assign(pointer, mode.input.pointer);
        (mode.combat.input.frame ||= {}).thirdPerson = true;
      },
      // Aim is sampled before drive(). Draw with the same pose as the
      // chassis. A worker can already have delivered it before track().
      updateCamera: () => {
        const ride = this.riding, v = seatAnchor(this.ride, ride.passenger, ride.seatPoint), a = this.anchor;
        if (v && (v.x !== ride.x || v.z !== ride.z || v.y !== ride.y)) {
          this.eye.x += v.x - ride.x; this.eye.z += v.z - ride.z;
          const rise = roadRise(ride, v);
          a.set(a.x + (v.x - ride.x), a.y + rise + (v.y - ride.y - rise) * ride.lift, a.z + (v.z - ride.z));
          ride.x = v.x; ride.y = v.y; ride.z = v.z;
          this.place(mode.render, 0); // test the final arm without advancing the springs twice
        }
        updateCamera();
      },
    };
  }
  update(dt, render, player, input, observerCamera, paused = false, uiBlocked = false, deferCamera = false) {
    this.fov ||= this.n.fov;
    // The held map lets her walk, but takes the aim and fire buttons.
    this.mapHeld = uiBlocked;
    const tool = !paused && !uiBlocked && !player.dead && this.mode?.mission?.view?.tool;
    const mounting = frameWork(this, player, tool, render, input, dt);
    this.uiBlocked = uiBlocked || !!tool;
    // Keep the lock through a held map so closing it cannot jump the view.
    input.centredPointer = true;
    const wantLock = !paused && !player.inventoryOpen;
    // A fall retains the current lock until a menu opens or focus leaves.
    if (!player.dead || !wantLock) input.holdLock?.(wantLock, rawLock(this.rawLook));
    const counts = input.lockedCounts ?? input.lockedMove;
    this.looking = Boolean(counts?.x || counts?.y || paused || uiBlocked);
    const wasDown = this.fall.active;
    frameFall(this, player, paused ? 0 : dt);
    const waiting = (wasDown || this.fall.active) && !this.spectating;
    this.look(render, input, paused, mounting || this.uiBlocked || player.inventoryOpen || waiting, dt);
    // Consume short taps once. Some co-op frames only retain the held edge.
    const held = Boolean(input.keys?.has(this.n.shoulderKey));
    const swap = input.consume?.(this.n.shoulderKey) || (held && !this.shoulderHeld);
    if (swap && !paused && !uiBlocked && !this.fall.active) {
      if (this.ride && !this.riding.passenger && !this.ride.spec.walker) this.riding.align = true;
      else if (this.riding.passenger) this.riding.side *= -1;
      else this.swapShoulder();
    }
    this.shoulderHeld = held;
    this.follow(dt, render, this.spectating ?? player, paused, deferCamera);
    if (player.root?.userData) player.root.userData.adsShoulder =
      player.vehicle || this.fall.active || this.spectating ? 0 : this.side * this.zoom.value;
  }
  follow(dt, render, player, paused, deferCamera) {
    const n = this.n, a = this.anchor;
    const fallen = this.fall.active && !this.fall.pod && !this.spectating;
    const v = fallen ? null : player.vehicle?.displayPose ?? (player.vehicle?.spec ? player.vehicle : null);
    const ride = this.riding, seat = v && occupiedSeat(player);
    const passenger = seat && seat.role !== "driver" ? seat : null;
    const feet = fallen ? this.fall.at : seatAnchor(v, passenger, ride.seatPoint) ??
      (this.fall.active && player.snapshot ? actorFrame(player).transform.position :
        this.ride && player.snapshot ? actorFrame(player).position : player.root.position);
    ride.feet = feet;
    // Leave the head lower in the frame. Closing on the sights gradually
    // rejoins the same reference height that the firing line uses.
    const low = player.crouched ? n.crouchDrop - (n.crouchFrame ?? 0) * (1 - this.zoom.value) : 0;
    const goalY = passenger ? feet.y + (passenger.role === "gunner" ? 0 : n.pivot)
      : v ? v.y + (v.spec.walker ? v.spec.cameraHeight : v.spec.height * n.vehicle.look)
      : fallen ? feet.y + n.pivot
      : feet.y + n.pivot - low - (player.lying ?? 0) * (n.proneDrop ?? 0);
    const snap = !this.placed || this.body.set(feet.x, goalY, feet.z).distanceToSquared(a) > (2 * n.distance) ** 2;
    if (v && v === this.ride && passenger === ride.passenger && !snap) {
      this.eye.x += feet.x - ride.x; this.eye.z += feet.z - ride.z;
      a.y += roadRise(ride, v);
    }
    if (v !== this.ride || passenger !== ride.passenger || snap) {
      ride.transfer = Boolean(passenger || ride.passenger);
      ride.passenger = passenger;
      ride.side = passenger?.role === "window" ? Math.sign(passenger.at[0] * Math.cos(this.yaw - v.yaw)) || this.side : this.side;
      ride.exit = v || snap ? null : ride.car;
      ride.driver = player;
      ride.car = fallen ? null : player.vehicle;
      ride.armX = this.hand.x - a.x; ride.armY = this.hand.y - a.y; ride.armZ = this.hand.z - a.z;
      ride.yaw = v?.yaw;
      ride.courseX = v?.x; ride.courseZ = v?.z;
      ride.lag = ride.slope = ride.roadPitch = ride.grade = ride.terrainLift = 0;
      ride.align = false;
      ride.tilt = Boolean(v);
      this.ride = v;
      ride.start = ride.mix;
      ride.step = snap ? 1 : 0; ride.clearing = false;
      ride.dx = a.x - feet.x; ride.dy = a.y - goalY; ride.dz = a.z - feet.z;
      this.rideSpeed.rate = this.bend.rate = 0;
      this.rideSpeed.value = v ? Math.min(1, Math.abs(v.speed) / v.spec.speed) : 0;
      if (snap || v) this.bend.value = 0;
    }
    // Ease a local seat offset, never the car's travel. Start again at the
    // current composition if she steps back out partway through boarding.
    ride.step = Math.min(1, ride.step + Math.max(0, dt) / n.vehicle.seat);
    const left = 1 - ride.step * ride.step * (3 - 2 * ride.step);
    const previous = ride.mix;
    ride.mix = (v && !passenger ? 1 - left : 0) + ride.start * left;
    if (v) {
      if (!passenger) {
        frameDriver(this, v, dt, render.camera, previous);
        if (snap) { this.yaw = v.yaw + Math.PI; this.pitch = ride.pitch; }
      }
      ride.x = feet.x; ride.y = feet.y; ride.z = feet.z; ride.lift = 1;
    }
    // A placement without a passage delta (respawn, snapshot correction)
    // can leave the anchor on a different hill. Don't sweep the arm across
    // the intervening map or carry over a wall from the previous site.
    if (snap) {
      a.set(feet.x, goalY, feet.z);
      this.clear = 1; this.offset = null; this.lead.set(0, 0, 0);
      this.placed = true;
    }
    else {
      smoothDamp(this.zoom, this.adsGoal, n.adsEase, dt);
      // Her snapshot's own flags where she is one (a worker's or a guest's mirror).
      const gait = player.snapshot ? actorFrame(player) : player;
      const pose = player.snapshot ? gait.name : player.snapshotPose?.name;
      smoothDamp(this.gesture, !fallen && (v ? player.vehicle?.gesture : emoteFor.has(pose)) ? 1 : 0, n.gesture.ease, dt);
      smoothDamp(this.sprint, !fallen && gait.sprinting && gait.moving ? 1 : 0, n.sprintEase, dt);
      // A wall behind a falling body shortens the arm. Shorten the
      // camera's lag with it so the body cannot fall out of the frame.
      const follow = v && !v.spec.walker ? n.vehicle.follow
        : fallen ? n.fall.follow * Math.min(1, Math.max(n.minDistance, this.reach) / n.distance)
        : n.follow + (n.adsFollow - n.follow) * this.zoom.value;
      const k = 1 - Math.exp(-Math.max(0, dt) / follow);
      // Horizontal lag adds speed * frame time to the chase distance.
      // Ease the arm with speed instead. Keep the filter for suspension.
      if (v) ride.lift = k;
      a.x = v ? feet.x + ride.dx * left : a.x + (feet.x + ride.dx * left - a.x) * k;
      a.y += (goalY + ride.dy * left - a.y) * k;
      a.z = v ? feet.z + ride.dz * left : a.z + (feet.z + ride.dz * left - a.z) * k;
    }
    this.place(render, dt);
    // While down, the actor no longer ticks the sun. Keep the shadow
    // footprint on the body or teammate in view, including for a guest.
    if (this.fall.active && !this.fall.pod) render.followSun?.(a);
    if (!deferCamera) render.updateCamera();
  }
  // ADS: closer and narrower. Re-placed now: the aim rays read this camera.
  updateZoom(render, input, ads) {
    if (this.fall.active) return;
    // Closing in while the gun's aim rises or is full, leaving while it falls.
    if (ads !== this.ads) this.adsGoal = ads > this.ads ? 1 : 0;
    else if (ads === 0 || ads === 1) this.adsGoal = ads;
    this.ads = ads;
    if (this.riding.driver?.vehicle !== this.riding.car) return;
    this.place(render, 0);
    render.updateCamera();
  }
  place(render, dt) {
    const yaw = this.yaw, pitch = this.pitch;
    const focus = this.fall.active || this.ride && !this.work.mount ? 0 : this.work.value;
    this.yaw += focus * this.work.yaw;
    this.pitch += focus * this.work.pitch;
    if (this.work.shore!=null) this.pitch = Math.min(1.31,Math.max(-1.22,this.pitch));
    const n = this.n, a = this.zoom.value, s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    const ride = this.riding, seated = ride.mix, foot = 1 - seated;
    const show = this.fall.active || this.ride ? 0 : this.gesture.value * (1-a);
    frameShoulder(this, c, s, foot, show);
    placeWork(this, focus);
    const gunner = ride.passenger?.role === "gunner";
    const adsDistance = gunner ? n.vehicle.gunnerAdsDistance : n.adsDistance;
    const distanceFit = show > .0001 ? n.gesture.halfFrame / Math.tan((settings.general.tpsFov ?? n.fov) * DEG / 2) : n.distance;
    let want = seated * ride.want + foot * (n.distance + show * (distanceFit - n.distance) + this.work.back * focus + n.fall.back * this.fall.mix +
      (adsDistance - n.distance) * a + n.sprintDistance * this.sprint.value * (1 - a));
    if (this.work.mount) want += (this.work.distance-want)*focus;
    let ce = Math.cos(this.pitch);
    const fitted = fitShoulder(this, c, s, ce, want, dt);
    if (this.fall.shot) ce = Math.cos(this.pitch);
    // Round the start of the lift so a crest doesn't kick the lens up or down.
    if (this.ride && !this.ride.spec.walker && !ride.passenger && this.ground) {
      const h = this.ground(this.hand.x + s * ce * want, this.hand.z + c * ce * want) ?? -Infinity;
      const lift = Math.min(this.ride.spec.height, h + n.radius - this.hand.y - Math.sin(this.pitch) * want);
      const margin = lift + n.radius, band = 4 * n.radius, k = 1 - Math.exp(-dt / n.dampingInto);
      const goal = Math.abs(margin) >= band ? Math.max(0, margin) : (margin + band) ** 2 / (4 * band);
      ride.terrainLift = Math.max(lift + SEEN_OVER, ride.terrainLift + (goal - ride.terrainLift) * k);
      this.hand.y += ride.terrainLift * seated;
    }
    this.from.copy(this.anchor);
    this.clip(this.from, this.hand, n.radius);
    this.to.set(this.hand.x + s * ce * want, this.hand.y + Math.sin(this.pitch) * want, this.hand.z + c * ce * want);
    // Stop at contact and ease back out. Filter the clear fraction so a
    // zoom or sprint keeps its own timing. A hidden body eases inward.
    this.far.copy(this.to);
    const clear = Math.min(fitted / want, this.clip(this.hand, this.to, n.radius)), goal = this.ground ? this.unhidden(clear) : clear;
    const damping = goal < this.clear ? n.dampingInto : this.fall.shot ? n.fall.rise : n.dampingFrom;
    if (dt > 0) this.clear += (goal - this.clear) * (1 - Math.exp(-dt / damping));
    if (clear < this.clear) this.clear = clear;
    const minimum = this.ride?.spec.walker ? n.minDistance : seated * n.vehicle.minReach + foot * n.minDistance;
    this.reach = Math.max(Math.min(minimum, clear * want), this.clear * want);
    overSeat(this, s, c, ce, dt);
    // The player's field of view (settings), ADS narrowing it by the rig's ratio.
    const wide = settings.general.tpsFov ?? n.fov, camera = render.camera;
    const adsFov = gunner ? n.vehicle.gunnerAdsFov : n.adsFov;
    const shore = this.work.shore!=null ? focus * Math.max(0, Math.min(3, 87 - wide)) : 0;
    const fov = seated * (wide + ride.fov) + foot * (wide * (1 + (adsFov / n.fov - 1) * a) + shore);
    if (camera.isPerspectiveCamera && (camera.fov !== fov || camera.near !== NEAR)) {
      camera.fov = fov; camera.near = NEAR; camera.updateProjectionMatrix();
    }
    this.fov = fov;
    // A collapsed arm still needs a valid aim point and guest viewport.
    const distance = Math.max(NEAR, this.reach);
    render.target.copy(this.reach >= NEAR ? this.hand : this.to.set(
      this.eye.x - s * ce * NEAR, this.eye.y - Math.sin(this.pitch) * NEAR, this.eye.z - c * ce * NEAR));
    render.yaw = this.yaw;
    render.elevation = this.pitch;
    if (focus) { this.yaw = yaw; this.pitch = pitch; }
    render.size = 2 * distance * Math.tan(fov * DEG / 2);
    render.cameraOffsetScale = this.shakeDistance > 0 ? Math.min(1, this.reach / this.shakeDistance) : 1;
  }
  // How much of from→to is clear (0..1), stopping `radius` m short of a hit
  // and where it comes within `radius` m of the ground; `to` is pulled in to it.
  clip(from, to, radius) {
    const ride = this.riding;
    // A networked zoom update can re-place the previous frame before follow().
    const lift = this.work.mount;
    const skip = this.ride ? ride.car : lift?.transfer && lift.transfer > -1.37 ? lift : ride.step < 1 ? ride.exit : null;
    const hit = this.solid?.(from, to, skip?.collider), length = from.distanceTo(to) || 1;
    const t = Math.min(hit ? Math.max(0, hit.t - radius / length) : 1, this.ground ? this.overGround(from, to, radius) : 1);
    if (t < 1) to.lerpVectors(from, to, t);
    return t;
  }
  // Keep vertical clearance over the drawn ground. Shortening a shallow
  // ray by the same distance would leave the lens almost on the surface.
  overGround(from, to, above) {
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const gap = t => from.y + dy * t - above - (this.ground(from.x + dx * t, from.z + dz * t) ?? -Infinity);
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy, dz) / GROUND_STEP));
    for (let i = 1; i <= steps; i++) {
      if (gap(i / steps) >= 0) continue;
      let low = (i - 1) / steps, high = i / steps;
      for (let j = 0; j < 6; j++) { const middle = (low + high) / 2; if (gap(middle) >= 0) low = middle; else high = middle; }
      return low;
    }
    return 1;
  }
  // A crest can hide the knees even when the arm is clear. Find the
  // farthest visible point and keep `clear` if none exists.
  unhidden(clear) {
    const n = this.n, hand = this.hand, body = this.body, eye = this.from;
    body.set(this.anchor.x, this.anchor.y - (n.pivot - n.bodySeen) * (1 - this.riding.mix), this.anchor.z);
    const shown = t => this.overGround(body, eye.lerpVectors(hand, this.far, t), SEEN_OVER) === 1;
    for (let i = HIDDEN_STEPS; i > 0; i--) {
      const t = clear * i / HIDDEN_STEPS;
      if (!shown(t)) continue;
      if (i === HIDDEN_STEPS) return clear;
      let low = t, high = clear * (i + 1) / HIDDEN_STEPS;
      for (let j = 0; j < 4; j++) { const middle = (low + high) / 2; if (shown(middle)) low = middle; else high = middle; }
      return low;
    }
    return clear;
  }
}

const primary = (click) => (click.button ?? click) === 0;

// Reconstruct a steady sweep from integer reports landing between draws.
// The rate estimate only decides WHEN to release counts. The balance is
// stored in radians at the FOV and gain at which each report arrived.
class LookAxis {
  constructor() { this.reset(); }

  reset() {
    this.pending = 0;
    this.rate = 0;
    this.left = 0;
  }

  turn(counts, gain, dt) {
    const due = this.pending, angle = counts * gain, available = due + angle;
    this.pending = 0;
    if (!dt || !available || !gain) {
      this.rate = 0;
      return available;
    }
    if (angle * due < 0) {
      // Cancel the old tail first. No extra travel in the old direction.
      this.pending = available * due > 0 ? available : 0;
      if (!this.pending) this.rate = 0;
      return available - this.pending;
    }
    // Emptying the reserve on one short report doesn't end a steady sweep.
    // Keep its speed unless we reversed or slowed sharply after a flick.
    const n = Math.abs(counts), previous = Math.abs(this.rate), interval = .080 + dt;
    const continuing = due || (counts * this.rate > 0 && previous * dt <= 2 * n);
    const rate = continuing ? previous + (n - dt * previous) / interval
      : n / Math.max(2 * dt, n > 1 ? .016 : .025);
    const total = Math.abs(available);
    let release = (continuing && n ? (previous + rate) * .5 : rate) * gain * dt;
    if (n) {
      // Finish over one 125 Hz report interval for a continuous sweep, up
      // to 22 ms for a fine correction. No unbounded exponential tail.
      this.left = Math.min(.022, Math.max(.008, .031 - rate * .00024));
    } else {
      if (dt >= this.left) {
        this.rate = 0;
        return available;
      }
      release = Math.max(release, total * dt / this.left);
      this.left -= dt;
    }
    // Keep at most one count during small corrections. A reversal on the
    // trigger edge then cancels the reserve instead of kicking past it.
    // Carry up to 5 ms (two counts). A batch of reports in a single draw
    // can lend a third of that batch, still bounded by three counts and 4°.
    const reserve = Math.max(1, Math.min(2, rate * .005), n / 3);
    const cap = Math.min(4 * DEG, gain * Math.min(3, reserve));
    const flick = Math.max(0, Math.min(1, (n / Math.max(.012, dt) - 850) / 950));
    const sign = Math.sign(available);
    this.pending = sign * Math.min(cap, Math.max(0, total - release)) * (1 - flick);
    // If we hit a bound, let the estimate follow the motion actually shown.
    const error = continuing && n ? (total - Math.abs(this.pending) - release) / gain : 0;
    this.rate = n || this.pending ? sign * (rate + .5 * error / interval) : 0;
    return available - this.pending;
  }
}

const lookOverride = (query, key) => query.has(key) ? query.get(key) !== "0" : null;

// Keep the sortie gesture and subsequent re-locks on the same input path.
const rawLock = override => !directLookEnabled() && (override ?? settings.controls.tpsRaw);
export function rawCameraInput(query = new URLSearchParams(globalThis.location?.search ?? "")) {
  return rawLock(lookOverride(query, "rawlook"));
}

// Third person: the map's game plays so (rules thirdPerson: content/games/
// shoulder.js), or the trial on any other (the general setting, ?tps: the
// camera alone, the game's own gun numbers), and not on a map with its own
// observer camera (the shelter, framed scenes).
// map: the map, or its id before it is made (the sortie click's mouse lock).
export function thirdPersonView(map, search = globalThis.location?.search ?? "") {
  if (map?.observerCamera) return false;
  // Read off the game, not rulesOf: this also runs as the map is made, before
  // its rules are (view/world/map-factories.js sets wholeView by it).
  const id = typeof map === "string" ? map : map?.id, rule = map?.thirdPerson ?? (id ? gameFor(id).rules.thirdPerson : false);
  return Boolean(rule || settings.general.thirdPerson) || new URLSearchParams(search).has("tps");
}
