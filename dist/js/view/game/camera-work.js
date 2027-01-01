import { actorFrame } from "./actor-snapshot.js";
import { CAST, PAIL } from "../../content/anim/fishing.js";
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
// Tools take mouse input. Fishing only locks the view, leaving E free.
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
  } else if (fish) {
    work.mount = null;
    const reel = fish.caught ? fish.cast-fish.pull : -1;
    // Pull back before the flip. Stay above the rim while the fish crosses
    // the head, then follow it down instead of aiming at the float.
    const close = smooth(CAST.breach,1.32,reel)*(1-smooth(2.11,CAST.toss+.12,reel));
    const arc = smooth(2.11,CAST.toss+.08,reel)*(1-smooth(CAST.toss+.34,CAST.recast,reel));
    const aspect = render.camera?.aspect || 16/9;
    const fall = Math.max(0,actorFrame(player).position.y-fish.level);
    // When the bank is narrow the case opens behind the chair. Share
    // the space between that outer edge and the bobber until the catch.
    const bank = Math.max(0,-PAIL.layouts[fish.kit ?? 0].boxZ);
    const frame = Math.max(1.66+.625*fall+.19*bank,(fish.d*.5+1.38+.54*bank)/aspect);
    work.back = (frame*(1-close)+close*1.036)/Math.tan((settings.general.tpsFov ?? camera.n.fov)*DEG/2)-camera.n.distance;
    // Look across the cheek while humming. Square up to both ends of
    // the line before the first peck, keeping the float in the shot.
    const lull = smooth(.46,1.38,fish.cast)*(1-smooth(fish.bite-2.91,fish.bite-1.7,fish.cast));
    work.yaw = angleDelta(camera.yaw,fish.yaw+1.42-.495*close-.181*lull);
    work.pitch = .165+.041*fall*(1-close)-camera.pitch+.037*close;
    work.shore = fish;
    work.center = lerp(lerp(.49*fish.d-.44*bank,.405,close),.39-.28*bank,arc);
    work.rise = lerp(lerp(.477-.59*fall,.768,close),.887,arc);
  } else if (tool) {
    work.shore = work.mount = null;
    tool.move(input,dt);
    work.rise = tool.rise; work.back = tool.back;
    work.yaw = angleDelta(camera.yaw, (tool.point.angle ?? 0) + (tool.side || camera.side)*tool.angle);
    work.pitch = tool.pitch * DEG - camera.pitch;
  }
  if (!mount) work.exitSide = 0;
  const focus = mount ? 1-smooth(1.36,mount.spec.rider.leap-.04,-mount.transfer) : tool || fish ? 1 : 0;
  const folding = work.shore && !fish && !player.dead && !player.rolling && !player.aiming;
  if (dt > 0) smoothDamp(work, focus, mount ? .18 : leaving ? .24 : fish ? .29 : folding ? .228 : .135, dt);
  if (!fish && work.value < .002) work.shore = null;
  if (leaving && work.value < .002) work.mount = null;
  return !!(fish || mount);
}

export function placeWork(camera, focus) {
  const { work } = camera;
  if (work.mount && focus) {
    const v = work.mount.displayPose ?? work.mount;
    camera.hand.x += (v.x+Math.sin(v.yaw)*work.center-camera.hand.x)*focus;
    camera.hand.z += (v.z+Math.cos(v.yaw)*work.center-camera.hand.z)*focus;
    camera.hand.y += (v.y+work.rise-camera.hand.y)*focus;
  } else if (work.shore && focus) {
    const dir = work.shore.yaw, center = work.center;
    camera.hand.x += (camera.anchor.x+Math.sin(dir)*center-camera.hand.x)*focus;
    camera.hand.z += (camera.anchor.z+Math.cos(dir)*center-camera.hand.z)*focus;
    camera.hand.y += (camera.anchor.y-camera.n.pivot+work.rise-camera.hand.y)*focus;
  } else camera.hand.y += work.rise * focus;
}
