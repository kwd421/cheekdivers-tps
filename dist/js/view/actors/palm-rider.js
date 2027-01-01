import { Vector3 } from "three";
import { angleDelta, smooth } from "../../engine/lib/math/scalar.js";
import { actorFrame } from "../game/actor-snapshot.js";

const seat = new Vector3(), hand = new Vector3();
const bump = u => 4*u*(1-u);
const clamp = t => Math.max(0,Math.min(1,t));

// Read both contacts on this frame's animated skeleton. Only the player
// knows the real takeoff and landing spots, including uneven shorelines.
export function seatOnPalm(player, vehicle, rig) {
  const { root, view } = player, { palm, socket } = rig.legs;
  const { position, yaw: facing } = actorFrame(player), rider = vehicle.spec.rider;
  const v = vehicle.displayPose ?? vehicle, t = vehicle.transfer || 0;
  const motion = view.palmRide ||= {};
  // A closed trunk fully masks its occupant. Stop submitting hair,
  // robe and equipment that would otherwise poke through the bark.
  const closed = t > 2.217 || (t <= 0 && t > -.201);
  if (closed || motion.closed) root.visible = !closed;
  motion.closed = closed;
  motion.exit = t < 0;
  motion.palm = Math.abs(t) || rider.lift;
  motion.peek = motion.shut = motion.joy = motion.gasp = 0;
  const seated = t < 0 ? 1-smooth(.29,rider.launch,-t) : t ? smooth(1.37,1.87,t) : 1;
  motion.lap = .307*seated;
  socket.localToWorld(seat.set(0,.108,.015));
  seat.y -= rider.hip;
  root.position.copy(seat);
  root.rotation.set(0,v.yaw,0);
  if (closed) return;
  if (t > 0) {
    const u = clamp((t-.34)/(rider.contact-.34)), toHand = smooth(.30,rider.contact,t);
    const turn = smooth(.824,1.38,t), sit = smooth(1.416,1.89,t);
    palm.localToWorld(hand.set(-.273,-.351,.014));
    const yaw = v.yaw + Math.PI;
    root.rotation.y = yaw - (1-smooth(0,.23,t))*angleDelta(facing,yaw) - turn*Math.PI;
    root.position.lerpVectors(position,hand,toHand);
    root.position.y = position.y+(hand.y-position.y)*u + .68*bump(u);
    root.position.lerp(seat,sit);
    root.position.y += .058*bump(sit);
    motion.shut = .97*bump(smooth(.655,.842,t)) + .8*bump(smooth(1.777,2.054,t));
    motion.gasp = .86*bump(u);
    motion.joy = .71*bump(smooth(.89,1.61,t));
    motion.peek = -.55*bump(smooth(.59,1.24,t));
  } else if (t < 0) {
    const age = -t, wind = smooth(.28,.737,age);
    const u = clamp((age-rider.launch)/(rider.land-rider.launch));
    root.position.x += .91*Math.sin(v.yaw)*wind;
    root.position.z += .91*Math.cos(v.yaw)*wind;
    root.position.y -= .324*wind;
    if (u) {
      root.position.lerp(position,u);
      root.position.y += .872*bump(u);
    }
    motion.shut = bump(smooth(1.525,1.781,age));
    motion.gasp = .61*bump(smooth(.751,1.31,age));
    motion.joy = .7*bump(smooth(1.39,2,age));
    root.rotation.y += smooth(1.72,rider.leap,age)*angleDelta(v.yaw,facing);
  }
  view.model.rig.torso.visible = false;
  view.model.setPose("idle", 0, motion);
}
