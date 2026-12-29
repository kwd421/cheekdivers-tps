import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { deriveFromWorldMatrix } from "./world-matrix-derived.js";
import { copyInstanceDetail, instanceDetailCell, registerInstanceCell } from "../render/model-lod.js";
// A single forest-wide bounding sphere makes every tree/grass instance submit
// even when the camera sees one corner. Preserve the exact instances/materials,
// but give immutable spatial groups their own camera and shadow frustum bounds.
// merge (a map that is seen far across: a level camera): fixed instanced
// meshes of one geometry, material and flags share cells whatever element
// placed them, and small ones (under 64) are taken too. Without it each
// stone row and each wood's trunks stay a draw of their own: 128 of them
// (with as many outline twins) stood over 120 m off in the third-person
// field's view (2026-12-19). The merged cells hang from root; a source moved
// by more than a shift (turned or scaled ancestry), with detail levels of
// its own (model-lod.js), several materials, data that is not plain values,
// or an ancestor that is hidden or has data of its own (a building, a roof,
// a cover: what it says of its children would be lost), stays alone.
const plain=value=>value===null||["string","number","boolean"].includes(typeof value)||
  (Array.isArray(value)||Object.getPrototypeOf(value??0)===Object.prototype)&&Object.values(value).every(plain);
function mergeable(source,root){
  if(Array.isArray(source.material)||instanceDetailCell(source)!==undefined)return false;
  for(let o=source.parent;o&&o!==root;o=o.parent)
    if(!o.visible||o.isLOD||Object.keys(o.userData).some(key=>key!=="entity"))return false;
  return true;
}
export function partitionInstances(root, protectedObjects, cellSize = 32, { merge = false } = {}) {
  root.updateWorldMatrix(true, true);
  const sources=[];
  const collect=(object,held=false)=>{
    held ||= protectedObjects.has(object);
    held ||= object.isLOD;
    held ||= object.userData.renderPipeline === false;
    if(!held&&object.isInstancedMesh&&(merge||object.count>=64)&&object.count>0&&!object.children.length&&object.frustumCulled&&!object.morphTexture&&!object.userData.interactive)
      sources.push(object);
    for(const child of object.children)collect(child,held);
  };
  collect(root);
  const matrix=new THREE.Matrix4(),point=new THREE.Vector3(),color=new THREE.Color(),white=new THREE.Color(1,1,1),
    rootInverse=new THREE.Matrix4().copy(root.matrixWorld).invert();
  // Sources that may share cells: the same draw in every way but place.
  const groups=new Map();
  for(const source of sources){
    const toRoot=new THREE.Matrix4().multiplyMatrices(rootInverse,source.matrixWorld),e=toRoot.elements;
    const shifted=[e[0]-1,e[1],e[2],e[4],e[5]-1,e[6],e[8],e[9],e[10]-1].every(v=>Math.abs(v)<1e-6);
    let key=source.uuid;
    const {collisionInstances,entity,...data}=source.userData;
    if(merge&&shifted&&mergeable(source,root)&&plain(data)){
      try{key=[source.geometry.uuid,source.material.uuid,source.customDepthMaterial?.uuid,source.castShadow,source.receiveShadow,
        source.visible,source.renderOrder,source.layers.mask,Boolean(collisionInstances),JSON.stringify(data)].join("|");}catch{}
    }
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push({source,toRoot});
  }
  for(const members of groups.values()){
    const single=members.length===1,first=members[0].source;
    if(single&&first.count<64)continue;
    const size=instanceDetailCell(first) ?? cellSize,cells=new Map();
    for(const member of members){
      const {source}=member;
      for(let i=0;i<source.count;i++){
        source.getMatrixAt(i,matrix);
        point.setFromMatrixPosition(matrix).applyMatrix4(source.matrixWorld);
        const key=`${Math.floor(point.x/size)}:${Math.floor(point.z/size)}`;
        if(!cells.has(key))cells.set(key,[]);
        cells.get(key).push({member,index:i});
      }
    }
    if(single&&cells.size<2)continue;
    const tinted=members.some(({source})=>source.instanceColor),parent=single?first.parent:root;
    for(const [cell,entries] of cells){
      const chunk=new THREE.InstancedMesh(first.geometry,first.material,entries.length);
      chunk.name=`${first.name||"Static instances"} / ${cell}`;
      chunk.matrixAutoUpdate=false;
      if(single)chunk.matrix.copy(first.matrix);
      chunk.castShadow=first.castShadow;chunk.receiveShadow=first.receiveShadow;
      chunk.visible=first.visible;chunk.renderOrder=first.renderOrder;
      chunk.layers.mask=first.layers.mask;
      chunk.customDepthMaterial=first.customDepthMaterial;
      chunk.userData={...first.userData};
      if(!single)delete chunk.userData.entity;
      copyInstanceDetail(first,chunk);
      registerInstanceCell(chunk);
      // Placements are in the mesh's own space (world-query.js): a merged
      // cell's in root's, as its matrices.
      if(first.userData.collisionInstances)
        chunk.userData.collisionInstances=entries.map(({member,index})=>{
          const placed=member.source.userData.collisionInstances[index];
          if(single)return placed;
          point.set(placed.x,placed.y||0,placed.z).applyMatrix4(member.toRoot);
          return {...placed,x:point.x,y:placed.y===undefined?undefined:point.y,z:point.z};
        });
      entries.forEach(({member,index},local)=>{
        const {source}=member;
        source.getMatrixAt(index,matrix);
        if(!single)matrix.premultiply(member.toRoot);
        chunk.setMatrixAt(local,matrix);
        if(source.instanceColor){source.getColorAt(index,color);chunk.setColorAt(local,color);}
        else if(tinted)chunk.setColorAt(local,white);
      });
      chunk.computeBoundingSphere();chunk.computeBoundingBox();
      parent.add(chunk);
      // Fixed scenery ancestry; initialize under the final parent before freezing.
      // Forced: three (0.187) recomputes a world matrix only when its matrix
      // was updated, and a copied matrix (matrixAutoUpdate off) never is. A
      // chunk of a wood's trunks kept the identity: the world query placed its
      // collision instances in the wood's own frame, invisible trunks round
      // the map's middle that blocked walking and shots and darkened the
      // ground (ambient field) where nothing stood (user 2026-12-19).
      chunk.updateWorldMatrix(false,false,true);chunk.matrixWorldAutoUpdate=false;
    }
    for(const {source} of members){source.removeFromParent();source.dispose();}
  }
}

// Compile immutable scenery by material. A container's dozens of steel ribs
// must not become dozens of draw calls throughout an entire terminal.
// Doors, roof-cutaway groups, water and animated objects retain their identity.
// keepParts: the merged geometry lists its source pieces (userData.parts:
// geometry and root-local matrix), so an outline can be drawn per piece (outline.js).
export function batchSubtree(root, protectedObjects, minimum = 6, freezeWorldMatrices = false, keepParts = false, cellSize = null) {
  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert(),
    buckets = new Map();
  function collect(object, protectedParent = false) {
    const held = protectedParent || protectedObjects.has(object) || object.isLOD || object.userData.renderPipeline === false;
    if (
      !held &&
      object.isMesh &&
      !object.isInstancedMesh &&
      !object.isSkinnedMesh &&
      !Array.isArray(object.material) &&
      !object.material.isShaderMaterial &&
      !object.material.transparent &&
      object.visible &&
      !object.userData?.interactive &&
      !object.userData?.water &&
      !object.userData?.staticTerrainChunk
    ) {
      const cell = cellSize ? Math.floor(object.matrixWorld.elements[12] / cellSize) + ":" +
        Math.floor(object.matrixWorld.elements[14] / cellSize) + ":" : "";
      const key =
        cell +
        object.material.uuid +
        ":" +
        object.castShadow +
        ":" +
        object.receiveShadow +
        ":" +
        Boolean(object.userData.occluder) +
        ":" +
        (object.userData.visionOccluder !== false) +
        ":" +
        (object.userData.visionMask !== false) +
        ":" +
        Boolean(object.userData.visionTerrain) +
        ":" +
        (object.userData.playerOcclusionKind || "") +
        ":" +
        object.renderOrder +
        ":" +
        ["buried", "ground", "groundOverlay", "overhead"].filter((k) => object.userData[k]).join(",");
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(object);
    }
    for (const child of object.children) collect(child, held);
  }
  collect(root);
  for (const objects of buckets.values()) {
    if (objects.length < minimum) continue;
    const material = objects[0].material,
      geometries = [],
      // Extra UV sets (ribbons: world and edge) kept when every part has them.
      extraUvs = ["uv1", "uv2"].filter((name) => objects.every((o) => o.geometry.attributes[name]));
    for (const object of objects) {
      // Indexed conversion already allocates fresh attributes. Only the
      // nonindexed path needs a clone before applying object transforms.
      const geometry = object.geometry.index
        ? object.geometry.toNonIndexed() : object.geometry.clone();
      if (!geometry.attributes.normal) geometry.computeVertexNormals();
      if (!geometry.attributes.uv)
        geometry.setAttribute(
          "uv",
          new THREE.BufferAttribute(
            new Float32Array(geometry.attributes.position.count * 2),
            2,
          ),
        );
      if (material.vertexColors && !geometry.attributes.color) {
        const white = new Float32Array(geometry.attributes.position.count * 3);
        white.fill(1);
        geometry.setAttribute("color", new THREE.BufferAttribute(white, 3));
      }
      for (const name of Object.keys(geometry.attributes))
        if (
          ![
            "position",
            "normal",
            "uv",
            ...extraUvs,
            ...(material.vertexColors ? ["color"] : []),
          ].includes(name)
        )
          geometry.deleteAttribute(name);
      geometry.clearGroups();
      geometry.applyMatrix4(
        new THREE.Matrix4().multiplyMatrices(inverse, object.matrixWorld),
      );
      geometries.push(geometry);
    }
    const merged = mergeGeometries(geometries, false);
    for (const geometry of geometries) geometry.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    if (keepParts) merged.userData.parts = objects.map((object) => ({ geometry: object.geometry,
      matrix: new THREE.Matrix4().multiplyMatrices(inverse, object.matrixWorld) }));
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = "Static scenery";
    // Vertices are baked into root-local space; only the parent can move this leaf.
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = objects[0].castShadow;
    mesh.receiveShadow = objects[0].receiveShadow;
    mesh.renderOrder = objects[0].renderOrder;
    mesh.userData.occluder = Boolean(objects[0].userData.occluder);
    mesh.userData.visionOccluder = objects[0].userData.visionOccluder;
    mesh.userData.visionTerrain = Boolean(objects[0].userData.visionTerrain);
    mesh.userData.playerOcclusionKind = objects[0].userData.playerOcclusionKind;
    for (const k of ["buried", "ground", "groundOverlay", "overhead"]) if (objects[0].userData[k]) mesh.userData[k] = true;
    if (objects[0].userData.visionMask === false) mesh.userData.visionMask = false;
    root.add(mesh);
    if (freezeWorldMatrices) {
      // Opt in only for fixed root/ancestry; initialize under the final parent.
      mesh.updateWorldMatrix(false, false);
      mesh.matrixWorldAutoUpdate = false;
    }
    for (const object of objects) object.removeFromParent();
  }
}

// Fixed islands retain their authored ancestry (building visibility and doors).
// Only mixed containers need a route through the fixed islands.
const fixedRoots = new WeakSet();
let placementRevision = 0;
// Fixed roots opened by a later addition; a frozen arrival closes them again.
const reopened = new WeakSet();
export function fixedPlacementRevision() { return placementRevision; }
// Systems that keep a fixed object's place (render/cell-culling.js) hear of
// each explicit placement; returns the unsubscribe.
const placementListeners = new Set();
export function onStaticPlacement(listener) {
  placementListeners.add(listener);
  return () => placementListeners.delete(listener);
}
export function isFixedWorldBranch(root) { return fixedRoots.has(root); }
export function openWorldBranch(parent) {
  for (let node = parent; node && fixedRoots.has(node); node = node.parent) {
    fixedRoots.delete(node);
    reopened.add(node);
  }
}
// A late child frozen in place (a model that finished loading, its outline):
// its arrival opened every fixed ancestor, so without this each frame walks the
// whole surrounding scenery. A fixed LOD closes too: Three picks its level as
// it projects the scene (and the ground-projection capture picks its own), so
// an open LOD only kept its ancestors and their hundreds of fixed siblings in
// the per-frame walk (field-random: two "Fixed scenery" groups, 1,140 children).
function closeWorldBranch(parent) {
  let closed = false;
  for (let node = parent; node && reopened.has(node) &&
      node.children.every((child) => fixedRoots.has(child)); node = node.parent) {
    reopened.delete(node);
    fixedRoots.add(node);
    closed = true;
  }
  if (closed) placementRevision++;
}

// Explicit placement of a frozen object: preserve matrix-authored descendants
// and refresh their worlds even though automatic world updates are disabled.
export function updateStaticPlacement(root) {
  placementRevision++;
  for (const listener of placementListeners) listener(root);
  root.updateMatrix();
  root.parent?.updateWorldMatrix(true, false);
  const refresh = (object) => {
    if (object.matrixAutoUpdate) object.updateMatrix();
    if (object.parent) object.matrixWorld.multiplyMatrices(object.parent.matrixWorld, object.matrix);
    else object.matrixWorld.copy(object.matrix);
    object.matrixWorldNeedsUpdate = false;
    deriveFromWorldMatrix(object); // camera inverse, skinned bind inverse
    for (const child of object.children) refresh(child);
  };
  refresh(root);
}

export function finalizeStaticMatrices(root, protectedObjects) {
  root.updateWorldMatrix(true, true);
  const fixed = freezeStatic(root, false, protectedObjects);
  if (root.matrixWorldAutoUpdate) return;
  // Keep the map owner open for loot, effects and other later additions.
  fixedRoots.delete(root);
  if (fixed) partitionFixedChildren(root);
}
function partitionFixedChildren(object) {
  // Contiguous runs preserve traversal order: collider registration and render
  // batching read it, so gathering all fixed children at the end changes data.
  let run = [];
  const flush = () => {
    if (!run.length) return;
    const at = object.children.indexOf(run[0]), fixed = new THREE.Group();
    fixed.name = "Fixed scenery";
    object.add(fixed);
    for (const child of run) fixed.add(child); // Identity parent keeps exact locals.
    object.children.pop();
    object.children.splice(at, 0, fixed);
    fixed.updateWorldMatrix(false, false);
    fixed.matrixAutoUpdate = fixed.matrixWorldAutoUpdate = false;
    fixedRoots.add(fixed);
    run = [];
  };
  for (const child of [...object.children]) {
    if (fixedRoots.has(child)) run.push(child);
    else flush();
  }
  flush();
}
function freezeStatic(object, live, protectedObjects) {
  if (object.userData.interactive || object.userData.renderPipeline === false) return false;
  const prototype = Object.getPrototypeOf(object);
  if (![THREE.Group.prototype, THREE.Mesh.prototype, THREE.LOD.prototype,
    THREE.InstancedMesh.prototype, THREE.BatchedMesh.prototype].includes(prototype)) return false;
  // Instanced animation and custom render objects retain their own update policy.
  if (protectedObjects?.has(object) && object.isInstancedMesh) return false;
  // Freezing transforms must not move formerly live instance shadows into
  // the lower-frequency cache (its coverage differs at the edge of the view).
  if (object.isInstancedMesh && object.matrixAutoUpdate) object.userData.liveShadow = true;
  if (protectedObjects?.has(object) || object.userData.liveMatrix) {
    object.userData.liveMatrix = true;
    live = true;
  }
  object.matrixAutoUpdate = false;
  object.matrixWorldAutoUpdate = live;
  let fixed = !live;
  for (const child of object.children) if (!freezeStatic(child, live, protectedObjects)) fixed = false;
  fixedRoots.delete(object);
  if (fixed) fixedRoots.add(object);
  else if (!live) {
    partitionFixedChildren(object);
  }
  return fixed;
}
// A late model/outline inherits its parent's policy. Animated models explicitly
// keep a live branch, including a route through any formerly fixed ancestors.
export function freezeLateChild(parent, child, live = false) {
  if (parent.matrixAutoUpdate) return;
  child.updateWorldMatrix(true, true);
  const fixed = !live && freezeStatic(child, parent.matrixWorldAutoUpdate);
  if (fixed) closeWorldBranch(parent);
  else {
    for (let p = parent; p && !p.matrixWorldAutoUpdate; p = p.parent) {
      fixedRoots.delete(p);
    }
  }
}
