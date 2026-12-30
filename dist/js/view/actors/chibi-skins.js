import * as THREE from "three";
import { gltfLoader } from "../../engine/render/gltf-loader.js";
import { prepareProjectedLods } from "../../engine/render/model-lod.js";
import { batchSubtree } from "../../engine/core/static-world.js";
import { mergeSkinnedParts } from "../../engine/core/skinned-merge.js";
import { prepareCharredMetal, ramp } from "./sd-toon.js";
import { niloToon } from "../../engine/render/actors/nilo-toon.js";
import { faceCentre } from "../../engine/render/actors/face-light.js";
import { setCrayonPaper, crayonSkin } from "../../engine/render/actors/outline-crayon.js";
import { fitHead } from "../../engine/render/actors/rig-file.js";
import { skinnedRigMaterial } from "../../engine/render/actors/rig-shaders.js";
import { RIG_LIGHT, requireRigFace } from "../../content/actors/rig-faces.js";
import crayonPaperURL from "../../../assets/crayon-paper.png";

// Characters' lines are crayon (DECISIONS 12-04; outline-crayon.js): its paper loads with this module.
if (globalThis.document) { const paper = new THREE.TextureLoader().load(crayonPaperURL, () => loaded()), loaded = setCrayonPaper(paper); }

// Skinned chibi skins (butter-appearance.js createChibiAppearance): Butter and
// the elf soldiers (tools/elves/rig_elf.py gives them her bones). Each GLB
// loads once, cel-shaded; every copy clones it.
// The skinned body's culling sphere: its rest bounds widened by this much so
// every pose (arms up, the death clip lying flat, the roll) stays inside.
const POSE_REACH = 2;
export { fitHead };
export const skins = new Map();

export function fitHipTravel(clips, hipsFrom, to) {
  const k = to.y / hipsFrom.y;
  return clips.map(source => {
    const clip = source.clone();
    for (const track of clip.tracks) if (track.name === "Hips.position")
      for (let i = 0; i < track.values.length; i += 3) {
        track.values[i] = to.x + (track.values[i] - hipsFrom.x) * k;
        track.values[i + 1] = to.y + (track.values[i + 1] - hipsFrom.y) * k;
        track.values[i + 2] = to.z + (track.values[i + 2] - hipsFrom.z) * k;
      }
    return clip;
  });
}

// One displacement field for the fitted skin and its painted patches.
// In half-widths above the chin, taper before the lip and lower eyelid.
// Carry the outside higher and round it forward in profile.
export function cheekPoses(points, { centre, radius }) {
  const smooth = THREE.MathUtils.smoothstep;
  const cheekL = new Float32Array(points.length), cheekR = new Float32Array(points.length);
  for (let i = 0; i < points.length; i += 3) {
    const x = (points[i] - centre[0]) / radius, u = Math.abs(x);
    const y = (points[i + 1] - centre[1]) / radius, z = (points[i + 2] - centre[2]) / radius;
    const rim = .405 + .17 * smooth(u, .78, 1);
    const pad = smooth(u, .17, .56) * smooth(z, -.2, .48) * smooth(y, 0, .2) * (1 - smooth(y, .2, rim));
    const delta = x > 0 ? cheekL : cheekR, amount = radius * pad;
    delta[i] = x * .015 * amount;
    delta[i + 1] = .093 * amount;
    delta[i + 2] = .052 * amount;
  }
  return { cheekL, cheekR };
}

// Blend the top of the neck into the jaw over a band instead of twisting
// on the last ring. Retain the exact shoulder/chest weights and all fingers.
export function fitNeck(v, j, w, neck, head, { from, to, centre, waist }) {
  if (neck < 0 || head < 0) return;
  for (let i = 0, p = 0; i < w.length; i += 4, p += 3) {
    let a = -1, b = -1, spare = -1;
    for (let k = i; k < i + 4; k++) {
      if (!w[k]) spare = k;
      else if (j[k] === neck) a = k;
      else if (j[k] === head) b = k;
    }
    if (a < 0 && b < 0) continue;
    const weight = (a < 0 ? 0 : w[a]) + (b < 0 ? 0 : w[b]);
    const t = THREE.MathUtils.smoothstep(v[p + 1], from, to);
    const fit = 1 - waist * weight * 4 * t * (1 - t);
    v[p] = centre[0] + (v[p] - centre[0]) * fit;
    v[p + 2] = centre[1] + (v[p + 2] - centre[1]) * fit;
    if (a < 0) a = spare;
    if (b < 0) b = spare;
    if (a < 0 || b < 0) continue;
    j[a] = neck; j[b] = head;
    w[a] = weight * (1 - t); w[b] = weight * t;
  }
}

// The common clip skeleton ends at the head and hips. Append only to the
// body skin's palette, leaving its indices, other skins and clips intact.
export function fitWind(mesh, fit) {
  const bones = mesh.skeleton.bones.slice(), inverse = mesh.skeleton.boneInverses.slice();
  const head = bones.findIndex(b => b.name === "Head"), hips = bones.findIndex(b => b.name === "Hips");
  const { position, uv, skinIndex: ids, skinWeight: weights } = mesh.geometry.attributes;
  const append = (name, parent, pivot) => {
    const b = new THREE.Bone();
    b.name = name; b.userData.windJoint = true;
    b.position.fromArray(pivot).applyMatrix4(mesh.bindMatrix).applyMatrix4(inverse[parent]);
    bones[parent].add(b);
    inverse.push(new THREE.Matrix4().makeTranslation(b.position).invert().multiply(inverse[parent]));
    return bones.push(b) - 1;
  };
  const hair = append("WindHair", head, fit.hair), tip = append("WindTip", hair, fit.tip);
  const hem = append("WindHem", hips, fit.hem), tail = append("WindTail", hips, fit.tail);
  const smooth = THREE.MathUtils.smoothstep, [left, top, right, bottom] = fit.skirtUV;
  for (let i = 0; i < position.count; ++i) {
    const parent = ids.getX(i), y = position.getY(i), z = position.getZ(i);
    if (weights.getW(i) || !weights.getX(i)) continue;
    let child, blend;
    if (parent === head && y < fit.hair[1] && z < -.075) {
      // Taper behind the ears. The crown, fringe and face stay rigid.
      const lower = y < 1 && z < -.16;
      if (lower) ids.setX(i, hair);
      child = lower ? tip : hair;
      blend = lower ? 1 - smooth(y, .79, 1) : (1 - smooth(y, 1, fit.hair[1])) * smooth(-z, .075, .16);
    } else if (parent === hips && y < fit.hem[1]) {
      const u = uv.getX(i), v = uv.getY(i);
      if (u >= left && u <= right && v >= top && v <= bottom) {
        child = hem; blend = (1 - smooth(y, .49, fit.hem[1])) * (1 - smooth(z, -.04, .14));
      } else if (z < -.11 && !weights.getY(i)) {
        child = tail; blend = smooth(-z, .14, .28);
      } else continue;
    } else continue;
    if (!blend) continue;
    // Split just the original parent share. Preserve byte-normalized sums.
    const w = weights.getX(i);
    ids.setW(i, child); weights.setW(i, w * blend);
    weights.setX(i, w - weights.getW(i));
  }
  mesh.bind(new THREE.Skeleton(bones, inverse), mesh.bindMatrix);
}

// options.mergeParts: the model is drawn whole (a rigged appearance never
// addresses one of its meshes): same-material parts merge (skinned-merge.js).
// lodRange: the look's, or the file's own (GLB extras.lodRange); the skin keeps the one used (skin.lodRange).
export function preloadSkin(url, lodRange, options = {}) {
  if (skins.has(url)) return skins.get(url).pending;
  const skin = { scene: null, clips: [], pending: null, lodRange: null };
  skins.set(url, skin);
  // A skin with the same bind pose can use the existing clip library.
  const base = options.clipSource;
  const library = base && preloadSkin(base.url, base.lodRange, base);
  skin.pending = Promise.all([gltfLoader().loadAsync(url), library]).then(([gltf, sourceSkin]) => {
    // One cel material per GLB material: pieces that share one in the file
    // share it here too, so they can merge below.
    const toon = new Map(), rigidColors = new Map();
    const channels = new Set();
    let iris = false;
    gltf.scene.traverse(object => {
      if (!object.isMesh) return;
      if (options.rigFace) {
        const source = object.material, spec = source.userData.rigSurface;
        if (!toon.has(source)) {
          toon.set(source, skinnedRigMaterial(source, options.rigFace, RIG_LIGHT));
          source.dispose();
        }
        object.material = toon.get(source);
        if (!object.material.userData.rigLine) object.userData.outlined = true;
        if (source.transparent) object.renderOrder = (spec.order ?? 5) - 20;
        if (spec.iris) {
          if (!object.geometry.attributes._iris) throw new Error(`${object.name}: missing pupil coordinates`);
          object.userData.iris = iris = true;
        }
        for (const name in object.morphTargetDictionary) channels.add(name);
        return;
      }
      if (options.cheeks?.parts.includes(object.name) && object.morphTargetInfluences && object.geometry.morphTargetsRelative) {
        const g = object.geometry;
        for (const [name, delta] of Object.entries(cheekPoses(g.attributes.position.array, options.cheeks))) {
          object.morphTargetDictionary[name] = object.morphTargetInfluences.length;
          object.morphTargetInfluences.push(0);
          g.morphAttributes.position.push(new THREE.BufferAttribute(delta, 3));
        }
      }
      if (options.neckFit?.parts.includes(object.name)) {
        const g = object.geometry, a = g.attributes;
        const index = name => object.skeleton.bones.findIndex(b => b.name === name);
        fitNeck(a.position.array, a.skinIndex.array, a.skinWeight.array, index("Neck"), index("Head"), options.neckFit);
        g.computeBoundingBox(); g.computeBoundingSphere();
      }
      if (options.headFit?.parts.includes(object.name)) {
        const g = object.geometry;
        fitHead(g.attributes.position.array, g.attributes.normal.array, options.headFit);
        g.computeBoundingBox(); g.computeBoundingSphere();
      }
      if (options.windFit?.part === object.name) fitWind(object, options.windFit);
      // Cel-shaded like the other characters: the GLB's own texture on the
      // shared three-step ramp (sd-toon.js) instead of its PBR material.
      const source = object.material;
      // Painted contours (especially animated eyelids) already have ink.
      if (source.userData.outlined) object.userData.outlined = true;
      if (!toon.has(source)) {
        const copy = new THREE.MeshToonMaterial({ color: source.color, map: source.map, gradientMap: ramp,
          transparent: source.transparent, opacity: source.opacity, alphaTest: source.alphaTest, side: source.side });
        // The GLB material's extras name its ramp row (a skin material: "skin").
        if (source.userData.toonRamp) copy.userData.toonRamp = source.userData.toonRamp;
        if (source.userData.toonFixedLight) copy.userData.toonFixedLight = true;
        if (source.userData.toonFace) {
          copy.userData.toonFace = source.userData.toonFace; // true, or "vertex" (nilo-toon.js)
          // A lower cheek patch and its translucent lid need the same
          // shadow sample as the head they came from.
          copy.userData.toonFaceAt = source.userData.toonFaceAt ? new THREE.Vector3().fromArray(source.userData.toonFaceAt)
            : faceCentre(object.geometry, source.userData.toonFace === "vertex" ? "_toonface" : null);
        }
        copy.userData.lineLook = "crayon";
        if (options.charredMetal) prepareCharredMetal(copy);
        toon.set(source, crayonSkin(niloToon(copy)));
        source.dispose();
      }
      object.material = toon.get(source);
      // These materials were constructed above from the same toon contract.
      // Opaque, untextured rigid leaves can share it with their exact linear
      // tint in vertices; textured/blended skins and transparent parts stay put.
      const material = object.material;
      if (!object.isSkinnedMesh && !object.children.length && !material.map && !material.transparent &&
          !Object.keys(object.geometry.morphAttributes).length) {
        const key = `${material.side}:${material.opacity}:${material.alphaTest}`;
        if (!rigidColors.has(key)) {
          // trial: white multiplies the preserved per-part RGB without tinting it.
          const shared = niloToon(new THREE.MeshToonMaterial({ color: 0xffffff, vertexColors: true,
            gradientMap: ramp, side: material.side, opacity: material.opacity, alphaTest: material.alphaTest }));
          rigidColors.set(key, shared);
        }
        const geometry = object.geometry.clone(), color = material.color;
        // trial: RGB has three components; preserve the pre-merge hull tint too.
        const colors = new Float32Array(geometry.attributes.position.count * 3);
        for (let i = 0; i < colors.length; i += 3) {
          colors[i] = color.r; colors[i + 1] = color.g; colors[i + 2] = color.b;
        }
        geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
        geometry.userData.outlineColor = color.clone();
        object.geometry = geometry;
        object.material = rigidColors.get(key);
      }
    });
    if (options.rigFace) requireRigFace(options.name, channels, iris);
    if (options.mergeParts) mergeSkinnedParts(gltf.scene);
    skin.lodRange = lodRange || gltf.userData.lodRange || null;
    if (skin.lodRange) prepareProjectedLods(gltf.scene, skin.lodRange);
    // Rigid pieces hung on one node (Allet's visor cage bars on visor_pivot)
    // draw as one mesh per material: merged once here, every copy shares it.
    // Only a node's own mesh leaves join; branches below keep their identity.
    // Outlines stay per piece (keepParts, outline.js).
    const nodes = [];
    gltf.scene.traverse(object => { if (!object.isMesh) nodes.push(object); });
    if (!options.rigFace) for (const node of nodes)
      batchSubtree(node, new Set(node.children.filter(child => !child.isMesh || child.children.length)), 2, false, true);
    gltf.scene.traverse(object => {
      if (!object.isMesh) return;
      object.geometry.userData.shared = true;
      object.material.userData.shared = true;
      for (const value of Object.values(object.material))
        if (value?.isTexture) value.userData.shared = true;
      if (!object.isSkinnedMesh) return;
      // Copies inherit it (SkinnedMesh.copy); its outline shares it (outline.js).
      object.geometry.computeBoundingSphere();
      object.boundingSphere = object.geometry.boundingSphere.clone();
      object.boundingSphere.radius *= POSE_REACH;
    });
    skin.scene = gltf.scene;
    skin.clips = sourceSkin?.clips ?? gltf.animations;
    if (options.rigFace && sourceSkin) {
      skin.clips = fitHipTravel(skin.clips, sourceSkin.scene.getObjectByName("Hips").position, skin.scene.getObjectByName("Hips").position);
      // pack-r41 only exports rotations on joints absent from the common rig.
      // fitHipTravel cloned the clips, so a second outfit cannot inherit them.
      if (gltf.animations.length) {
        const follow = new Set();
        for (const extra of gltf.animations) {
          const clip = skin.clips.find(c => c.name === extra.name);
          if (!clip) continue;
          for (const track of extra.tracks) {
            const bone = track.name.split(".")[0];
            if (!track.name.endsWith(".quaternion") || sourceSkin.scene.getObjectByName(bone))
              throw new Error(`${options.name}: conflicting accessory track ${track.name}`);
            follow.add(bone);
            clip.tracks.push(track);
          }
        }
        skin.accessories = [...follow];
      }
    }
    return skin;
  });
  return skin.pending;
}
