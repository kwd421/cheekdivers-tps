import * as THREE from "three";
import { createCourierPose } from "./courier-pose.js";
import { niloToon } from "../../engine/render/actors/nilo-toon.js";
import { allowInstanceShader } from "../../engine/render/instance-shader.js";
import { SHADER_BASICS } from "../../engine/render/shader-basics.js";

// Shared cel-shading kit for characters, weapons and props: cel-shaded
// materials, inked outlines, hair locks, a painted face cap and the pose
// adjustment for their narrow bodies. Builders take plain arrays so each
// character file reads as a list of shapes.
export const sphere = new THREE.SphereGeometry(1, 32, 20);
sphere.userData.shared = true;

// MeshToonMaterial wants a gradient map; the shared toon shader shades
// through its own ramp rows instead (engine/render/actors/toon-ramp.js).
export const ramp = new THREE.DataTexture(new Uint8Array([105, 185, 255]), 3, 1, THREE.RedFormat);
ramp.minFilter = ramp.magFilter = THREE.NearestFilter;
ramp.needsUpdate = true;
const toons = new Map(), inks = new Map();
// Opt in on the machine's own material, before applying niloToon.
export function prepareCharredMetal(paint) {
  // Only the prewarmed fade uses the wreck finish. Graves sends its
  // tint in the per-instance emissive channel, also available unbatched.
  // Keep the diffuse lighting and grain, losing the lamp and paint glints.
  paint.userData.charredMetal = true;
  paint.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", `
      #ifndef OPAQUE
        if (totalEmissiveRadiance.r > 0.) {
          float ash = .64 + .78*toonR;
          float light = toonLuma(max(reflectedLight.directDiffuse, reflectedLight.indirectDiffuse));
          float edge = 1. - clamp(dot(normalize(vViewPosition), normal), 0., 1.);
          float soot = (.13 + min(.48, light)*ash + .45*edge*edge) * totalEmissiveRadiance.r;
          outgoingLight = vec3(.77,.86,1.) * soot;
        }
      #endif
      #include <opaque_fragment>
    `);
  };
  paint.customProgramCacheKey = () => "charred-armour";
  allowInstanceShader(paint);
}
export function toon(color) {
  if (!toons.has(color)) {
    const m = niloToon(new THREE.MeshToonMaterial({ color, gradientMap: ramp }));
    m.userData.shared = true;
    toons.set(color, m);
  }
  return toons.get(color);
}
// Lit materials (PBR or Lambert) on the same ramp: the world, weapons, gear
// and every body match (user, 2026-10-28 and 2026-11-01). One toon copy per
// source material, shared by every mesh using it; materials with custom
// shader hooks keep theirs.
const TOON_KEYS = ["color", "map", "vertexColors", "emissive", "emissiveIntensity", "emissiveMap",
  "bumpMap", "bumpScale", "normalMap", "normalScale", "aoMap", "aoMapIntensity", "alphaMap",
  "alphaTest", "alphaToCoverage", "transparent", "opacity", "side", "flatShading", "fog", "depthWrite", "depthTest",
  "polygonOffset", "polygonOffsetFactor", "polygonOffsetUnits", "shadowSide", "name"];
const celCopies = new WeakMap();
function celCopy(m) {
  if (!(m?.isMeshStandardMaterial || m?.isMeshLambertMaterial) || m.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile) return m;
  if (!celCopies.has(m)) {
    const l = new THREE.MeshToonMaterial({ gradientMap: ramp });
    for (const key of TOON_KEYS) {
      const value = m[key];
      if (value?.isColor || value?.isVector2) l[key].copy(value);
      else l[key] = value;
    }
    l.userData = { ...m.userData };
    // PBR metals: metal look from their metalness and roughness (engine).
    niloToon(l, m);
    celCopies.set(m, l);
  }
  return celCopies.get(m);
}
export function celShade(root) {
  root.traverse((o) => {
    if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(celCopy) : celCopy(o.material);
  });
}
// Inverted-hull outline in a darker shade of the fill colour. The hull grows
// by about 2px on screen, capped at 1.4cm in the world so it stays thin when
// the camera is close.
export function ink(color) {
  if (!inks.has(color)) {
    const c = new THREE.Color(color).multiplyScalar(0.32);
    const m = new THREE.MeshBasicMaterial({ color: c, side: THREE.BackSide });
    m.onBeforeCompile = (shader) => {
      // Instanced (live-instances.js batches the hulls of many bodies): the
      // instance's own transform first, its normal as three's defaultnormal does.
      shader.vertexShader = shader.vertexShader.replace("#include <common>", `#include <common>
${SHADER_BASICS}`).replace("#include <project_vertex>", `
        vec4 mvPosition = vec4(transformed, 1.0);
        vec3 inkObject = normal;
        #ifdef USE_INSTANCING
          mvPosition = instanceMatrix * mvPosition;
          mat3 inkInstance = mat3(instanceMatrix);
          inkObject = inkInstance * (inkObject / vec3(dot(inkInstance[0], inkInstance[0]),
            dot(inkInstance[1], inkInstance[1]), dot(inkInstance[2], inkInstance[2])));
        #endif
        mvPosition = modelViewMatrix * mvPosition;
        vec3 inkNormal = normalize(normalMatrix * inkObject);
        vec4 clip = projectionMatrix * mvPosition;
        vec4 grown = projectionMatrix * (mvPosition + vec4(inkNormal * 0.014, 0.0));
        vec2 worldStep = grown.xy / grown.w - clip.xy / clip.w;
        vec2 dir = reedSafeNormalize(inkNormal.xy, vec2(0.0, 1.0));
        vec2 pixelStep = vec2(dir.x * projectionMatrix[0][0] / projectionMatrix[1][1], dir.y) * 0.0048;
        float k = min(1.0, length(worldStep) / max(length(pixelStep), 1e-6));
        clip.xy += pixelStep * k * clip.w;
        gl_Position = clip;`);
    };
    m.customProgramCacheKey = () => "sd-ink";
    allowInstanceShader(m);
    m.userData.shared = true;
    inks.set(color, m);
  }
  return inks.get(color);
}
// `material` overrides the cached toon colour (e.g. a textured shirt); the
// outline still uses `color`.
export function mesh(parent, geometry, color, { pos = [0, 0, 0], scale = [1, 1, 1], rot = null, outline = true, material = null } = {}) {
  const m = new THREE.Mesh(geometry, material || toon(color));
  m.position.set(...pos);
  m.scale.set(...scale);
  if (rot) m.rotation.set(...rot);
  m.castShadow = m.receiveShadow = true;
  if (outline) {
    const hull = new THREE.Mesh(geometry, ink(color));
    hull.userData.outline = true;
    m.add(hull);
  }
  parent.add(m);
  return m;
}
export const blob = (parent, pos, scale, color, rot = null, outline = true) =>
  mesh(parent, sphere, color, { pos, scale, rot, outline });
export const segment = (parent, radius, color, outline = true, material = null) =>
  ({ mesh: mesh(parent, sphere, color, { scale: [radius, 1, radius], outline, material }), radius });

// A tapered, flattened lock of hair that lies along the head: width runs
// across the scalp, thickness points away from the head centre.
export function lockGeometry(points, width, thickness) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const steps = 14, ring = 10, pos = [], index = [];
  const p = new THREE.Vector3(), t = new THREE.Vector3(), out = new THREE.Vector3(), side = new THREE.Vector3();
  for (let i = 0; i <= steps; i++) {
    const u = i / steps, taper = Math.sin(Math.min(1, u * 4 + 0.25) * Math.PI / 2) * Math.pow(1 - u, 0.85);
    curve.getPointAt(u, p);
    curve.getTangentAt(u, t);
    out.copy(p).normalize();
    side.crossVectors(t, out).normalize();
    out.crossVectors(side, t).normalize();
    for (let j = 0; j < ring; j++) {
      const a = (j / ring) * Math.PI * 2;
      pos.push(
        p.x + side.x * Math.cos(a) * width * taper + out.x * Math.sin(a) * thickness * taper,
        p.y + side.y * Math.cos(a) * width * taper + out.y * Math.sin(a) * thickness * taper,
        p.z + side.z * Math.cos(a) * width * taper + out.z * Math.sin(a) * thickness * taper,
      );
    }
  }
  for (let i = 0; i < steps; i++)
    for (let j = 0; j < ring; j++) {
      const a = i * ring + j, b = i * ring + ((j + 1) % ring), c = a + ring, d = b + ring;
      index.push(a, c, b, b, c, d);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
// A point on the hair shell (head radius ~0.37) from a direction.
export function shell(x, y, z, r = 0.4) {
  const v = new THREE.Vector3(x, y, z).normalize().multiplyScalar(r);
  return [v.x, v.y, v.z];
}

// Painted face on a front cap of the head sphere. `paint(c, px, py, w, h)`
// draws in head-radius units: px(x)/py(y) map x right, y up, (0,0) the front
// of the head, to canvas pixels.
export const FACE_SPAN = 1.8;
export function faceCap(skull, texture) {
  const geometry = new THREE.SphereGeometry(1.004, 48, 32,
    Math.PI / 2 - FACE_SPAN / 2, FACE_SPAN, Math.PI / 2 - FACE_SPAN / 2, FACE_SPAN);
  const face = new THREE.Mesh(geometry, new THREE.MeshToonMaterial({
    map: texture, gradientMap: ramp, transparent: true, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2,
  }));
  skull.add(face);
  return face;
}
export function faceMapping(w, h) {
  return {
    px: (x) => w / 2 + (Math.asin(x) / FACE_SPAN) * w,
    py: (y) => h / 2 - (Math.asin(y) / FACE_SPAN) * h,
  };
}

// The shared pose is built for the duck's broad body (shoulders at x=±0.4).
// Start the sleeves on these narrower torsos instead, and when no weapon is
// held let the arms hang closer to the body.
export function createSdPose({ torso, arms, legs }) {
  const basePose = createCourierPose({ torso, arms, legs });
  const up = new THREE.Vector3(0, 1, 0), axis = new THREE.Vector3();
  const shoulder = new THREE.Vector3(), elbow = new THREE.Vector3(), palm = new THREE.Vector3();
  const end = (s, sign, out) => {
    axis.copy(up).applyQuaternion(s.mesh.quaternion);
    return out.copy(s.mesh.position).addScaledVector(axis, sign * (s.mesh.scale.y - s.radius * 0.35));
  };
  const place = (s, a, b) => {
    axis.subVectors(b, a);
    const length = axis.length();
    s.mesh.position.copy(a).add(b).multiplyScalar(0.5);
    s.mesh.quaternion.setFromUnitVectors(up, axis.divideScalar(length || 1));
    s.mesh.scale.set(s.radius, length / 2 + s.radius * 0.35, s.radius);
  };
  return (name, phase, motion, held) => {
    basePose(name, phase, motion, held);
    for (const arm of arms) {
      end(arm.upper, 1, elbow);
      end(arm.lower, 1, palm);
      shoulder.set(arm.side * 0.29, 0.47, held ? 0.06 : 0);
      if (!held) {
        elbow.x -= arm.side * 0.07;
        palm.x -= arm.side * 0.09;
        arm.hand.position.copy(palm);
      }
      place(arm.upper, shoulder, elbow);
      place(arm.lower, elbow, palm);
    }
  };
}

// Everything an appearance added under root/torso/head, removed and freed on
// dispose. `owned` lists geometries and textures created per instance.
export function createDisposer(parents, owned) {
  const existing = new Set(parents.flatMap((p) => p.children));
  let roots = [];
  return {
    finalize() {
      roots = parents.flatMap((p) => p.children.filter((c) => !existing.has(c)));
    },
    dispose() {
      const geometries = new Set(owned.geometries), materials = new Set();
      for (const visual of roots) {
        visual.traverse((o) => {
          if (o.geometry && !o.geometry.userData.shared) geometries.add(o.geometry);
          for (const m of Array.isArray(o.material) ? o.material : [o.material])
            if (m && !m.userData.shared) materials.add(m);
        });
        visual.removeFromParent();
      }
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of owned.textures) t.dispose();
    },
  };
}
