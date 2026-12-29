import * as THREE from "three";
import { CALLS } from "../../content/calls.js";
import { MODEL_PROPS } from "../../content/world/model-props.js";
import { glowing } from "../../engine/core/bloom-pipeline.js";
import { canvasTexture } from "../../engine/world/materials.js";
import { fillModelSlots } from "../../engine/world/model-slots.js";
import { MeshEffectBatch, RibbonEffectBatch } from "../../engine/render/effect-batch.js";
import { planeAt } from "../../rules/combat/flyover-cast.js";
import { SkyLine } from "./sky-line.js";
import { createGunFlash } from "../fx/muzzle-flashes.js";

// A flyover call's plane and shots (rules/combat/flyover-cast.js; the Eagles,
// content/calls.js plane and run). The plane (its GLB, a model prop, 1 m
// long, nose +z, scaled to plane.length) flies the cast's course, nose on,
// leaning into its dive while it fires and climbing away after its last shot.
// A shell from its launch to its landing: a round or a rocket a streak from
// the plane to its spot (a sky line, as the snipe's: as wide on screen at
// any distance), a gold crayon falling on under the plane; the landing
// is the blast's own (grenades-view.js). Every plane, streak and bomb is made
// here, at load; a frame only moves them.
const STREAKS = 12, BOMBS = 8;
const ROUND = { width: 6, core: 0.38, world: 0.045, glow: 0xffa040, hot: 0xfffbe8, dot: 7, pull: 0.03, tail: 0.92 };
const ROCKET = { width: 14, core: 0.39, world: 0.17, glow: 0xf14c09, hot: 0xffeea6, dot: 13, tail: 0.49 };
// Length of a streak behind its head (m).
const LOOK = { round: 9, rocket: 1.8 };
const from = new THREE.Vector3(), head = new THREE.Vector3(), at = new THREE.Vector3();
const attitude = { pitch: 0, yaw: 0, roll: 0, rise: 0, pull: 0 };
const WAKE_POINTS = 9, wakeRotation = new THREE.Euler(), wing = new THREE.Quaternion();
const wingPath = () => Array.from({ length: WAKE_POINTS }, () => new THREE.Vector3());
const left = wingPath(), right = wingPath();

// Two belly hoists, each with a pair of webbing legs, cuffs and jaws.
// Fore/aft spacing: https://www.dvidshub.net/image/2105845/checking-load
const SLING_PARTS = 2 + 4 * 3;
const strap = new THREE.Color(0x343746), steel = new THREE.Color(0x505966), cuff = new THREE.Color(0xe79738);
const up = new THREE.Vector3(0, 1, 0), axis = new THREE.Vector3(), size = new THREE.Vector3();

// Blue from the scout's albedo, cyan and hot centre from the interceptor
// and attacker nozzles. Alpha blending keeps the blue visible against clouds.
const jetBlue = new THREE.Color(0x175ce2), jetScale = new THREE.Vector3();
export function jetExhaust(scene, jets, name) {
  // The submerged ground pass includes transparent rivers at order 3.
  // Airborne exhaust stays in front of it, including in a downward shot.
  const batch = new MeshEffectBatch(scene, new THREE.PlaneGeometry(), exhaustMaterial(), jets, { fixed: true, order: 4 });
  glowing(batch.mesh, 1.25);
  batch.mesh.name = name;
  batch.mesh.userData.groundProjectionReceiver = false;
  return batch;
}
function exhaustMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: false, vertexColors: true,
    uniforms: { cyan: { value: new THREE.Color(0x1ddcff) }, hot: { value: new THREE.Color(0xe2ffff) } },
    vertexShader: /* glsl */ `
      varying vec3 vJet;
      varying vec4 vTint;
      void main() {
        vec3 base = (modelViewMatrix * instanceMatrix[3]).xyz;
        vec3 trail = -(modelViewMatrix * instanceMatrix[2]).xyz;
        vec3 eye = isOrthographic ? vec3(0., 0., 1.) : normalize(-base);
        vec3 side = cross(trail, eye);
        float span = length(side);
        side = span > .0001 ? side / span : vec3(1., 0., 0.);
        // A full disc seen down the tailpipe, a tapered jet broadside.
        float pixel = (isOrthographic ? 1. : -base.z) / (540. * projectionMatrix[1][1]);
        float radius = max(length(instanceMatrix[0].xyz), 4.0 * pixel);
        vec2 corner = position.xy * 4.;
        vec3 pad = side * corner.x + cross(eye, side) * corner.y;
        vJet = vec3(corner.x, corner.y + uv.y * span / radius, span / radius);
        vTint = color;
        gl_Position = projectionMatrix * vec4(base + trail * uv.y + radius * pad, 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 cyan, hot;
      varying vec3 vJet;
      varying vec4 vTint;
      void main() {
        float y = clamp(vJet.y, 0., vJet.z), t = y / max(1., vJet.z);
        float radius = length(vec2(vJet.x, vJet.y - y));
        float shock = .5 + .5 * cos(t * 21.);
        float r = radius / ((1. - .58 * t) * (.88 + .22 * shock));
        float inner = (1. - smoothstep(.04, .48, r)) * (1. - t) * (.52 + .48 * shock);
        vec3 ink = mix(vTint.rgb, cyan, (1. - smoothstep(.10, .87, r)) * (1. - .77 * t));
        float alpha = 1. - smoothstep(.67, 1.27, r);
        alpha = max(alpha, .36 * (1. - smoothstep(.7, 2., radius)));
        gl_FragColor = vec4(mix(ink, hot, inner), vTint.a * alpha * (1. - smoothstep(.68, 1., t)));
        #include <colorspace_fragment>
      }`,
  });
}

// Our air-dropped take on 최상급 크레파스. Palette sampled from the shop
// screenshot at https://m.ruliweb.com/etcs/board/300143/read/68196804.
function goldCrayon() {
  // The rounded wax nib points down the flight tangent (+Z). Wrap the
  // checks by actual height so the bevels don't stretch them.
  const rings = [[0, -1.15], [.36, -1.15], [.41, -1.09], [.41, .50], [.31, .54], [.31, .88], [.23, 1.06], [0, 1.15]];
  const geo = new THREE.LatheGeometry(rings.map(([r, y]) => new THREE.Vector2(r, y)), 8);
  const { position, uv } = geo.attributes;
  for (let i = 0; i < position.count; i++) uv.setY(i, position.getY(i) / 2.3 + .5);
  const map = canvasTexture(120, 115, (ctx, width) => {
    const band = (y, h, a, b = a) => {
      for (let x = 0; x < width; x += 10) {
        ctx.fillStyle = x % 20 ? a : b;
        ctx.fillRect(x, y, 10, h);
      }
    };
    band(0, 16, "#ffea59");
    band(16, 14, "#f6ca2f");
    band(30, 3, "#b27000");
    band(33, 5, "#ffcf46");
    band(38, 3, "#c58913");
    band(41, 11, "#fff2b4", "#fbc654");
    band(52, 11, "#f9be42", "#ffedb6");
    band(63, 11, "#fad583", "#ed9d00");
    band(74, 11, "#e1822c", "#ffc75f");
    band(85, 11, "#fda34e", "#cd6814");
    band(96, 3, "#ffc05a");
    band(99, 5, "#de5410");
    band(104, 11, "#ef8724");
  });
  return { geometry: geo.rotateX(Math.PI / 2), material: new THREE.MeshLambertMaterial({ map }) };
}

export class FlyoverView {
  constructor(scene, players = 1, tracers) {
    this.tracers = tracers;
    this.planes = [];
    this.byKind = new Map();
    let lifts = 0;
    for (const [kind, call] of Object.entries(CALLS)) if (call.plane) {
      this.byKind.set(kind, Array.from({ length: players }, () => this.reserve(scene, call.plane)));
      if (call.run?.vehicle) lifts += players;
    }
    this.slings = new MeshEffectBatch(scene, new THREE.BoxGeometry(),
      new THREE.MeshLambertMaterial({ vertexColors: true }), SLING_PARTS * lifts, { fixed: true });
    this.slings.mesh.name = "Vehicle slings";
    this.slings.mesh.userData.groundProjectionReceiver = false;
    const jets = this.planes.reduce((n, plane) => n + plane.userData.jets.length, 0);
    this.exhaust = jetExhaust(scene, jets, "Eagle exhaust");
    this.streaks = Array.from({ length: STREAKS * players }, () => new SkyLine(scene, ROUND));
    this.wakes = RibbonEffectBatch.wake(scene, WAKE_POINTS, this.planes.length * 2, "Wingtip condensation");
    const crayon = goldCrayon();
    this.bombGeometry = crayon.geometry;
    this.bombMaterial = crayon.material;
    this.bombs = Array.from({ length: BOMBS * players }, () => {
      const mesh = new THREE.Mesh(this.bombGeometry, this.bombMaterial);
      mesh.visible = false; scene.add(mesh);
      return mesh;
    });
  }
  reserve(scene, plane) {
    const group = new THREE.Group(), model = new THREE.Group();
    const spec = MODEL_PROPS[plane.model];
    group.userData.jets = spec?.jets ?? [];
    group.userData.rack = spec?.rack;
    if (spec?.muzzle) {
      const gun = group.userData.gun = createGunFlash();
      gun.root.position.fromArray(spec.muzzle).multiplyScalar(plane.length);
      gun.setColors(["#ffae32", "#d6400c"]);
      gun.root.scale.setScalar(plane.length * .33);
      group.add(gun.root);
    }
    model.userData.modelSlot = { id: plane.model };
    model.scale.setScalar(plane.length);
    group.add(model); group.visible = false; scene.add(group);
    fillModelSlots(model);
    this.planes.push(group);
    return group;
  }
  engines(plane, { call, age }, pose) {
    const { speed, length, over, hover } = call.plane;
    let power = Math.min(1, .53 + .72 * pose.rise / (call.plane.path?.pass ?? speed) + .26 * pose.pull);
    if (hover) power *= Math.min(1, Math.max(over - age, age - over - hover.seconds, 0) * speed / (2 * hover.brake));
    for (const jet of plane.userData.jets) {
      at.fromArray(jet).multiplyScalar(length).applyQuaternion(plane.quaternion).add(plane.position);
      const r = Math.max(jet[3], .022) * length, pulse = Math.sin(age * 34 + jet[0] * 19);
      jetScale.set(r * 1.34, r * 1.34, r * (3 + 19 * power) * (1 + .08 * pulse));
      this.exhaust.add(at, plane.quaternion, jetScale, jetBlue, .84 + .13 * power + .03 * pulse);
    }
  }
  // The carried vehicle shares the level aircraft's course until release.
  // Wind the empty ends into their housings while it falls, before the
  // aircraft accelerates away. Only the cast clock is needed on a guest.
  lift(plane, run, elapsed) {
    const vehicle = MODEL_PROPS[run.vehicle]?.vehicle;
    if (!vehicle) return;
    const reel = THREE.MathUtils.smoothstep(elapsed, 0, .68), out = 1 - reel;
    const { position, quaternion } = plane;
    for (let end = -1; end <= 1; end += 2) {
      // Clear the cab and gun. The short jaws reach back under the bumpers.
      const z = end * (vehicle.d / 2 + .04);
      at.set(0, .10, z).applyQuaternion(quaternion).add(position);
      this.slings.add(at, quaternion, size.set(.69, .46, .36), steel);
      if (!out) continue;
      for (let side = -1; side <= 1; side += 2) {
        from.set(side * .15, .05, z).applyQuaternion(quaternion).add(position);
        head.set(side * (.15 + (vehicle.w * .32 - .15) * out),
          .05 - (run.hang - .51) * out, z + end * .46 * out * reel).applyQuaternion(quaternion).add(position);
        const span = axis.subVectors(from, head).length();
        wing.setFromUnitVectors(up, axis.normalize());
        at.lerpVectors(head, from, .5);
        this.slings.add(at, wing, size.set(.086, span, .071), strap);
        at.copy(head).addScaledVector(axis, .14);
        this.slings.add(at, wing, size.set(.135, .25, .125), cuff);
        at.set(0, 0, -end * .09 * out).applyQuaternion(quaternion).add(head);
        this.slings.add(at, quaternion, size.set(.185, .13, .30), steel);
      }
    }
  }
  // Reconstruct the last half second directly from the course. A skipped
  // frame or a fresh worker snapshot cannot leave a trail across the map.
  wake(c, eye, force) {
    const { length, path } = c.call.plane;
    const load = Math.min(1, force * 1.7);
    if (!path?.tip || load < .04 || c.age <= 0) return;
    const [x, y, z] = path.tip, span = Math.min(c.age, .52) / (WAKE_POINTS - 1);
    for (let i = 0; i < WAKE_POINTS; i++) {
      planeAt(c, c.age - span * i, at, attitude);
      wing.setFromEuler(wakeRotation.set(attitude.pitch, attitude.yaw, attitude.roll, "YXZ"));
      right[i].set(x, y, z).multiplyScalar(length).applyQuaternion(wing).add(at);
      left[i].set(-x, y, z).multiplyScalar(length).applyQuaternion(wing).add(at);
    }
    this.wakes.addFacing(left, eye, .115, .78 * load);
    this.wakes.addFacing(right, eye, .115, .78 * load);
  }
  // casts: the support state's (support-calls.js); camera: the view's.
  update(casts, camera) {
    for (const plane of this.planes.values()) plane.visible = false;
    this.exhaust.clear();
    this.slings.clear();
    this.wakes.clear();
    let streak = 0, bomb = 0, smoking = false;
    for (const c of casts) {
      const plane = this.byKind.get(c.kind)?.[c.owner ?? 0];
      if (!plane || !c.dir) continue;
      const { call, age, shells } = c;
      const previous = plane.userData.lastAge ?? age;
      plane.userData.lastAge = age;
      planeAt(c, age, plane.position, attitude);
      plane.rotation.set(attitude.pitch, attitude.yaw, attitude.roll, "YXZ");
      plane.visible = true;
      this.engines(plane, c, attitude);
      this.wake(c, camera.position, Math.max(Math.abs(attitude.roll), attitude.pull));
      const gun = plane.userData.gun;
      let last = -Infinity;
      for (const shell of shells) {
        if (gun && shell.launch <= age) last = shell.launch;
        // A dropped vehicle is drawn as itself (its rig, vehicle-rig.js).
        if (shell.shot === "vehicle") {
          this.lift(plane, call.run, age - shell.launch);
          continue;
        }
        if (age < shell.launch || age >= shell.time) continue;
        const u = (age - shell.launch) / (shell.time - shell.launch);
        planeAt(c, shell.launch, from, attitude);
        // The tracer starts at the muzzle's pose at release, even if the
        // nose is already metres farther along by the next displayed frame.
        const rack = plane.userData.rack;
        if (gun || rack && shell.shot === "rocket") {
          wing.setFromEuler(wakeRotation.set(attitude.pitch, attitude.yaw, attitude.roll, "YXZ"));
          if (gun) head.copy(gun.root.position);
          else head.set(Math.sign(shell.side ?? 0) * rack[0], rack[1], rack[2]).multiplyScalar(call.plane.length);
          from.add(head.applyQuaternion(wing));
        }
        at.set(shell.at.x, shell.at.y, shell.at.z);
        if (shell.shot === "bomb") {
          const mesh = this.bombs[bomb++];
          if (!mesh) continue;
          // Inherit both velocity components. Drag lets the aircraft
          // pull ahead while the bomb still lands on its assigned tick.
          const duration = shell.time - shell.launch, dy = attitude.rise * duration;
          const travel = (call.plane.path?.pass ?? call.plane.speed) * duration;
          const drag = travel - (at.x - from.x) * c.dir.x - (at.z - from.z) * c.dir.z;
          const fall = from.y + dy - at.y;
          head.lerpVectors(from, at, u);
          head.x += c.dir.x * drag * u * (1 - u);
          head.z += c.dir.z * drag * u * (1 - u);
          head.y = from.y + (dy - fall * u) * u;
          mesh.position.copy(head);
          mesh.rotation.set(Math.atan2(2 * fall * u - dy, travel - 2 * drag * u), attitude.yaw, 0, "YXZ");
          mesh.visible = true;
          continue;
        }
        const line = this.streaks[streak++];
        if (!line) continue;
        const look = shell.shot === "rocket" ? ROCKET : ROUND, length = LOOK[shell.shot] ?? LOOK.round;
        head.lerpVectors(from, at, u);
        line.look(look);
        line.end.copy(head);
        const distance = head.distanceTo(from);
        line.start.copy(head).addScaledVector(at.sub(from).normalize(), -Math.min(length, distance));
        if (look === ROCKET && previous < age) {
          // The pass speed, launch attitude and marked target can all vary.
          // Sample the actual segment, not the nominal speed at level flight.
          const moved = (age - Math.max(shell.launch, previous)) * from.distanceTo(shell.at) / (shell.time - shell.launch);
          this.tracers?.trail(head.addScaledVector(at, -length * .7), at, distance - length * .7, moved, .48, 24, 1.68);
          smoking = true;
        }
        line.show(camera);
      }
      gun?.show((age - last) * 2.3);
    }
    // The shared emitter may have ticked before support arrived this frame.
    // Upload both wings together without advancing the particle clock again.
    if (smoking) this.tracers?.smoke?.update(0);
    this.exhaust.flush();
    this.slings.flush();
    this.wakes.flush();
    for (let i = streak; i < this.streaks.length; i++) this.streaks[i].hide();
    for (let i = bomb; i < this.bombs.length; i++) this.bombs[i].visible = false;
  }
  dispose() {
    for (const plane of this.planes) {
      plane.userData.gun?.dispose();
      plane.removeFromParent();
    }
    for (const line of this.streaks) line.dispose();
    this.exhaust.dispose();
    this.slings.dispose();
    this.wakes.dispose();
    for (const mesh of this.bombs) mesh.removeFromParent();
    this.bombGeometry.dispose();
    this.bombMaterial.map.dispose();
    this.bombMaterial.dispose();
  }
}
