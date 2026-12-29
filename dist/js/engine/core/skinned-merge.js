import * as THREE from "three";
import { mergeGeometries, mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { allowInstanceShader, supportsInstanceShader } from "../render/instance-shader.js";

// Draw-call merge for procedural rigs. An enemy duck is ~50 rigid pieces, each
// following its own joint (or being one, like a stretched limb segment); at 10
// on screen that was ~1,500 draws and ~12 ms of render CPU. Here every piece
// stays in the scene as a bone (hidden, its matrix still posed every frame)
// and one SkinnedMesh per material family draws them all: each vertex is
// bound, weight 1, to the piece it came from, so the result is exact.
// Plain-colour standard materials fold into one vertex-coloured material.
// Pieces are left alone when they have children (something may hang off
// them) or a material that cannot be shared this way. A piece's own outline
// twins (an ink hull) are not such children: they hide with the piece, and
// the merged mesh takes the actor's outline (outline.js attachOutlines).
const scratch = new THREE.Matrix4();
const notOutline = (child) => !child.userData.outline;
// Enemies built alike (same pieces, colours, bind pose) share one geometry;
// each keeps its own skeleton of its own pieces.
const shared = new Map();

const baseMaterials = [new THREE.MeshStandardMaterial(), new THREE.MeshToonMaterial()];
const materialIdentity = new Set(["id", "uuid", "name", "color", "userData", "version", "needsUpdate",
  "vertexColors", "defines", "onBeforeCompile", "customProgramCacheKey", "_listeners"]);
function family(material) {
  if (!material?.userData.shared || !supportsInstanceShader(material)) return null;
  const base = baseMaterials.find(m => Object.getPrototypeOf(m) === Object.getPrototypeOf(material));
  if (!base || material.transparent || material.map || material.clippingPlanes || material.displacementMap) return null;
  // lookKey: values a shader hook bakes in as uniforms (nilo-toon.js).
  const values = [material.type, material.customProgramCacheKey(), material.userData.lookKey];
  for (const key of Object.keys(material).sort()) {
    if (materialIdentity.has(key)) continue;
    if (!(key in base)) return null;
    const value = material[key];
    if (value === null || ["string", "number", "boolean", "undefined"].includes(typeof value)) values.push(value);
    else if (value.isColor) values.push(value.r, value.g, value.b);
    else if (value.isVector2) values.push(value.x, value.y);
    else if (key === "gradientMap") values.push(value.id);
    else return null;
  }
  return values.join("/");
}

// One vertex-coloured copy per material family, shared by every actor's
// merge (colours live in the vertices), so the merged bodies of a crowd draw
// as one batch (live-instances.js) instead of one draw per actor.
const skinMaterials = new Map();
function skinMaterialOf(key, material) {
  let skin = skinMaterials.get(key);
  if (!skin) {
    skin = material.clone();
    skin.onBeforeCompile = material.onBeforeCompile;
    skin.customProgramCacheKey = material.customProgramCacheKey.bind(material);
    skin.userData.shared = true; // actor disposal must not free it
    skin.color.setScalar(1);
    skin.vertexColors = true;
    if (supportsInstanceShader(material)) allowInstanceShader(skin);
    skinMaterials.set(key, skin);
  }
  return skin;
}

// groups: [{ owner, isPiece }]. Each group's merged meshes are children of its
// owner (an equipment set toggles them with itself); all groups of one actor
// share a single skeleton, so its bones are posed and uploaded once a frame
// (a skeleton per mesh cost more render CPU than the draws it saved).
export function mergeActorAsSkinned(groups) {
  const bones = [], plans = [];
  for (const { owner, isPiece = () => true } of groups) {
    owner.updateWorldMatrix(true, true);
    const buckets = new Map();
    owner.traverse((o) => {
      if (Object.getPrototypeOf(o) !== THREE.Mesh.prototype || o.children.some(notOutline) ||
          Array.isArray(o.material) || !o.geometry.attributes.normal ||
          o.geometry.drawRange.start || o.geometry.drawRange.count !== Infinity ||
          Object.keys(o.geometry.morphAttributes).length || o.customDepthMaterial || o.customDistanceMaterial ||
          o.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender || !isPiece(o)) return;
      for (let node = o; node !== owner; node = node.parent)
        if (!node.visible || node.isLOD || node.userData.renderPipeline === false ||
            node.userData.groundProjectionReceiver === false || node.userData.groundProjection ||
            node.isGroup && node.renderOrder) return;
      const materialKey = family(o.material);
      const key = materialKey && [materialKey, o.layers.mask, o.renderOrder, o.castShadow, o.receiveShadow].join("/");
      if (!key) return;
      if (!buckets.has(key)) buckets.set(key, { material: o.material, pieces: [] });
      buckets.get(key).pieces.push(o);
    });
    for (const bucket of buckets.values()) {
      if (bucket.pieces.length < 2) continue;
      bucket.first = bones.length;
      bones.push(...bucket.pieces);
      plans.push({ owner, ...bucket });
    }
  }
  if (!plans.length) return [];
  const skeleton = new THREE.Skeleton(bones), merged = [];
  for (const { owner, material, pieces, first } of plans) {
    const inverse = owner.matrixWorld.clone().invert();
    const signature = first + "#" + pieces.map((piece) => {
      scratch.multiplyMatrices(inverse, piece.matrixWorld);
      const { r, g, b } = piece.material.color;
      return piece.geometry.uuid + ":" + [r, g, b, piece.material.vertexColors].join(",") + ":" +
        scratch.elements.map((v) => v.toFixed(4)).join(",");
    }).join("|");
    let geometry = shared.get(signature);
    if (!geometry) geometry = shared.set(signature, build(pieces, inverse, first)).get(signature);
    if (!geometry) continue;
    const mesh = new THREE.SkinnedMesh(geometry, skinMaterialOf(family(material), material));
    mesh.name = "Skinned rigid pieces";
    mesh.castShadow = pieces[0].castShadow;
    mesh.receiveShadow = pieces[0].receiveShadow;
    mesh.layers.mask = pieces[0].layers.mask;
    mesh.renderOrder = pieces[0].renderOrder;
    // The pieces move far from the bind-pose bounds; the actor root culls.
    mesh.frustumCulled = false;
    owner.add(mesh);
    mesh.updateWorldMatrix(false, false);
    mesh.bind(skeleton, mesh.matrixWorld);
    for (const piece of pieces) {
      piece.visible = false;
      piece.userData.skinJoint = true;
    }
    merged.push(mesh);
  }
  return merged;
}

export function mergeActorVisuals(root, gear) {
  const owners = new Set(Object.values(gear ?? {}).filter(node => node?.isObject3D));
  const body = { owner: root, isPiece: piece => {
    for (let node = piece; node !== root; node = node.parent) if (owners.has(node)) return false;
    return true;
  } };
  return mergeActorAsSkinned([body, ...Array.from(owners, owner => ({ owner }))]);
}

export function disposeActorVisualMerge(meshes) {
  if (meshes.length) meshes[0].skeleton.dispose();
  for (const mesh of meshes) {
    mesh.traverse(object => { if (object.material && !object.material.userData.shared) object.material.dispose(); });
    mesh.removeFromParent();
  }
}

function build(pieces, inverse, first) {
  const geometries = pieces.map((piece, i) => {
    const bone = first + i;
    const g = (piece.geometry.index ? piece.geometry.toNonIndexed() : piece.geometry.clone());
    for (const name of Object.keys(g.attributes)) if (!["position", "normal", "color"].includes(name)) g.deleteAttribute(name);
    const count = g.attributes.position.count;
    // Colour: the piece's own vertex colours times its material colour.
    const color = new Float32Array(count * 3), base = piece.material.color, own = piece.material.vertexColors && g.attributes.color;
    for (let i = 0; i < count; i++) {
      color[i * 3] = base.r * (own ? own.getX(i) : 1);
      color[i * 3 + 1] = base.g * (own ? own.getY(i) : 1);
      color[i * 3 + 2] = base.b * (own ? own.getZ(i) : 1);
    }
    g.setAttribute("color", new THREE.BufferAttribute(color, 3));
    scratch.multiplyMatrices(inverse, piece.matrixWorld);
    g.applyMatrix4(scratch); // bind pose, in the owner's space
    const index = new Uint16Array(count * 4), weight = new Float32Array(count * 4);
    for (let i = 0; i < count; i++) { index[i * 4] = bone; weight[i * 4] = 1; }
    g.setAttribute("skinIndex", new THREE.BufferAttribute(index, 4));
    g.setAttribute("skinWeight", new THREE.BufferAttribute(weight, 4));
    g.clearGroups();
    return g;
  });
  const joined = mergeGeometries(geometries, false);
  for (const g of geometries) g.dispose();
  if (!joined) return null;
  // Shared corners become shared vertices again (merges had un-indexed them).
  const geometry = mergeVertices(joined);
  joined.dispose();
  geometry.computeBoundingSphere();
  geometry.userData.shared = true; // actor disposal must not free it
  return geometry;
}

// A rigged model drawn whole (no part addressed by itself: the drones) has
// parts that share a material, bones and bind; they draw as one SkinnedMesh
// per material, the parts' vertices as they were, one after another. Only
// rigid parts join (every vertex wholly on one bone) whose bones no other
// part of the group uses: the outline hull clusters per bone (outline.js),
// so the merged hull is the parts' hulls. Levels named <stem>_LOD<n> merge
// per level under one stem made of the parts' stems, and only when every
// level of that stem set merges, so the level pairs (model-lod.js) still pair.
const LEVEL = /^(.*)_LOD(\d+)$/;
export function rigidBones(geometry) {
  const index = geometry.attributes.skinIndex, weight = geometry.attributes.skinWeight;
  if (!index || !weight) return null;
  const bones = new Set();
  for (let i = 0; i < weight.count; i++) {
    if (weight.getX(i) !== 1 || weight.getY(i) || weight.getZ(i) || weight.getW(i)) return null;
    bones.add(index.getX(i));
  }
  return bones;
}
function attributeShape(geometry) {
  return Object.keys(geometry.attributes).sort().map(name => {
    const a = geometry.attributes[name];
    return `${name}:${a.itemSize}:${a.normalized}:${a.array.constructor.name}:${Boolean(a.isInterleavedBufferAttribute)}`;
  }).join(",") + (geometry.index ? ":indexed" : "");
}
function skinKey(mesh) {
  const { bones, boneInverses } = mesh.skeleton;
  return bones.map(b => b.uuid).join(",") + "|" + boneInverses.map(m => m.elements.join(",")).join(";") + "|" +
    mesh.bindMatrix.elements.join(",") + "|" + mesh.bindMode;
}
export function mergeSkinnedParts(root) {
  const groups = new Map();
  root.traverse((o) => {
    const g = o.geometry;
    if (!o.isSkinnedMesh || o.children.length || Array.isArray(o.material) || !o.visible ||
        Object.keys(g.morphAttributes).length || g.groups.length || g.drawRange.start || g.drawRange.count !== Infinity) return;
    const bones = rigidBones(g);
    if (!bones) return;
    const [, stem = o.name, level = ""] = LEVEL.exec(o.name) ?? [];
    o.updateMatrix();
    const key = [o.parent.uuid, level, o.material.uuid, skinKey(o), attributeShape(g), o.matrix.elements.join(","),
      o.castShadow, o.receiveShadow, o.layers.mask, o.renderOrder, o.frustumCulled].join("/");
    if (!groups.has(key)) groups.set(key, { level, parts: [], bones: new Set(), clash: false });
    const group = groups.get(key);
    for (const bone of bones) if (group.bones.has(bone)) group.clash = true; else group.bones.add(bone);
    group.parts.push({ mesh: o, stem });
  });
  // A stem set merges only when each of its levels merges.
  const sets = new Map();
  for (const group of groups.values()) {
    if (group.parts.length < 2) continue;
    group.stem = group.parts.map(p => p.stem).sort().join("+");
    const set = group.parts[0].mesh.parent.uuid + "/" + group.stem;
    if (!sets.has(set)) sets.set(set, []);
    sets.get(set).push(group);
  }
  let merged = 0;
  for (const list of sets.values()) {
    if (list.some(group => group.clash) || (list[0].level !== "" && list.length < 2)) continue;
    for (const { level, parts, stem } of list) {
      const first = parts[0].mesh, parent = first.parent;
      const geometry = mergeGeometries(parts.map(p => p.mesh.geometry), false);
      if (!geometry) continue;
      const mesh = new THREE.SkinnedMesh(geometry, first.material);
      mesh.name = level === "" ? stem : `${stem}_LOD${level}`;
      mesh.position.copy(first.position); mesh.quaternion.copy(first.quaternion); mesh.scale.copy(first.scale);
      mesh.castShadow = first.castShadow; mesh.receiveShadow = first.receiveShadow;
      mesh.layers.mask = first.layers.mask; mesh.renderOrder = first.renderOrder; mesh.frustumCulled = first.frustumCulled;
      mesh.bindMode = first.bindMode;
      mesh.bind(first.skeleton, first.bindMatrix);
      mesh.bindMatrixInverse.copy(first.bindMatrixInverse);
      // Run on a freshly loaded file: a part's userData is its GLB extras
      // (authoring notes such as rig_part), kept per part.
      mesh.userData.mergedExtras = parts.map(p => p.mesh.userData);
      // In the first part's place among its siblings.
      parent.add(mesh);
      parent.children.splice(parent.children.indexOf(first), 0, parent.children.pop());
      for (const { mesh: part } of parts) { part.removeFromParent(); part.geometry.dispose(); }
      merged++;
    }
  }
  return merged;
}
