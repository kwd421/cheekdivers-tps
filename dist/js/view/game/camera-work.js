import { actorFrame } from "./actor-snapshot.js";
import { CAST, PAIL } from "../../content/anim/fishing.js";
import { vehicleSeatPoint } from "../../rules/game/vehicle-drive.js";
import { angleDelta, lerp, smoothDamp, smooth } from "../../engine/lib/math/scalar.js";
import { settings } from "../../rules/settings/settings.js";

const DEG = Math.PI / 180;

// Choose once, before the seat springs. A slender trunk can cover the
// whole jump yet miss the centre ray, so include the edges of the shot.
function dismountSide(camera, mount, v) {
  if (!camera.solid) return 1;
  const { from, to } = camera;
  let side = 1, best = Infinity;
  for (let sign = 1; sign >= -1; sign -= 2) {
    let blocked = 0;
    for (let step = 0; step < 4; ++step) {
      const center = .48 + .93*step;
      from.set(v.x+Math.sin(v.yaw)*center, v.y+2.12-.31*step, v.z+Math.cos(v.yaw)*center);
      for (let edge = -1; edge <= 1; ++edge) {
        const a = v.yaw + sign*(1.175+.167*edge);
        to.set(from.x+5*Math.sin(a),from.y+1.26,from.z+5*Math.cos(a));
        const hit = camera.solid(from,to,mount.collider);
        if (hit) blocked += (1.15-hit.t)*(edge ? .5 : 1);
      }
    }
    if (blocked < best) { best = blocked; side = sign; }
    if (!blocked) break;
  }
  return side;
}

// Move the lens around the same shoulder pivot, retaining the actual aim.
// At the shore preserve the player’s aim and the ordinary mouse orbit.
export function frameWork(camera, player, tool, render, input, dt) {
  const { work } = camera;
  const fish = !player.dead && player.fishing;
  const mount = !player.dead && player.mounting;
  const leaving = work.mount && !mount;
  if (mount) {
    const v = mount.displayPose ?? mount, t = mount.transfer;
    const leap = t < 0, gather = leap ? smooth(.56,1.56,-t) : 1-smooth(.82,1.93,t);
    // Clear the canopy and show the contact on the open side of the palm.
    const close = leap ? 0 : smooth(.37,1.26,t)*(1-smooth(1.74,2.5,t));
    // Continue around the lifting arm as the doors close. Finish facing
    // the road before the normal driver rig takes over.
    const rear = leap ? 0 : smooth(1.784,mount.spec.rider.lift,t);
    if (leap && !work.exitSide) work.exitSide = dismountSide(camera, mount, v);
    const side = leap ? 1.175*work.exitSide : .836-.44*close;
    work.mount = mount;
    work.shore = null;
    work.yaw = angleDelta(camera.yaw, v.yaw + side + (Math.PI-side)*rear);
    if (leap) work.yaw *= smooth(0,.625,-t);
    work.pitch = .142+.098*gather+.26*rear-camera.pitch;
    work.center = .32+(leap ? 2.91 : 1.62)*gather;
    work.rise = 1.99-(leap ? .89 : .61)*gather;
    work.distance = (2.55-.76*close+1.36*rear)/Math.tan((settings.general.tpsFov ?? camera.n.fov)*DEG/2);
  } else if (leaving && player.vehicle === work.mount && !camera.ride) {
    camera.yaw = (work.mount.displayPose ?? work.mount).yaw + Math.PI;
    camera.pitch += work.pitch;
    work.yaw = work.pitch = 0;
  } else if (fish && fish.cast>=0) {
    work.mount = null;
    // Only take a bearing at release. Mouse deltas remain additive as
    // the lens swings round the bank and throughout the fight.
    const dir = fish.yaw+fish.turn;
    if (!work.casting) {
      work.bearing = angleDelta(camera.yaw,dir+1.382);
      work.elevation = camera.pitch;
    }
    const reel = fish.pull>=0 ? fish.cast-fish.pull : -1;
    const over = reel>=0 && !fish.caught;
    const follow = over ? smooth(.012,.26,reel)*(1-smooth(1.922,2.465,reel)) : 0;
    const close = fish.caught ? smooth(CAST.breach,1.25,reel)*(1-smooth(2.107,CAST.recast,reel)) : 0;
    const arc = fish.caught ? smooth(2.153,CAST.toss,reel)*(1-smooth(2.98,CAST.recast,reel)) : 0;
    const fall = Math.max(0,actorFrame(player).position.y-fish.level);
    const bank = Math.max(0,-PAIL.layouts[fish.kit].boxZ);
    const frame = Math.max(1.582+.63*fall+.16*bank,(fish.d*.5+1.091+.49*bank)/(render.camera?.aspect || 16/9));
    const height = lerp(frame,1.089,close)+.2*arc;
    const fov = settings.general.tpsFov ?? camera.n.fov;
    work.back = height/Math.tan(fov*DEG/2)-camera.n.distance;
    const tuck = Math.max(close,arc,follow);
    work.shore = dir;
    work.yaw = work.bearing+angleDelta(dir,fish.yaw)*tuck-.32*close;
    work.pitch = .194+.052*fall+.03*close-work.elevation;
    work.center = lerp(.503*fish.d-.217*bank,.274,tuck)-1.814*follow;
    work.rise = lerp(.468-.54*fall,.725,tuck)+.124*arc-.434*follow;
  } else if (tool) {
    work.shore = work.mount = null;
    tool.move(input,dt);
    work.rise = tool.rise; work.back = tool.back;
    work.yaw = angleDelta(camera.yaw, (tool.point.angle ?? 0) + (tool.side || camera.side)*tool.angle);
    work.pitch = tool.pitch * DEG - camera.pitch;
  }
  if (!mount) work.exitSide = 0;
  work.casting = !!fish && fish.cast>=0;
  const focus = mount ? 1-smooth(1.36,mount.spec.rider.leap-.04,-mount.transfer) : fish ? smooth(.03,.345,fish.cast) : tool ? 1 : 0;
  const folding = work.shore!=null && !work.casting && !player.dead && !player.rolling && !player.aiming;
  if (dt > 0) smoothDamp(work, focus, mount ? .18 : leaving ? .24 : work.casting ? .265 : folding ? .228 : .135, dt);
  if (!work.casting && work.value < .002) work.shore = null;
  if (leaving && work.value < .002) work.mount = null;
  return !!mount;
}

export function placeWork(camera, focus) {
  const { work } = camera;
  if (work.mount && focus) {
    const v = work.mount.displayPose ?? work.mount;
    camera.hand.x += (v.x+Math.sin(v.yaw)*work.center-camera.hand.x)*focus;
    camera.hand.z += (v.z+Math.cos(v.yaw)*work.center-camera.hand.z)*focus;
    camera.hand.y += (v.y+work.rise-camera.hand.y)*focus;
  } else if (work.shore!=null && focus) {
    camera.hand.x += (camera.anchor.x+Math.sin(work.shore)*work.center-camera.hand.x)*focus;
    camera.hand.z += (camera.anchor.z+Math.cos(work.shore)*work.center-camera.hand.z)*focus;
    camera.hand.y += (camera.anchor.y-camera.n.pivot+work.rise-camera.hand.y)*focus;
  } else camera.hand.y += work.rise * focus;
}

// The seat on the drawn vehicle. A gunner orbits the gun but the camera
// follows the trunnion so slewing does not swing the lens a second time.
export function seatAnchor(vehicle, seat, out) {
  return seat ? vehicleSeatPoint(vehicle, seat.role === "gunner" ? vehicle.spec.sentry : seat, out) : vehicle;
}

// Follow the road over a quarter body length. Only suspension travel
// and steep drops (over 1 in 2) should lag behind the displayed chassis.
export function roadRise(ride, v) {
  if (ride.mix < 1 || ride.passenger || v.spec.walker) return 0;
  const travel = Math.hypot(v.x - ride.x, v.z - ride.z);
  if (travel < .00001) return 0;
  const grade = Math.max(-.5, Math.min(.5, (v.y - ride.y) / travel));
  ride.grade += (grade - ride.grade) * (1 - Math.exp(-4 * travel / v.spec.d));
  return ride.grade * travel;
}

// Follow changes of course, never an idle timer. A glance stays where
// the driver left it. The shoulder key explicitly asks to face the road.
export function frameDriver(rig, v, dt, camera, previous) {
  const r = rig.n.vehicle, spec = v.spec, length = spec.d, ride = rig.riding;
  if (spec.walker) {
    const aim = rig.zoom.value;
    ride.want = spec.walker.back - .86*aim;
    ride.pitch = .17;
    ride.fov = 4 - 11*aim;
    const shoulder = spec.walker.shoulder * rig.side * (1 - rig.gesture.value);
    smoothDamp(rig.bend, shoulder, r.turnEase, dt);
    if (ride.tilt && previous < 1) rig.pitch += (ride.pitch - rig.pitch) * (ride.mix - previous) / (1 - previous);
    return;
  }
  smoothDamp(rig.rideSpeed, Math.min(1, Math.abs(v.speed) / spec.speed), r.speedEase, dt);
  // Solve the rear bumper's screen width and the camera tilt together.
  const wide = Math.tan(((settings.general.tpsFov ?? rig.n.fov) + r.fov) * Math.PI / 360) * (camera?.aspect || 16 / 9);
  // Open the lens early, before top speed.
  const speed = settings.general.motionSicknessRelief ? 0 : rig.rideSpeed.value;
  const fast = speed * (2 - speed);
  if (ride.spec !== spec || ride.wide !== wide) {
    const up = Math.max(r.minUp, r.up * length, spec.cameraHeight || 0), depth = spec.w / (2 * r.fill * wide);
    let back = length / 2 + depth;
    for (let i = 0; i < 3; i++) {
      const tilt = Math.atan2(up - spec.height * r.look, back);
      back = length / 2 + (depth - (up - spec.height / 2) * Math.sin(tilt)) / Math.cos(tilt);
    }
    back = Math.max(r.minBack, back);
    ride.back = Math.hypot(back, up);
    ride.pitch = Math.atan2(up - spec.height * r.look, back);
    ride.spec = spec; ride.wide = wide;
  }
  ride.want = ride.back * (1 + r.speedBack * fast);
  ride.fov = r.fov + r.speedFov * fast;
  // The final camera pass advances the anchor. Take the course from the driver samples.
  const dx = v.x - ride.courseX, dz = v.z - ride.courseZ;
  ride.courseX = v.x; ride.courseZ = v.z;
  if (previous < 1 || v.speed < 2 || ride.align) ride.slip = 0;
  else if (dx * dx + dz * dz > .0001) {
    const slip = angleDelta(v.yaw, Math.atan2(dx, dz));
    ride.slip = Math.max(-.32, Math.min(.32, slip * .58)) * smooth(.08, .27, Math.abs(slip)) * smooth(2, 4, v.speed);
  }
  const heading = v.yaw + (ride.slip || 0);
  const turn = angleDelta(ride.yaw, heading), ahead = angleDelta(rig.yaw, heading + Math.PI);
  ride.yaw = heading;
  if (rig.looking) ride.align = ride.tilt = false;
  if (dt <= 0) return;
  const follow = !rig.looking && v.speed > .5 && Math.abs(ahead) < r.trackAngle * DEG;
  const k = 1 - Math.exp(-dt / r.turnLag);
  ride.lag = ride.align ? ahead : follow ? ride.lag + turn : 0;
  rig.yaw += ride.lag * k;
  ride.lag *= 1 - k;
  const bend = follow ? Math.max(-1, Math.min(1, -ride.lag * 5)) * Math.min(1, v.speed / 6) : 0;
  smoothDamp(rig.bend, bend * r.lookAhead, r.turnEase, dt);
  const slope = Math.min(r.slope * DEG, Math.max(-r.slope * DEG, (v.pitch || 0) * .55));
  // Separate short suspension pitches from the longer change of slope.
  ride.roadPitch += (slope - ride.roadPitch) * (1 - Math.exp(-dt / r.follow));
  const tilt = (ride.roadPitch - ride.slope) * k;
  ride.slope += tilt;
  if (ride.tilt && previous < 1) rig.pitch += (ride.pitch - rig.pitch) * (ride.mix - previous) / (1 - previous);
  else if (ride.align) rig.pitch += (ride.pitch + ride.slope - rig.pitch) * k;
  else if (follow) rig.pitch += tilt;
  if (ride.align && Math.abs(ahead) < .002 && Math.abs(ride.pitch + ride.slope - rig.pitch) < .002) ride.align = false;
}
