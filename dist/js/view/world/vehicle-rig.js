import * as THREE from "three";
import { cloneSharingTextures } from "../../engine/core/material-clone.js";
import { vehicleShake } from "../../rules/game/vehicle-drive.js";
import { rigGait, poseGait, measureTravel, animateTracks } from "./vehicle-gait.js";
import { supportDeployableModel, aimDeployable } from "../combat/support-deployable-models.js";
import { WreckPart } from "./wreck-part.js";
import { cloudField } from "../../engine/render/cloud-field.js";

// A vehicle model's moving parts (content/world/vehicles.js), for every copy
// of it wherever it is: the wheels roll by the distance its group moved
// along its nose and the front ones steer by how it turned, so whoever moves
// the group (the player's car posed by world-query.js, an enemy pattern's
// hazard posed by enemy-patterns-view.js) needs no call of its own. A car
// the rules hold (group.userData.vehicleState, rules/game/vehicle-drive.js)
// gives its own steer, brakes, engine, doors and HP instead. Legs, a saddle
// and a rider's seat in place of wheels: vehicle-gait.js.
// Lamps are glows, not scene lights: a light costs every pixel every frame
// on the iGPU and adding one recompiles every shader (grenades-view.js).
const DARK = 0.5; // daylight below which a running car's headlamps are on (trial)
const TAIL_DIM = 0.35; // tail lamps with the headlamps, before the brake
const LAMP = 0.5; // m across a lamp's glow
const GROUND = 0.06; // m above the ground the head lamps' light lies
const POOL_ROWS = 24, POOL_COLUMNS = 17; // tessellation of each lamp's soft fan
const rigs = new Set();
let clock = 0;

const glowTexture = (() => {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d"), fade = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, "rgba(255,255,255,1)");
  fade.addColorStop(0.4, "rgba(255,255,255,.6)");
  fade.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
})();
// A lamp's glow faces the camera (seen from above, a lamp's own face is edge-on).
const sprite = (color) => new THREE.SpriteMaterial({ color, map: glowTexture, transparent: true,
  blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
const MATERIALS = glowTexture && {
  head: sprite(0xfff1cc),
  tail: sprite(0xff2a1a),
  // Additive, without depth writes. Front/back draw order cannot change the sum.
  beam: new THREE.MeshBasicMaterial({ color: 0xffe7b0, vertexColors: true, transparent: true, forceSinglePass: true,
    blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -2 }),
};
if (MATERIALS) for (const m of Object.values(MATERIALS)) m.userData.shared = true;

// Tint a wreck in place. A spare material saved before SceneLook applies
// would bypass the map's grade and link a new shader at the moment of impact.
// Each car owns its paint, shared by its doors, wheels and detail levels.
// WorldVisibility replaces these materials on early loads, then restores
// them on disposal. Keep the mesh slots so both routes see the same wreck.
function vehiclePaint(group) {
  const slots = [], copies = new Map(), burnt = { value: false }, heat = { value: 0 };
  function paint(source, mesh, index) {
    if (!source?.color) return source;
    let copy = copies.get(source);
    if (!copy) {
      copy = cloneSharingTextures(source);
      copy.userData.shared = false;
      copy.onBeforeCompile = source.onBeforeCompile;
      copy.customProgramCacheKey = source.customProgramCacheKey;
      // Coated glass reflects the sky independently of the paint colour.
      // Reuse the same linked shader on impact and leave only sooty diffuse.
      if (source.userData.packedSurface) {
        const key = source.customProgramCacheKey();
        copy.customProgramCacheKey = () => key + "|vehicle-glass";
        copy.onBeforeCompile = (shader, renderer) => {
          source.onBeforeCompile(shader, renderer);
          shader.uniforms.vehicleBurnt = burnt;
          shader.uniforms.wreckHeat = heat;
          shader.uniforms.wreckField = { value: cloudField().texture };
          const pos = "varying vec3 vPanel;\n";
          shader.vertexShader = pos + shader.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvPanel = position;");
          shader.fragmentShader = pos + "uniform bool vehicleBurnt; uniform float wreckHeat; uniform sampler2D wreckField;\n"
            + shader.fragmentShader.replace("#include <opaque_fragment>", `
              if (vehicleBurnt) {
                outgoingLight = max(reflectedLight.directDiffuse, reflectedLight.indirectDiffuse);
                vec2 grain = texture2D(wreckField, vPanel.xz * .24 + vec2(.11,.27) * vPanel.y).rg;
                float ash = grain.x * .68 + grain.y * .32;
                float rim = 1. - clamp(dot(normalize(vViewPosition), normal), 0., 1.);
                vec3 steel = vec3(.070,.104,.133) * (.1 + .55 * smoothstep(.5,.71,ash) + .43 * rim * rim);
                float seam = 1. - smoothstep(.0,.075, abs(ash - .42));
                outgoingLight = outgoingLight * (.19 + 1.4 * ash) + steel
                  + vec3(.966,.13,.007) * wreckHeat * (.07 + .55 * seam * seam + .25 * rim * rim);
              }
              #include <opaque_fragment>
            `);
        };
      }
      copies.set(source, copy);
    }
    slots.push({ mesh, index, copy, color: source.color });
    return copy;
  }
  group.traverse(o => {
    if (!o.isMesh) return;
    if (o.material.transparent) o.castShadow = false;
    o.material = Array.isArray(o.material) ? o.material.map((m, i) => paint(m, o, i)) : paint(o.material, o);
  });
  return { slots, burnt, heat };
}

function part(group, geometry, material, at) {
  const mesh = geometry ? new THREE.Mesh(geometry, material) : new THREE.Sprite(material);
  if (!geometry) mesh.scale.setScalar(LAMP);
  mesh.position.set(...at);
  mesh.castShadow = mesh.receiveShadow = false;
  mesh.userData.noOutline = true;
  group.add(mesh);
  return mesh;
}

// After the model is in group: find its parts and add the lamps. clips: its GLB's.
export function rigVehicle(group, spec, clips = []) {
  const nodes = new Map();
  group.traverse((o) => { if (o.name && !nodes.has(o.name)) nodes.set(o.name, o); });
  const wheels = (spec.wheels || []).map((w, index) => {
    const node = nodes.get(w.node);
    return node && { spec: w, node, index, rest: node.position.y,
      track: w.steer ? null : new THREE.Vector3(), marking: false, dustTravel: 0 };
  }).filter(Boolean);
  for (const w of wheels) w.node.rotation.order = "YXZ";
  const body = nodes.get(spec.body) || null;
  // Include the mounted weapon in this vehicle's prewarmed set of finishes.
  const sentry = spec.sentry?.look ? supportDeployableModel(spec.sentry.look, spec.sentry) : null;
  if (sentry) {
    sentry.position.set(spec.sentry.at[0], spec.sentry.floor, spec.sentry.at[2]);
    (body ?? group).add(sentry);
  }
  const shell = vehiclePaint(group);
  const doors = (spec.doors || []).map((d) => {
    const node = nodes.get(d.node);
    // Keep a separately exported hinge on the shaking body, in its rest pose.
    if (node && body && node.parent === body.parent) {
      // Preserve the part LOD traversal order. The first part picks the level.
      const siblings = node.parent.children, first = siblings.indexOf(node) < siblings.indexOf(body);
      body.attach(node);
      if (first) body.children.unshift(body.children.pop());
    }
    return node && { spec: d, node, closed: node.rotation.y, roll: node.rotation.z, pitch: node.rotation.x };
  });
  // Lamps need a canvas texture (none under Node tests).
  const lamps = MATERIALS ? spec.lamps || {} : {}, rig = { group, spec, wheels, doors, shell, steer: 0, speed: 0, last: null,
    body, sentry, steering: nodes.get(spec.seats?.[0]?.steering), bodyRest: body?.position.y, broken: false, wreckTime: 0,
    head: (lamps.head || []).map((at) => part(group, null, MATERIALS.head.clone(), [at[0], at[1], at[2] + 0.05])),
    tail: (lamps.tail || []).map((at) => part(group, null, MATERIALS.tail.clone(), [at[0], at[1], at[2] - 0.05])) };
  rig.legs = rigGait(group, spec, clips, nodes);
  // The exposed mount comes off when the hull breaks.
  if (wheels.length) {
    rig.looseWheel = new WreckPart(wheels[0].node, {
      at: [5.1, .115, .25], rotation: [0, -.34, Math.PI / 2], flight: 1.21, turns: -2,
    });
    if (rig.sentry) rig.looseMount = new WreckPart(rig.sentry, {
      pivot: 1.26, at: [-.24, .29, -5.16], rotation: [0, -.3, Math.PI / 2], flight: 1.34, turns: -1,
    });
  }
  rig.pools = (lamps.beam ? lamps.head || [] : []).map(at => lightPool(group, lamps.beam, at));
  // exposeForWarmup shows hidden meshes and sprites during shader warmup.
  rig.lamps = [...rig.head, ...rig.tail, ...rig.pools.map(pool => pool.mesh)];
  for (const m of rig.lamps) m.visible = false;
  group.userData.rig = rig;
  rigs.add(rig);
}

// Each fan leaves its own lamp, widens with angle, and settles onto the
// ground by peak metres. Smooth angular/range falloff avoids a hard wedge.
// Rays start at the lamp too; only its own body is excluded from blocking.
function lightPool(group, beam, at) {
  const { length, spread, peak, strength } = beam;
  const positions = new Float32Array(POOL_ROWS * POOL_COLUMNS * 3), base = new Float32Array(POOL_ROWS * POOL_COLUMNS);
  const index = [];
  for (let r = 0; r < POOL_ROWS; r++) for (let c = 0; c < POOL_COLUMNS; c++) {
    const i = r * POOL_COLUMNS + c, ahead = r / (POOL_ROWS - 1) * length,
      side = c / (POOL_COLUMNS - 1) * 2 - 1, angle = side * spread;
    const settle = THREE.MathUtils.smoothstep(ahead, 0, peak);
    positions.set([at[0] + Math.sin(angle) * ahead, THREE.MathUtils.lerp(at[1], GROUND, settle),
      at[2] + Math.cos(angle) * ahead], i * 3);
    const along = 1 - THREE.MathUtils.smoothstep(ahead, 0, length);
    base[i] = (1 - THREE.MathUtils.smoothstep(Math.abs(side), 0, 1)) * along * strength;
    if (r && c) index.push(i - POOL_COLUMNS - 1, i - 1, i - POOL_COLUMNS, i - POOL_COLUMNS, i - 1, i);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(base.length * 3), 3));
  geometry.setIndex(index);
  const mesh = part(group, geometry, MATERIALS.beam.clone(), [0, 0, 0]);
  mesh.renderOrder = 2;
  // Culled by its bounds, refitted as it follows the ground (shine). The
  // loading warmup unculls everything, so it still links there.
  const pool = { mesh, base, at, beam, local: positions.slice(), reach: new Float32Array(POOL_COLUMNS).fill(1) };
  shine(pool, group, null);
  return pool;
}

const scratch = new THREE.Vector3(), from = new THREE.Vector3(), to = new THREE.Vector3();
const toCar = new THREE.Matrix4();
// Lays the light on the ground under it (ground.height) and stops each of
// its rays at the first thing in the way (ground.blocked: 0..1 or null).
function shine(pool, group, ground) {
  const { mesh, base, local, reach, at, beam } = pool, position = mesh.geometry.attributes.position, color = mesh.geometry.attributes.color;
  if (ground) {
    from.set(...at).applyMatrix4(group.matrixWorld);
    for (let c = 0; c < POOL_COLUMNS; c++) {
      const far = (POOL_ROWS - 1) * POOL_COLUMNS + c;
      to.set(local[far * 3], 0, local[far * 3 + 2]).applyMatrix4(group.matrixWorld);
      to.y = ground.height(to.x, to.z) + GROUND;
      reach[c] = ground.blocked(from, to, group.userData.vehicleState?.collider) ?? 1;
      position.setY(far, to.applyMatrix4(toCar).y);
    }
  }
  for (let r = 0; r < POOL_ROWS; r++) for (let c = 0; c < POOL_COLUMNS; c++) {
    const i = r * POOL_COLUMNS + c, t = r / (POOL_ROWS - 1);
    if (ground && r < POOL_ROWS - 1) {
      scratch.set(local[i * 3], 0, local[i * 3 + 2]).applyMatrix4(group.matrixWorld);
      scratch.y = r === 0 ? from.y : THREE.MathUtils.lerp(from.y, ground.height(scratch.x, scratch.z) + GROUND,
        THREE.MathUtils.smoothstep(t * beam.length, 0, beam.peak));
      position.setY(i, scratch.applyMatrix4(toCar).y);
    }
    // Past the first thing in its way, a ray's light is gone (a row's fade).
    const lit = base[i] * THREE.MathUtils.smoothstep(reach[c] - t, 0, 1 / (POOL_ROWS - 1));
    color.setXYZ(i, lit, lit, lit);
  }
  position.needsUpdate = color.needsUpdate = true;
  mesh.geometry.computeBoundingSphere();
}

// Once a frame, after everything that moves vehicles has run. daylight 0..1
// (view/game/player-vision.js); ground: { height(x, z), blocked(from, to) }
// for the head lamps' light (none: it lies flat and unblocked).
export function animateVehicles(dt, daylight = 1, ground = null) {
  clock += dt;
  animateTracks(dt, ground?.contact ?? ground?.height);
  for (const rig of rigs) {
    const { group } = rig;
    // Gone from the scene (a hazard run over, a raid's map closed): forgotten.
    let top = group;
    while (top.parent) top = top.parent;
    if (!top.isScene) { rig.sentry?.flash?.dispose(); rigs.delete(rig); continue; }
    const state = group.userData.vehicleState;
    group.visible = !state?.stowed;
    if (!group.visible || state?.broken) rig.sentry?.flash?.show(Infinity);
    if (!group.visible) {
      // A recalled car must not join its last skid to the new landing.
      for (const w of rig.wheels) w.marking = false;
      continue;
    }
    group.updateWorldMatrix(true, false);
    const at = scratch.setFromMatrixPosition(group.matrixWorld), e = group.matrixWorld.elements;
    const yaw = Math.atan2(e[8], e[10]);
    const { along, turn } = measureTravel(rig, at, yaw);
    pose(rig, state, along, turn, dt, daylight, ground);
    if (ground?.marks?.group.parent === top) ground.marks.record(rig, state, dt);
  }
  ground?.marks?.draw(dt);
}

// A frame turns a wheel at most this share of its rim pattern's repeat
// (spec.spokes): faster, its holes seemed to stand still or turn back
// (user 2026-12-19: "the holes sometimes do not turn").
const SPOKE_STEP = 0.3;

function pose(rig, state, along, turn, dt, daylight, ground) {
  const { spec } = rig;
  const motion = state?.displayPose ?? state;
  const broken = Boolean(state?.broken), wreck = broken && rig.wheels.length > 0;
  if (!wreck && rig.broken) {
    rig.looseWheel?.restore();
    rig.looseMount?.restore();
  }
  const age = rig.wreckTime = wreck ? rig.wreckTime + dt : 0;
  rig.shell.heat.value = wreck && age < 5.3 ?
    (1 - age / 5.3) * (.62 + .13 * Math.sin(21 * age) + .6 * Math.max(0, 1 - age * 2)) : 0;
  // Suspended wheels do not roll with the aircraft's forward travel.
  if (motion?.carried) along = turn = rig.speed = 0;
  if (rig.contact) rig.contact.visible = !motion?.carried && !state?.tipped;
  if (rig.sentry && !state?.broken) {
    aimDeployable(rig.sentry, motion?.aimYaw ?? 0, motion?.aimElevation ?? spec.sentry.rest);
    rig.sentry.feedStep?.(dt);
  }
  rig.speed += (along / Math.max(dt, 1e-4) - rig.speed) * Math.min(1, dt * 8);
  const moving = Math.abs(rig.speed) > 0.5;
  // Free-moving: the wheels point the way it turned over what it rolled.
  const wheelbase = state?.wheelbase || 2.6;
  const steer = state ? motion.steer
    : Math.abs(along) > 1e-3 ? Math.max(-0.6, Math.min(0.6, Math.atan(wheelbase * turn / along))) : rig.steer;
  rig.steer += (steer - rig.steer) * Math.min(1, dt * 12);
  // The driver looks along +Z. Positive steering lowers the left hand.
  if (rig.steering) {
    rig.steering.rotation.z = -rig.steer * 1.25;
    if (!rig.steering.matrixAutoUpdate) rig.steering.updateMatrix();
  }
  // Feet turning it (half its length round, m/s): a creature turning on the spot steps.
  rig.spin = (rig.spin || 0) + (Math.abs(turn) / Math.max(dt, 1e-4) * spec.d / 2 - (rig.spin || 0)) * Math.min(1, dt * 8);
  poseGait(rig, rig.speed, Boolean(state?.occupied), dt, rig.spin, !broken && !motion?.carried && ground?.tread);
  let lift = 0;
  for (const w of rig.wheels) {
    const travel = motion?.lifts?.[w.index] ?? 0;
    lift += travel;
    if (wreck && w === rig.wheels[0]) {
      rig.looseWheel.pose(age, rig.group, ground?.height);
      continue;
    }
    w.node.position.y = w.rest + travel;
    const most = spec.spokes ? SPOKE_STEP * 2 * Math.PI / spec.spokes : Infinity;
    w.spin = (w.spin || 0) + Math.max(-most, Math.min(most, along / w.spec.radius));
    w.node.rotation.set(w.spin, w.spec.steer ? rig.steer : 0, 0);
    if (!w.node.matrixAutoUpdate) w.node.updateMatrix();
  }
  // Keep the contact shadow on the wheel plane as the chassis heaves.
  if (rig.contact && rig.wheels.length) {
    rig.contactRest ??= rig.contact.position.y;
    rig.contact.position.y = rig.contactRest + lift / rig.wheels.length;
    if (!rig.contact.matrixAutoUpdate) rig.contact.updateMatrix();
  }
  const burst = wreck ? 1 - Math.exp(-age * 6) * Math.cos(age * 16) : 0;
  rig.doors.forEach((door, i) => {
    if (!door) return;
    const t = motion?.doors?.[i] ?? 0, eased = t * t * (3 - 2 * t);
    door.node.rotation.y = door.closed + door.spec.open * (wreck ? (i ? .85 / i : 1.49) * burst : eased);
    door.node.rotation.x = door.pitch - (i ? .22 : .49) * burst;
    door.node.rotation.z = door.roll + door.spec.open * (i ? .13 : .34) * burst;
    if (!door.node.matrixAutoUpdate) door.node.updateMatrix();
  });
  const running = state ? state.engineOn : moving;
  const braking = state ? motion.braking ?? state.braking : moving && rig.speed * rig.lastSpeed > 0 && Math.abs(rig.speed) < Math.abs(rig.lastSpeed ?? 0) - 0.5 * dt;
  rig.lastSpeed = rig.speed;
  const lit = !wreck && running && daylight < DARK;
  for (const m of rig.head) m.visible = lit;
  // Both fans share the matrix just refreshed in animateVehicles. Calling
  // worldToLocal at every vertex also refreshed the car and all its parents.
  if (lit && ground && rig.pools.length) toCar.copy(rig.group.matrixWorld).invert();
  for (const pool of rig.pools) {
    pool.mesh.visible = lit;
    if (lit && ground) shine(pool, rig.group, ground);
  }
  for (const m of rig.tail) {
    m.visible = !wreck && (braking || lit);
    m.material.opacity = braking ? 1 : TAIL_DIM;
  }
  if (rig.body) {
    // Settle the body onto the collapsed front corner. Leave the physics
    // root, contact plane and replicated suspension travel untouched.
    if (rig.wheels.length && !wreck && rig.broken) rig.body.position.y = rig.bodyRest;
    if (wreck) {
      const kick = Math.max(0, 1 - age / .65), hop = 4 * kick * (1 - kick);
      const settle = Math.min(1, age / .65);
      const rebound = Math.max(0, 1 - Math.abs(age - .75) * 10);
      rig.body.position.y = rig.bodyRest + .48 * hop + .09 * rebound - .105 * settle;
      rig.body.rotation.x = .069 * settle - .18 * hop;
      rig.body.rotation.z = -.162 * settle + .19 * hop + .06 * rebound;
    } else vehicleShake(motion, rig.body.rotation, clock, motion?.engineOn ?? running);
    if (!rig.body.matrixAutoUpdate) rig.body.updateMatrix();
  }
  if (wreck) rig.looseMount?.pose(age, rig.group, ground?.height);
  // Broken, darker; called in again whole (combat/support-cover.js), as it was.
  if (broken !== rig.broken) {
    rig.broken = broken;
    if (rig.sentry) rig.sentry.visible = !rig.broken || !!rig.looseMount;
    rig.shell.burnt.value = wreck;
    for (const { mesh, index, copy, color } of rig.shell.slots) {
      copy.color.copy(color).multiplyScalar(wreck ? .055 : rig.broken ? .35 : 1);
      const live = index === undefined ? mesh.material : mesh.material[index];
      if (live !== copy) live.color.copy(copy.color);
    }
  }
}
