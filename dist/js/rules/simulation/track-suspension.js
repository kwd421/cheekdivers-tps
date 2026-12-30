import { clamp, smoothDamp } from "../../engine/lib/math/scalar.js";
import { groundSurfaceHeight } from "../../engine/world/landscape-rules.js";

// A network host may have just the height recipe, without the rendered
// contact mesh. Reconstruct the same one-metre triangles as raid physics.
// Ramps and bridge decks keep the world's ordinary floor priority.
export function trackGround(world) {
  const { space } = world;
  if (space.groundSurfaceHeight) return (x, z) => world.surfaceHeightAt(x, z);
  const { width, depth, height } = space, floor = {};
  const cols = Math.round(width), rows = Math.round(depth);
  const vertex = i => height((i % (cols + 1)) * width/cols - width/2,
    Math.floor(i / (cols + 1)) * depth/rows - depth/2);
  return (x, z) => {
    if (world.surfaces.length && world.floorAt(x, z, floor).surface) return floor.y;
    return groundSurfaceHeight(x, z, width, depth, cols, rows, vertex);
  };
}

// Fit a plane over both wheel rows, then let the high contacts carry
// the hull where the suspension would otherwise bottom out. A renderer
// springs toward this pose and fits the wheels. A stationary gun reads
// the settled pose directly, with no scene graph or per-frame geometry.
export function trackSuspension(spec, sides = [-1, 1].map(sign =>
  ({ x: sign * spec.offset, ground: new Float64Array(spec.wheels.length) }))) {
  const frame = { pitch: 0, roll: 0, lift: 0 };
  const { wheels, compression, droop, response } = spec;
  const n = wheels.length, mid = wheels.reduce((a,b) => a+b,0)/n;
  const zz = wheels.reduce((a,z) => a+(z-mid)**2,0);
  const spring = () => ({ value:0, rate:0 });
  const heave = spring(), pitch = spring(), roll = spring();
  let settling = false;
  function follow(s, target, dt, reset) {
    if (reset || (Math.abs(target-s.value) < 1e-5 && Math.abs(s.rate) < 1e-4)) {
      s.rate = 0;
      return s.value = target;
    }
    settling = true;
    return smoothDamp(s,target,response,dt);
  }
  // Raise the row over a hump instead of pulling its belly down into
  // a trough. The return spring can hang a wheel over a deep hole.
  function support(side, slope) {
    let peak = -Infinity, sum = 0;
    for (let i=0; i<n; i++) {
      const h = side.ground[i]-wheels[i]*slope;
      sum += h;
      peak = Math.max(peak,h);
    }
    return Math.max(sum/n,peak-compression*.80);
  }
  function pose(at, travel, sample, dt, reset) {
    settling = false;
    // Carry the spring along its previous plane. Coasting down a steady
    // grade should not leave the wheels hanging at full droop.
    if (!reset) heave.value += travel.along*pitch.value + travel.across*roll.value;
    const sin = Math.sin(travel.yaw), cos = Math.cos(travel.yaw);
    let zy = 0;
    for (const side of sides) {
      const x = side.x;
      for (let i=0; i<n; i++) {
        const z = wheels[i];
        const y = sample(at.x + x*cos + z*sin, at.z - x*sin + z*cos);
        // A distant floor over a ledge can't pull a wheel down endlessly.
        const h = Number.isFinite(y) ? clamp(y-at.y,-1,1) : 0;
        side.ground[i] = h;
        zy += h*(z-mid);
      }
    }
    const slope = clamp(zy/(2*zz),-.50,.50);
    const left = support(sides[0],slope), right = support(sides[1],slope);
    const cross = clamp((right-left)/(2*spec.offset),-.45,.45);
    const y = follow(heave, at.y+clamp((left+right)*.5,-.19,.26),dt,reset);
    const zTilt = follow(pitch,slope,dt,reset), xTilt = follow(roll,cross,dt,reset);
    const tilt = Math.atan(xTilt), bank = -Math.atan(zTilt*Math.cos(tilt));
    const c = Math.cos(tilt), s = Math.sin(tilt), cp = Math.cos(bank), sp = Math.sin(bank);
    const normalY = c*cp;
    frame.pitch = bank; frame.roll = tilt;
    // Project the actual footprint of a tilted chassis. The stop on
    // compression takes load immediately; rebound is spring-damped.
    let stop = -.22;
    for (const side of sides) {
      for (let i=0; i<n; i++) {
        const u = side.x*c + wheels[i]*s*sp, v = wheels[i]*cp;
        const h = Math.abs(bank)+Math.abs(tilt) > .04
          ? sample(at.x+u*cos+v*sin,at.z-u*sin+v*cos)-at.y : side.ground[i];
        const base = side.x*s - wheels[i]*sp*c;
        const clearance = (Number.isFinite(h) ? h : side.ground[i])-base;
        side.ground[i] = clearance;
        stop = Math.max(stop,clearance-compression/normalY);
      }
    }
    frame.lift = Math.min(.28,Math.max(y-at.y,stop));
    for (const side of sides) {
      if (!side.loop) continue;
      for (let i=0; i<n; i++) {
        const travel = (side.ground[i]-frame.lift)*normalY;
        side.lift[i] = clamp(travel,-droop,compression);
      }
      side.loop.fit(side.lift);
    }
  }
  return { pose, frame, get settling() { return settling; } };
}
