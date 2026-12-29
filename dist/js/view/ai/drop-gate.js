import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { DROP_GATE as art } from "../../content/actors/grey-machine.js";
import { metalPlates } from "../world/geometry/factory-weather.js";
import { groundDistance } from "../../engine/areas.js";
import { smooth } from "../../engine/lib/math/scalar.js";
import { paintedMetal } from "../actors/grey-appearance.js";
import { drawGate, dropVortex } from "../combat/warp-gate.js";

const rad = Math.PI / 180;
const cuts = 6; // 72 divisions around a complete rim
const polar = (radius, degrees) => new THREE.Vector2(radius * Math.cos(degrees * rad), radius * Math.sin(degrees * rad));

// Both textures use the same islands, inset to leave room for the mip chain.
// UV1 addresses the same rotating light as the throat. U runs around the
// bore and V measures how much of the disc a particular bevel sees.
const BRUSH = 0, POWDER = 1, SMOOTH = 2, CUT = 3;
function unwrap(g, surface, fullRing = false) {
  const { position: p, normal: n, uv } = g.attributes;
  const exposure = new THREE.BufferAttribute(new Float32Array(p.count*2), 2);
  for (let i = 0; i < p.count; i++) {
    const tile = surface(i);
    uv.setXY(i, .5*(tile%2 + .06 + .88*uv.getX(i)), .5*(1-(tile>>1) + .06 + .88*uv.getY(i)));
    const x = p.getX(i), y = p.getY(i), r = Math.hypot(x,y);
    const facing = -(x*n.getX(i) + y*n.getY(i))/r;
    const view = (1-smooth(414,506,r)) * Math.max(0, .26+.74*facing);
    const u = Math.atan2(y,x) / (2*Math.PI);
    exposure.setXY(i, fullRing && u < 0 ? u+1 : u, .25+.5*view);
  }
  g.setAttribute("uv1", exposure);
}

// Revolve the section in the drawing's XY plane. Split the UV at each
// twelfth turn, not the shading normal. The dark belt is recessed on edge.
function casing() {
  // Relief, finish, and the colour returned from the aperture on each lip.
  const half = [
    [art.bore, 0], [art.bore, 25, art.trim, SMOOTH, 1.3], [458, 31, art.joint, POWDER, .9],
    [462, 33, art.shell, CUT, 3.9], [490, 36, art.shell, BRUSH, 2.75], [504, 34, art.shell, BRUSH, 2.4],
    [513, 28, art.shell, CUT, 3.75], [art.rim, 23, art.joint, SMOOTH, 1.55],
    [art.rim, 8, art.shell, BRUSH, 1.95], [509, 5, art.joint, SMOOTH, 1], [509, 0, art.joint, POWDER, .65],
  ];
  const positions = [], normals = [], uv = [], colors = [], indices = [], finishes = [];
  for (const face of [-1, 1]) for (let j = 1; j < half.length; j++) {
    const [r0, z0] = half[j - 1], [r1, z1, color, finish, light] = half[j];
    const shade = new THREE.Color(color).multiplyScalar(light), length = Math.hypot(r1-r0, z1-z0);
    // Roll the inside and outside edges towards the face. A perpendicular
    // polished wall would leave a row of subpixel sun glints along the lip.
    const wall = r0 === r1 && finish === SMOOTH;
    const across = (z0-z1)/length * (wall ? .8 : 1), up = face*(wall ? .6 : (r1-r0)/length);
    for (let panel = 0; panel < 12; panel++) {
      for (let k = 0; k <= cuts; k++) {
        const angle = (panel+k/cuts)*Math.PI/6, c = Math.cos(angle), s = Math.sin(angle);
        const i = positions.length/3;
        positions.push(r0*c,r0*s,face*z0, r1*c,r1*s,face*z1);
        normals.push(across*c,across*s,up, across*c,across*s,up);
        uv.push(k/cuts, .5 + (j-6)*.05, k/cuts, .5 + (j-6)*.05 + length/256);
        colors.push(...shade, ...shade);
        finishes.push(finish, finish);
        if (k < cuts) {
          if (face > 0) indices.push(i,i+1,i+2, i+2,i+1,i+3);
          else indices.push(i,i+2,i+1, i+2,i+3,i+1);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(indices);
  g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  unwrap(g, i => finishes[i], true);
  return g;
}

function arc(radius, from, to) {
  const points = [], n = Math.ceil(Math.abs(to-from)*cuts/30);
  for (let i = 0; i <= n; i++) points.push(polar(radius, from + (to-from)*i/n));
  return points;
}

// Both faces have the same machined bevel. The mapping is local to one
// segment, so a fitting crossing the azimuth seam has no stretched triangles.
function plate(shape, depth, bevel, color, finish) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelThickness: bevel, bevelSize: bevel,
    bevelSegments: 1, curveSegments: 4 }).translate(0, 0, -depth/2);
  const { position: p, normal, uv } = g.attributes;
  const face = new THREE.Color(color), edge = new THREE.Color(art.joint), shade = new THREE.Color();
  const colors = new THREE.Float32BufferAttribute(new Float32Array(3*p.count), 3);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), cap = Math.abs(normal.getZ(i)) > .99;
    if (!cap) {
      const z = normal.getZ(i) + .64*Math.sign(p.getZ(i));
      const len = Math.hypot(normal.getX(i),normal.getY(i),z);
      normal.setXYZ(i,normal.getX(i)/len,normal.getY(i)/len,z/len);
    }
    // Cap triangles span arcs of equal radius. Use a planar island and
    // turn the U axis along the side walls, including the slot ends.
    const across = cap || Math.abs(normal.getX(i)) > Math.abs(normal.getY(i));
    uv.setXY(i, across ? .5 + y/656 : (x-300)/168, cap ? (460-x)/168 : .5 + p.getZ(i)/80);
    const gap = (finish === BRUSH ? art.bore : 427) - Math.hypot(x,y);
    const bounce = smooth(0,20,gap);
    shade.copy(cap ? face : edge).multiplyScalar(cap ? 1.65 + .68*bounce : 1.1);
    if (cap) shade.r *= 1 + .15*bounce;
    colors.setXYZ(i, shade.r, shade.g, shade.b);
  }
  g.setAttribute("color", colors);
  unwrap(g, i => Math.abs(normal.getZ(i)) > .99 ? finish : POWDER);
  return mergeVertices(g);
}

// Two rows are enough. The GPU interpolates between the unlit back of a
// plate and the incident radiance. Offset each gate independently.
function incidentLight() {
  const n = 256, pixels = new Uint8Array(2*n*4);
  for (let i = 0; i < n; i++) {
    const a = (i+.5)*2*Math.PI/n;
    const wave = .5+.5*Math.cos(3*a + .95*Math.sin(a) + .31*Math.sin(5*a));
    const light = .12 + .52*wave**2 + .36*wave**12;
    pixels.set([232*light, 24*light+69*light**4, 255*Math.sqrt(light), 255], (i+n)*4);
  }
  const map = new THREE.DataTexture(pixels, n, 2);
  map.wrapS = THREE.RepeatWrapping;
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.channel = 1;
  map.needsUpdate = true;
  return map;
}

// The insert and its small spill on the metal are one draw even without
// screen bloom. Bake in local units so they foreshorten with the slot.
const bar = Math.hypot(14,22);
function lampLens() {
  const w = 96, h = 64, pixels = new Uint8Array(w*h*4);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const d = Math.hypot(Math.max(0, Math.abs(i+.5-w/2)-bar/2), j+.5-h/2);
    const core = 1-smooth(2,4.6,d), glow = Math.exp(-d*d/119);
    pixels.set([255, 5+235*core, 236, 255*Math.min(1, core + .51*glow)], 4*(i+w*j));
  }
  const lens = new THREE.DataTexture(pixels, w, h);
  lens.generateMipmaps = true;
  lens.minFilter = THREE.LinearMipmapLinearFilter;
  lens.magFilter = THREE.LinearFilter;
  lens.needsUpdate = lens.userData.shared = true;
  return lens;
}

function hardware() {
  const seat = new THREE.Shape([...arc(454,-43,43), ...arc(427,41,-41)]);
  const leaf = new THREE.Shape([...arc(428,-39,39), polar(411,37), polar(411,35), polar(370,27),
    ...arc(411,18,-18), polar(370,-27), polar(411,-35), polar(411,-37)]);
  const lamps = [];
  for (const angle of [-27,27]) for (const side of [-1,1]) {
    const path = new THREE.Shape(), tilt = Math.atan2(22*side,14);
    path.absarc(385, 7*side, 6.6, tilt+Math.PI/2, tilt+1.5*Math.PI, false);
    path.absarc(399, 29*side, 6.6, tilt-Math.PI/2, tilt+Math.PI/2, false);
    const origin = new THREE.Vector2();
    leaf.holes.push(new THREE.Shape(path.getPoints(2).map(p => p.rotateAround(origin, angle*rad))));
    lamps.push(new THREE.PlaneGeometry(96,64).rotateZ(tilt).translate(392,18*side,16.25).rotateZ(angle*rad));
  }
  const support = plate(seat, 43, 2, art.trim, BRUSH);
  const cheek = plate(leaf, 29, 1.6, art.shoulder, CUT);
  const light = mergeGeometries(lamps);
  const body = [casing()], glass = [];
  for (const a of art.seats) {
    for (const piece of [support,cheek]) {
      const part = piece.clone().rotateZ(a*rad), uv = part.attributes.uv1;
      for (let i = 0; i < uv.count; i++) uv.setX(i,uv.getX(i)+a/360);
      body.push(part);
    }
    glass.push(light.clone().rotateZ(a*rad), light.clone().rotateX(Math.PI).rotateZ(a*rad));
  }
  const frame = mergeGeometries(body), indicators = mergeGeometries(glass);
  frame.userData.shared = indicators.userData.shared = true;
  const {surface,grain}=metalPlates();
  return { frame, indicators, surface, grain, lens: lampLens(), light: incidentLight() };
}

let parts;
export function dropGate() {
  parts ??= hardware();
  const mesh = new THREE.Group();
  mesh.name = "reinforcement-gate";
  const metal = paintedMetal(true);
  metal.userData.shared = false;
  metal.map = parts.grain;
  metal.normalMap = parts.surface;
  metal.emissiveMap = parts.light.clone();
  metal.addEventListener("dispose", () => metal.emissiveMap.dispose());
  metal.emissive.set(0xffffff);
  const body = new THREE.Mesh(parts.frame, metal);
  const lamps = new THREE.Mesh(parts.indicators, new THREE.MeshBasicMaterial({
    map: parts.lens, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  const aperture = dropVortex(metal.emissiveMap);
  aperture.scale.setScalar(art.bore + 1);
  mesh.add(body, lamps, aperture);
  const light = { at: mesh.position, color: new THREE.Color(0xff8deb), age: 0, radius: 0 };
  mesh.userData.pulse = { mesh, metal, lamps, aperture, light, age: 0, duration: 0, radius: 0, first: 0, last: 0 };
  return mesh;
}

const SETTLE = .94;
export function aimGate(pulse, at, flights, clearance) {
  const { mesh } = pulse;
  pulse.age = 0;
  pulse.first = pulse.last = at.time;
  pulse.radius = art.radius;
  for (const other of flights) {
    if (other === at) continue;
    const span = groundDistance(at, other);
    if (!span) pulse.last = Math.max(pulse.last, other.time);
    else pulse.radius = Math.min(pulse.radius, span * .47);
  }
  pulse.duration = pulse.last + SETTLE;
  // The flight reserves headroom above the feet. Put the lip just below
  // that plane so actors start inside the throat and fall through it.
  mesh.position.set(at.x, at.y - clearance - .35, at.z);
  mesh.rotation.set(71 * rad, at.yaw, 0, "YXZ");
  moveGate(pulse);
}

export function moveGate({ mesh, metal, aperture, lamps, light, age, radius, first, last }) {
  const begin = age - first, end = age - last;
  light.radius = 0;
  mesh.visible = begin > -2.35 && end < SETTLE;
  if (!mesh.visible) return;
  const t = Math.abs(end) < Math.abs(begin) ? end : begin;
  const opening = smooth(-2.35,-1.61,begin), closing = smooth(.36,SETTLE,end);
  const open = opening*(1-closing);
  const release = smooth(-.29,.01,t)*(1-smooth(.01,.48,t));
  const kick = Math.sin(Math.PI*opening) * .09;
  mesh.scale.setScalar(radius/art.rim * (open + kick));
  metal.emissiveMap.offset.x = 1.16*age/(2*Math.PI);
  metal.emissiveIntensity = 1.48 + .9*release + .56*(1-open);
  lamps.material.color.setScalar(1.32 + .36*release);
  if (t >= 0 && t < .63) {
    light.radius = radius * .88;
    light.age = Math.max(0, (t-.08)*.58);
  }
  drawGate(aperture, age, open, t);
}
