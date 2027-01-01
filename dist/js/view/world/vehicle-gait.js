import * as THREE from "three";
import { trackSuspension } from "../../rules/simulation/track-suspension.js";
import { angleDelta } from "../../engine/lib/math/scalar.js";

// Signed distances from the displayed transform. A second pose of the
// same frame, aiming the turret, and a sideways shove contribute no roll.
export function measureTravel(rig, at, yaw) {
  const last = rig.last ??= { x: at.x, z: at.z, yaw };
  const dx = at.x - last.x, dz = at.z - last.z;
  const jumped = Math.hypot(dx, dz) > 6, sin = Math.sin(yaw), cos = Math.cos(yaw);
  last.jumped = jumped;
  last.along = jumped ? 0 : dx * sin + dz * cos;
  last.across = jumped ? 0 : dx * cos - dz * sin;
  last.turn = jumped ? 0 : angleDelta(last.yaw, yaw);
  last.x = at.x;
  last.z = at.z;
  last.yaw = yaw;
  return last;
}

// The return run is fixed to the chassis. The contact run bends with
// the wheels, from the front to the rear. A monotone cubic keeps a
// height extreme on its wheel, without diving under its neighbours.
function trackLoop({path, wheels}) {
  const first = path[0], last = path[path.length-1];
  const knots = [last[0], ...wheels.slice().reverse(), first[0]];
  const heights = new Float64Array(knots.length), tangents = new Float64Array(knots.length);
  const points = path.map(([z,y]) => ({ z, y, start:0, end:0, dz:0, dy:0 }));
  // Keep both end wraps full-size. Hide length changes on the straight
  // upper run under the skirt, so the pitch on the ground stays constant.
  let takeup = 0;
  for (let i=1; i<path.length-1; i++) {
    if (path[i+1][0]-path[i][0] > path[takeup+1][0]-path[takeup][0]) takeup = i;
  }
  for (let i=1; i<knots.length; i++) {
    points.push({ z:(knots[i-1]+knots[i])*.5, y:0 });
    if (i < knots.length-1) points.push({ z:knots[i], y:0 });
  }
  let length = 0, origin = 0;
  function fit(lift) {
    heights[0] = last[1] + lift[lift.length-1];
    heights[heights.length-1] = first[1] + lift[0];
    for (let i=0; i<lift.length; i++) heights[i+1] = last[1] + lift[lift.length-1-i];
    let slope = 0;
    for (let i=1; i<knots.length; i++) {
      const next = (heights[i]-heights[i-1])/(knots[i]-knots[i-1]);
      tangents[i-1] = next*slope > 0 ? 2*next*slope/(next+slope) : 0;
      slope = next;
    }
    let k = path.length-1;
    for (let i=1; i<knots.length; i++) {
      points[k++].y = heights[i-1];
      points[k++].y = (heights[i-1]+heights[i])*.5 + (knots[i]-knots[i-1])*(tangents[i-1]-tangents[i])*.125;
    }
    points[0].y = heights[heights.length-1];
    let arc = 0;
    for (let i=0; i<points.length; i++) {
      const p = points[i], q = points[(i+1)%points.length];
      const dz = q.z-p.z, dy = q.y-p.y, d = Math.hypot(dz,dy);
      p.start = arc;
      p.end = arc += d;
      p.dz = dz/d;
      p.dy = dy/d;
      if (p.z >= 0 && q.z < 0) origin = p.start - p.z/p.dz;
    }
    if (!length) length = arc;
    const slack = length-arc;
    const top = points[takeup], scale = (top.end-top.start)/(top.end-top.start+slack);
    top.dz *= scale;
    top.dy *= scale;
    top.end += slack;
    for (let i=takeup+1; i<points.length; i++) {
      points[i].start += slack;
      points[i].end += slack;
    }
    origin += slack;
  }
  // Samples are consecutive along the loop, so each span is visited once.
  let cursor = 0;
  function at(s, out) {
    if (s < points[cursor].start) cursor = 0;
    while (cursor+1 < points.length && s >= points[cursor].end) cursor++;
    const p = points[cursor], t = s-p.start;
    out.z = p.z + t*p.dz;
    out.y = p.y + t*p.dy;
  }
  return { fit, at, get length() { return length; }, get origin() { return origin; } };
}

// One draw for every shoe and one for all road wheels. Pooled actors
// have their own matrices and travel, but share the two painted shapes.
const tracked = new Set();
export function animateTracks(dt, sample) {
  for (const rig of tracked) rig.update(dt,sample);
}
export function rigTracks(frame, root, spec, shapes, paint) {
  const { offset, links, wheels, wheelY, radius } = spec;
  const sides = [-1,1].map(sign => {
    const lift = new Float64Array(wheels.length), loop = trackLoop(spec);
    loop.fit(lift);
    return { sign, x:sign*offset, distance:0, angle:0, loop, lift, ground:new Float64Array(wheels.length) };
  });
  const pitch = sides[0].loop.length/links;
  const chassis = trackSuspension(spec,sides);
  function instances(name,shape,n) {
    const mesh = new THREE.InstancedMesh(shape,paint,n*2);
    mesh.name = name;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.receiveShadow = true;
    frame.add(mesh);
    return mesh;
  }
  const belt = instances("Track shoes",shapes.shoe,links);
  const rims = instances("Road wheels",shapes.wheel,wheels.length);
  // Break up the visual repeat at a whole pitch per frame.
  const color = new THREE.Color();
  for (let i=0; i<rims.count; i++) rims.setColorAt(i,color);
  for (let i=0; i<belt.count; i++) belt.setColorAt(i,color.setScalar(i%links%5 === 0 ? 1.48 : 1));
  const m = new THREE.Matrix4(), a = {y:0,z:0}, b = {y:0,z:0};
  const travel = { last:{}, active:false };
  function roll(along, turn) {
    let shoe = 0, wheel = 0;
    for (const side of sides) {
      const { loop, x, sign } = side, delta = along - x*turn;
      side.distance = THREE.MathUtils.euclideanModulo(side.distance+delta,loop.length);
      side.angle = (side.angle + delta/radius) % (2*Math.PI);
      let s = (side.distance+loop.origin)%loop.length;
      loop.at(s,a);
      for (let i=0; i<links; i++) {
        s += pitch;
        if (s >= loop.length) s -= loop.length;
        loop.at(s,b);
        const dz=b.z-a.z, dy=b.y-a.y, d=Math.hypot(dz,dy);
        m.set(1,0,0,x, 0,dz/d,dy,(a.y+b.y)*.5, 0,-dy/d,dz,(a.z+b.z)*.5, 0,0,0,1);
        belt.setMatrixAt(shoe++,m);
        a.y = b.y; a.z = b.z;
      }
      const sin = Math.sin(side.angle), cos = Math.cos(side.angle);
      for (let i=0; i<wheels.length; i++) {
        m.set(sign,0,0,x, 0,cos,-sign*sin,wheelY+side.lift[i], 0,sin,sign*cos,wheels[i], 0,0,0,1);
        rims.setMatrixAt(wheel++,m);
      }
    }
    rims.instanceMatrix.needsUpdate = belt.instanceMatrix.needsUpdate = true;
  }
  roll(0,0);
  for (const mesh of [belt,rims]) {
    mesh.computeBoundingSphere();
    mesh.boundingSphere.radius += pitch+Math.max(spec.compression,spec.droop);
  }
  const rig = {
    update(dt,sample) {
      if (!root.visible || !root.parent || !frame.visible) { travel.active = false; return; }
      const p = root.position, yaw = root.rotation.y, prev = travel.last;
      const moved = !travel.active || prev.x !== p.x || prev.z !== p.z || prev.yaw !== yaw || prev.y !== p.y;
      if (!moved && !chassis.settling && sample === travel.sample) return;
      if (!travel.active) { prev.x = p.x; prev.z = p.z; prev.yaw = yaw; }
      const last = measureTravel(travel,p,yaw);
      const reset = !travel.active || last.jumped || Math.abs(p.y-last.y) > 1;
      last.y = p.y;
      travel.sample = sample;
      travel.active = true;
      if (sample) {
        chassis.pose(p,last,sample,dt,reset);
        frame.rotation.set(chassis.frame.pitch,0,chassis.frame.roll,"ZXY");
        frame.position.y = chassis.frame.lift;
      }
      roll(last.along/Math.cos(frame.rotation.x),last.turn);
    },
    dispose() {
      tracked.delete(rig);
      for (const mesh of [belt,rims]) { mesh.removeFromParent(); mesh.dispose(); }
    },
  };
  tracked.add(rig);
  return rig;
}

// A vehicle on legs and one ridden in view (content/world/vehicles.js gait,
// saddle, rider), for vehicle-rig.js: its GLB's clips chosen by the speed it
// moves at, each with a stride played at speed / stride so the feet keep
// pace with the ground; its saddle (a morph and nodes) on while ridden; and
// where the rider's hips sit (the socket node).
const BLEND = 8; // 1/s: how fast one gait clip hands over to the next (trial)

// nodes: the model's nodes by name; clips: its GLB's.
export function rigGait(group, spec, clips, nodes) {
  const steps = (spec.gait || []).map((step) => {
    const clip = THREE.AnimationClip.findByName(clips || [], step.clip);
    return clip && { ...step, clip };
  }).filter(Boolean);
  const mixer = steps.length ? new THREE.AnimationMixer(group) : null;
  steps.forEach((step, i) => { step.action = mixer.clipAction(step.clip).play().setEffectiveWeight(i ? 0 : 1); });
  const socket = (spec.rider && nodes.get(spec.rider.socket)) || null;
  const palm = spec.rider?.palm && nodes.get(spec.rider.palm);
  const passes = palm && ["Lift","Leap"].map(name => {
    const action = mixer.clipAction(THREE.AnimationClip.findByName(clips, name));
    action.paused = true;
    action.clampWhenFinished = true;
    return action.setLoop(THREE.LoopOnce, 1);
  });
  const rest = socket && group.worldToLocal(socket.getWorldPosition(new THREE.Vector3()));
  return {
    restSeat: rest ? rest.toArray() : null,
    mixer, steps, palm, passes,
    feet: palm && [nodes.get("Ankle_R"),nodes.get("Ankle_L")],
    saddle: spec.saddle && { morph: spec.saddle.morph, nodes: spec.saddle.nodes.map((n) => nodes.get(n)).filter(Boolean), on: null },
    socket,
  };
}

// Once a frame: speed m/s along its nose (signed); ridden: someone on it;
// spin m/s its feet go turning it (turning on the spot it steps too).
export function poseGait(rig, speed, ridden, dt, spin = 0, tread) {
  const { mixer, steps, saddle, passes } = rig.legs;
  const transfer = passes && rig.group.userData.vehicleState?.transfer;
  if (passes) {
    const cue = transfer ? passes[transfer > 0 ? 0 : 1] : null;
    if (rig.legs.cue !== cue) {
      if (rig.legs.cue) {
        rig.legs.cue.stop();
        steps[0].action.setEffectiveWeight(1);
      }
      cue?.play();
      rig.legs.cue = cue;
    }
    if (cue) {
      for (const step of steps) step.action.setEffectiveWeight(0);
      cue.time = Math.abs(transfer);
      mixer.update(0);
      return;
    }
  }
  if (mixer) {
    const pace = Math.max(Math.abs(speed), spin), current = steps.reduce((on, step) => ((step.from ?? 0) <= pace ? step : on), steps[0]);
    for (const step of steps) {
      const weight = step.action.getEffectiveWeight();
      step.action.setEffectiveWeight(weight + ((step === current ? 1 : 0) - weight) * Math.min(1, dt * BLEND));
      if (step.stride) step.action.timeScale = (speed < 0 && -speed >= spin ? -pace : pace) / step.stride;
    }
    // Trigger on this copyʼs visible plant, including a pivot in place.
    const stride = rig.legs.feet && steps[1].action;
    const phase = stride && stride.time / steps[1].clip.duration;
    mixer.update(dt);
    if (stride && tread && stride.getEffectiveWeight() > .39) {
      const next = phase + dt*stride.timeScale/steps[1].clip.duration;
      const now = Math.floor(next*2-.56);
      if (Math.floor(phase*2-.56) !== now) {
        const side = (next < phase ? now+1 : now) & 1;
        tread(rig.legs.feet[side]);
      }
    }
  }
  if (saddle && saddle.on !== ridden) {
    saddle.on = ridden;
    // Its outlines (children marked outline) take the same morph.
    rig.group.traverse((o) => {
      const index = (o.userData.outline ? o.parent : o)?.morphTargetDictionary?.[saddle.morph];
      if (index !== undefined && o.morphTargetInfluences) o.morphTargetInfluences[index] = ridden ? 1 : 0;
    });
    for (const node of saddle.nodes) node.visible = ridden;
  }
}

// Where the rider's hips go (world), or null: a vehicle model's group.
export function riderSeat(group, out) {
  const socket = group?.userData.rig?.legs.socket;
  return socket ? socket.getWorldPosition(out) : null;
}
