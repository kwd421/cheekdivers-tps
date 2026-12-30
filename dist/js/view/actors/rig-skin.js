import * as THREE from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { TextureAtlas } from "../../engine/render/texture-atlas.js";
import { loadRigFile } from "../../engine/render/actors/rig-actor.js";
import { batchRigParts, flat, widthOf, pointCount, relaxRigWeights, trimRigPatch } from "../../engine/render/actors/rig-file.js";
import { skins, preloadSkin, fitHead, fitNeck, cheekPoses, fitHipTravel } from "./chibi-skins.js";
import { GLB_EYES, requireRigFace } from "../../content/actors/rig-faces.js";
import { MIXAMO_NAMES, KEPT_FRAMES, AIM_CHILD } from "../../content/actors/mixamo-bones.js";

// The skin of a look dressed by a rig file (look.dress, butter-appearance.js
// createChibiAppearance; drawn per copy by rig-dress.js), kept in the chibi
// skins (chibi-skins.js) under look.url: the skeleton look's bones moved onto
// the rig's joints (so the arms' IK, the gun's hold and the feet work on her
// own lengths), the skeleton look's clips with the hips' travel by the hips'
// height, and the rig's `dress.skin` meshes (body, head) as an unseen skin
// for the feet's soles (chibi-soles.js), the roll's lowest point
// (dodge-roll-view.js, `bodyShape`) and the model's top. The blink target
// stays visual. A rig file that does not load leaves the skin empty (a player
// record then keeps the skeleton look, appearances.js).
// dress: { rig, textures (the rig file and its folder), skeleton (a look),
//   scale (rig metres to the game's), floor (rig metres from its origin down
//   to the soles), skin (rig mesh names), light }.
const V = THREE.Vector3, Q = THREE.Quaternion;

// Fit the centre of the neckline and its trim together, tapering to zero
// before the arm seams. For z' = z - d(x,y,z), transform the surface and
// outline normals with the same inverse transpose, then normalise once.
export function fitCollar({ v, n, on }, { width, height, front, inset }) {
  const smooth = THREE.MathUtils.smoothstep;
  const slope = (x, [a, b]) => x <= a || x >= b ? 0 : 6 * (x - a) * (b - x) / ((b - a) ** 3);
  const depth = Math.min(inset, (front[1] - front[0]) * .65); // 1 - dz stays positive.
  for (let i = 0; i < v.length; i += 3) {
    const x = v[i], y = v[i + 1], z = v[i + 2], u = Math.abs(x);
    if (u >= width[1] || y <= height[0] || z <= front[0]) continue;
    const side = 1 - smooth(u, ...width), rise = smooth(y, ...height), face = smooth(z, ...front);
    v[i + 2] -= depth * side * rise * face;
    const dx = -depth * Math.sign(x) * slope(u, width) * rise * face;
    const dy = depth * side * slope(y, height) * face, dz = depth * side * rise * slope(z, front);
    if (n) turn(n, i, dx, dy, 1 - dz);
    if (on && on !== n) turn(on, i, dx, dy, 1 - dz);
  }
  function turn(array, i, dx, dy, scale) {
    const z = array[i + 2], x = scale * array[i] + dx * z, y = scale * array[i + 1] + dy * z;
    const length = Math.sqrt(x * x + y * y + z * z) || 1;
    array[i] = x / length; array[i + 1] = y / length; array[i + 2] = z / length;
  }
}

export function preloadRigSkin(look) {
  if (skins.has(look.url)) return skins.get(look.url).pending;
  const skin = { scene: null, clips: [], pending: null, lodRange: null, rig: null }, { dress } = look;
  skins.set(look.url, skin);
  skin.pending = Promise.all([preloadSkin(dress.skeleton.url, dress.skeleton.lodRange, dress.skeleton), loadRigFile(dress)])
    .then(([base, rig]) => {
      if (dress.contactShade) rig.data.contactShade = dress.contactShade;
      for (const fit of dress.capsuleFit ?? []) {
        for (const c of rig.data.capsules ?? []) if (c.n === fit.name) {
          c.a = [c.a[0], fit.a];
          c.b = [c.b[0], fit.b];
          c.ra = c.rb = fit.radius;
        }
      }
      if (dress.neckFit) {
        const index = name => rig.data.bones.findIndex(b => b.n === MIXAMO_NAMES[name]);
        for (const m of rig.data.meshes) if (m.packed && dress.neckFit.parts.includes(m.k))
          fitNeck(m.v, m.j, m.w, index("Neck"), index("Head"), dress.neckFit);
      }
      if (dress.headFit) {
        const { headFit } = dress;
        for (const m of rig.data.meshes) {
          if (!m.packed || !headFit.parts.includes(m.k)) continue;
          fitRigFace(m, headFit);
        }
        if (rig.data.face) rig.data.face.r[0] *= 1 + headFit.width;
      }
      const { collarFit, cuffFit } = dress;
      if (collarFit) for (const m of rig.data.meshes) {
        if (m.packed && collarFit.parts.includes(m.k)) fitCollar(m, collarFit);
      }
      if (cuffFit?.fixed && rig.data.drapes) {
        rig.data.drapes = rig.data.drapes.filter(({ b }) => !cuffFit.fixed.includes(rig.data.bones[b].n));
      }
      if (cuffFit) for (const drape of rig.data.drapes ?? []) {
        if (!cuffFit.names.includes(rig.data.bones[drape.b].n)) continue;
        drape.sag = cuffFit.sag;
        drape.slide = cuffFit.slide;
        drape.trail = cuffFit.trail;
      }
      for (const seam of dress.seams ?? []) {
        const joints = seam.joints && new Set(seam.joints.map(name => rig.data.bones.findIndex(b => b.n === name)));
        relaxRigWeights(rig.data.meshes, seam, joints);
      }
      for (const chain of rig.data.chains) {
        if (!dress.hems?.names.includes(chain.n)) continue;
        const side = Math.sign(rig.data.bones[chain.b[0]].o[0]);
        chain.hem = { ...dress.hems.wind, side, face: chain.beside?.dir ?? 0 };
      }
      for (const { names, share, spread, own, spring } of dress.strands ?? []) {
        const chains = names.map(name => rig.data.chains.find(c => c.n === name));
        if (chains.some(c => !c || c.b.length !== chains[0].b.length)) continue;
        chains.forEach((c, i) => {
          const adjacent = names.filter((_, j) => Math.abs(j - i) === 1);
          if (own != null) c.own = own;
          if (spring) c.k = { ...c.k, ...spring };
          if (adjacent.length) c.among = { with: adjacent, share, spread };
        });
      }
      const skeleton = dressedSkeleton(base, rig.data, dress);
      const channels = new Set();
      let iris = false;
      for (const m of rig.data.meshes) {
        if (dress.brocade?.includes(m.tex)) m.brocade = true;
        if (dress.press?.parts.includes(m.k)) m.press = dress.press.radius;
        if (m.packed && dress.cheeks?.parts.includes(m.k))
          for (const [name, delta] of Object.entries(cheekPoses(m.v, dress.cheeks))) m["pose." + name] = delta;
        if (dress.eyes?.parts.includes(m.k)) {
          m.glints = dress.eyes.spots;
          m.gaze = iris = true;
          for (const name of [...GLB_EYES.x, ...GLB_EYES.y]) channels.add(name);
        }
        if (m.blink) for (const name of GLB_EYES.blink) channels.add(name);
        for (const key in m) if (key.startsWith("pose.")) channels.add(key.slice(5));
      }
      if (dress.eyes) requireRigFace(look.name, channels, iris);
      if (dress.atlas) packFlatLayers(rig, dress.atlas);
      // The brow shares its atlas and draw with the lid and socket. Only
      // the brow indices belong in the fringe pass (batchRigParts prefix).
      for (const m of rig.data.meshes) if (/^(lid|socket)/.test(m.k)) m.gn = 0;
      rig.data.meshes = batchRigParts(rig.data.meshes, dress.batches);
      for (const m of rig.data.meshes) if (m.k.startsWith("lash")) m.closedInk = dress.closedInk;
      return Object.assign(skin, skeleton, { rig });
    }, error => {
      console.warn(`${look.name}: ${dress.bin ?? dress.rig} not loaded; the skeleton look stays`, error);
      return skin;
    });
  return skin.pending;
}

export const rigSkinReady = (look) => Boolean(skins.get(look.url)?.rig);

// Both ends of a shape pass through the same non-linear cheek fit. The
// resulting offsets batch with the stationary layers in the same atlas.
export function fitRigFace(m, headFit) {
  trimRigPatch(m);
  const keys = Object.keys(m.packed).filter(k => k === "shut" || k.startsWith("pose."));
  for (const k of keys) {
    const target = m[k];
    if (k !== "shut") for (let i = 0; i < target.length; i++) target[i] += m.v[i];
    fitHead(target, null, headFit);
    delete m.packed[k]; delete m.widths[k];
  }
  fitHead(m.v, m.n, headFit, m.on);
  for (const k of keys) {
    const target = m[k];
    for (let i = 0; i < target.length; i++) target[i] -= m.v[i];
  }
  if (m.shut) { m.blink = m.shut; delete m.shut; }
}

function dressedSkeleton(base, data, { scale, floor, skin: names, headFit }) {
  const scene = clone(base.scene), drop = [];
  scene.traverse((object) => { if (object.isMesh) drop.push(object); });
  for (const mesh of drop) mesh.removeFromParent();
  scene.updateMatrixWorld(true);
  const rigIndex = new Map(data.bones.map((bone, i) => [bone.n, i]));
  const joint = (name) => { const o = data.bones[rigIndex.get(MIXAMO_NAMES[name])].o; return new V(o[0], o[1] + floor, o[2]).multiplyScalar(scale); };
  const bones = [];
  scene.traverse((object) => { if (object.isBone && rigIndex.has(MIXAMO_NAMES[object.name])) bones.push(object); });
  const byName = new Map(bones.map((bone) => [bone.name, bone]));
  const before = new Map(bones.map((bone) => [bone, { p: new V().setFromMatrixPosition(bone.matrixWorld),
    q: bone.getWorldQuaternion(new Q()), s: bone.getWorldScale(new V()) }]));
  const hips = byName.get("Hips"), hipsFrom = hips.position.clone();
  const turns = new Map(), world = new THREE.Matrix4();
  for (const bone of bones) { // parents first (traverse order)
    const children = bone.children.filter((child) => byName.has(child.name));
    const aim = byName.get(AIM_CHILD[bone.name]) ?? (children.length === 1 ? children[0] : null);
    const turn = KEPT_FRAMES.has(bone.name) ? new Q() : aim
      ? new Q().setFromUnitVectors(before.get(aim).p.clone().sub(before.get(bone).p).normalize(), joint(aim.name).sub(joint(bone.name)).normalize())
      : turns.get(bone.parent)?.clone() ?? new Q();
    turns.set(bone, turn);
    world.compose(joint(bone.name), turn.clone().multiply(before.get(bone).q), before.get(bone).s);
    bone.matrix.copy(bone.parent.matrixWorld).invert().multiply(world);
    bone.matrix.decompose(bone.position, bone.quaternion, bone.scale);
    bone.matrixWorld.copy(world);
  }
  // The clips' turns as they are (each limb points where the skeleton's does); the hips' travel by her hip height.
  const clips = fitHipTravel(base.clips, hipsFrom, hips.position);
  scene.add(unseenSkin(data, names, bones, rigIndex, (v, out) => out.set(v[0], v[1] + floor, v[2]).multiplyScalar(scale)));
  // Change the neutral posture after binding. The body and the dress
  // then follow the same head pivot, including hair, eyes and sighting.
  if (headFit?.setback) {
    const head = byName.get("Head"), at = joint("Head");
    at.z -= headFit.setback * scale;
    head.position.copy(head.parent.worldToLocal(at));
    head.updateMatrixWorld(true);
  }
  // These joints inherit the authored +X curl frames from the common
  // skeleton. Deriving a second set from costume proportions would
  // rotate their thumbs twice.
  return { scene, clips, authoredFingerAxes: true };
}

// The named rig meshes as one skin on the bones, never drawn; points that go with other bones
// (hair on its chains) are left out.
function unseenSkin(data, names, bones, rigIndex, place) {
  const boneOf = new Map(bones.map((bone, i) => [rigIndex.get(MIXAMO_NAMES[bone.name]), i]));
  const position = [], index = [], joints = [], weights = [], at = new V();
  const point = [0, 0, 0];
  for (const mesh of data.meshes) {
    if (!names.includes(mesh.k)) continue;
    // (nested as made or flat from the packed buffer: rig-file.js)
    const kept = new Map(), v = flat(mesh.v), j = flat(mesh.j), w = flat(mesh.w), most = widthOf(mesh, "w");
    for (let i = 0, count = pointCount(mesh); i < count; i++) {
      let share = 0;
      for (let n = 0; n < most; n++) if (boneOf.has(j[i * most + n])) share += w[i * most + n];
      if (share <= 0.5) continue;
      kept.set(i, position.length / 3);
      point[0] = v[i * 3]; point[1] = v[i * 3 + 1]; point[2] = v[i * 3 + 2];
      place(point, at); position.push(at.x, at.y, at.z);
      // Three expects four slots even on a rigid face. Pad the row
      // instead of borrowing weights from the next vertex.
      for (let n = 0; n < 4; n++) {
        const at = i * most + n, bone = n < most ? boneOf.get(j[at]) : undefined;
        joints.push(bone ?? 0);
        weights.push(bone === undefined ? 0 : w[at] / share);
      }
    }
    for (let i = 0; i < mesh.i.length; i += 3) if ([0, 1, 2].every((n) => kept.has(mesh.i[i + n]))) for (let n = 0; n < 3; n++) index.push(kept.get(mesh.i[i + n]));
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(joints, 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(weights, 4));
  geometry.setIndex(index);
  geometry.computeBoundingBox();
  const mesh = new THREE.SkinnedMesh(geometry, new THREE.MeshBasicMaterial());
  mesh.name = "Rig skin (unseen)";
  mesh.visible = false;
  mesh.userData.bodyShape = true;
  mesh.bind(new THREE.Skeleton(bones));
  return mesh;
}

// Each flat layer may use only a sliver of a full face texture. Keep the
// source pixel density and a wide margin for mip filtering. Only the new
// page reaches the GPU. Standalone rig files and film shots keep their maps.
export function packFlatLayers({ data, maps }, names) {
  const atlas = new TextureAtlas("Rig detail", { size: 2048, colorSpace: THREE.NoColorSpace });
  const crops = [];
  for (const name of names) {
    const parts = data.meshes.filter(m => m.tex === name);
    const image = maps[name]?.image;
    if (!image || !parts.length || parts.some(m => !m.flat || m.alpha || m.acut || !m.packed?.uv)) continue;
    const { width, height } = image;
    let l = width, r = 0, t = height, b = 0;
    for (const { uv } of parts) for (let i = 0; i < uv.length; i += 2) {
      const x = uv[i] * width, y = (1 - uv[i + 1]) * height;
      l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); b = Math.max(b, y);
    }
    if (l < 0 || r > width || t < 0 || b > height) continue;
    const x = Math.max(0, Math.floor(l) - 80), y = Math.max(0, Math.floor(t) - 80);
    const w = Math.min(width, Math.ceil(r) + 80) - x, h = Math.min(height, Math.ceil(b) + 80) - y;
    const tile = atlas.reserve(w, h);
    if (!tile || atlas.pages.length > 1) { atlas.dispose(); return; }
    crops.push({ parts, tile, name, x, y, w, h });
  }
  if (!crops.length) return;
  const texture = atlas.pages[0].texture;
  maps[atlas.name] = texture;
  for (const { parts, tile, name, x, y, w, h } of crops) {
    const source = maps[name], image = source.image;
    tile.paint(context => context.drawImage(image, x, y, w, h, 0, 0, w, h));
    for (const m of parts) {
      const uv = m.uv;
      for (let i = 0; i < uv.length; i += 2) {
        uv[i] = (tile.x + uv[i] * image.width - x) / atlas.size;
        uv[i + 1] = 1 - (tile.y + (1 - uv[i + 1]) * image.height - y) / atlas.size;
      }
      m.tex = atlas.name;
    }
    texture.anisotropy = source.anisotropy;
    source.dispose();
    delete maps[name];
  }
}
