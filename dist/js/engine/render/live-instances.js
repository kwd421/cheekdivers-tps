import { packedArray, ReuseList, sortPrefix, trim } from "../lib/object-shape.js";
import * as THREE from "three";
import { prepareStreamingAttribute, uploadStreamingPrefix } from "./effect-batch.js";
import { instanceAppearance } from "./instance-appearance.js";
import { instanceTransform, supportsInstanceShader } from "./instance-shader.js";
import { lookMaterial, releaseLook, writeInstanceLook } from "./instance-look.js";
import { InstancedSkin, instanceSkinSize, skinCapacity } from "./actors/instanced-skin.js";
import { isFixedWorldBranch } from "../core/static-world.js";
import { liveShadowRange, shadowReaches } from "./shadow-proxy.js";

const white = new THREE.Color(1, 1, 1);
const billboard = new THREE.PlaneGeometry(1, 1);
const forward = new THREE.Vector3(0, 0, 1);
const compareDepth = (a, b) => b.z > a.z ? 1 : b.z < a.z ? -1 : a.object.id - b.object.id;
const byOrder = (a, b) => a.id - b.id;
const IN_VIEW = 1, CULLED = 0, OWN_DRAW = 2;

function makeMaterial(source) {
  const material = source.clone();
  material.onBeforeCompile = function (shader, renderer) {
    source.onBeforeCompile.call(source, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
attribute vec4 reedInstanceUv, reedInstanceTint;
varying vec4 reedTint;`)
      .replace("#include <uv_vertex>", `#include <uv_vertex>
#ifdef USE_MAP
vMapUv = reedInstanceUv.xy + vMapUv * reedInstanceUv.zw;
#endif
reedTint = reedInstanceTint;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec4 reedTint;")
      .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor *= reedTint;");
  };
  material.customProgramCacheKey = () => "reed-live-instances:" + source.customProgramCacheKey();
  return material;
}

// A batch's geometry: the source's own attributes (shared, never copied or
// uploaded again) plus its instance attributes. disposeShell frees only
// what the shell added.
function shellGeometry(source) {
  const shell = new THREE.BufferGeometry();
  shell.index = source.index;
  for (const name in source.attributes) shell.attributes[name] = source.attributes[name];
  for (const group of source.groups) shell.addGroup(group.start, group.count, group.materialIndex);
  shell.drawRange.start = source.drawRange.start;
  shell.drawRange.count = source.drawRange.count;
  shell.boundingSphere = source.boundingSphere;
  shell.boundingBox = source.boundingBox;
  shell.name = source.name;
  shell.userData.shellOf = source;
  return shell;
}
// The source may have been given another attribute or index since.
function syncShell(shell) {
  const source = shell.userData.shellOf;
  if (!source) return;
  if (shell.index !== source.index) shell.index = source.index;
  for (const name in source.attributes) if (shell.attributes[name] !== source.attributes[name]) shell.attributes[name] = source.attributes[name];
}
function disposeShell(shell) {
  const source = shell.userData.shellOf;
  if (!source) return shell.dispose();
  shell.index = null;
  for (const name in source.attributes) if (shell.attributes[name] === source.attributes[name]) delete shell.attributes[name];
  shell.dispose();
}

function instanceAttribute(size, capacity, name) {
  const attribute = prepareStreamingAttribute(new THREE.InstancedBufferAttribute(new Float32Array(size * capacity), size));
  attribute.name = name;
  return attribute;
}

function hasMorphs(geometry) {
  for (const _ in geometry.morphAttributes) return true;
  return false;
}
const instancedDepth = m => !m || supportsInstanceShader(m);
// A batch is named after the nearest named node of its first member (the
// profiler's draw rows: which part of which model each batch draws).
function sourceName(object, geometry) {
  for (let o = object; o && !o.isScene; o = o.parent) if (o.name) return o.name;
  return geometry.name || geometry.type;
}

function sameInputs(a, b) {
  for (let i = 0; i < b.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
// What record() read from an object, compared before it reads anything else:
// an unchanged mesh keeps its record (a crowd's parts every frame).
function unchanged(record, object, receiver) {
  const m = object.material;
  return record.material === m && record.version === m.version && record.map === m.map &&
    record.geometry === (object.isSprite ? billboard : object.geometry) && record.mask === object.layers.mask &&
    record.renderOrder === object.renderOrder && record.castShadow === object.castShadow &&
    record.receiveShadow === object.receiveShadow && record.receiver === receiver &&
    record.hook === object.onBeforeRender && record.depth === object.customDepthMaterial &&
    record.distance === object.customDistanceMaterial;
}

export class LiveInstances {
  // crowd: the system that walks the actor roots (render/crowd/actor-crowd.js)
  // and enlists their parts here: its `roots` are left out of the scene
  // collection, `collect(this)` runs in begin(). A unit whose every drawn
  // part went into a batch is hidden for the draw, so three does not walk
  // its nodes; crowd.opened(plan) hears of the others.
  constructor(scene, crowd = null) {
    this.scene = scene;
    this.crowd = crowd;
    this.root = new THREE.Group();
    this.root.name = "Live instances";
    this.root.matrixAutoUpdate = this.root.matrixWorldAutoUpdate = false;
    this.root.userData.liveInstanceBatch = true;
    // Warmup and disposal see every batch. During the draw only the
    // packed meshes are visited, in their original creation order.
    this.reserved = this.root.children;
    this.active = [];
    this.skinSources = new WeakMap();
    this.unitPlans = new ReuseList();
    this.hiddenUnits = new ReuseList();
    this.inputs = packedArray(13, undefined);
    this.batches = [];
    this.byKey = new Map();
    this.pending = new Map();
    this.pendingKeys = new ReuseList();
    this.records = new WeakMap();
    this.suppressed = new ReuseList();
    this.shadowTail = new ReuseList();
    this.frustum = new THREE.Frustum();
    this.projection = new THREE.Matrix4();
    this.sphere = new THREE.Sphere();
    this.origin = new THREE.Vector3();
    this.offset = new THREE.Vector3();
    this.scale = new THREE.Vector3();
    this.billboardMatrix = new THREE.Matrix4();
    this.cameraTurn = new THREE.Quaternion();
    this.billboardTurn = new THREE.Quaternion();
    this.roll = new THREE.Quaternion();
  }

  record(object, receiver) {
    const cached = this.records.get(object);
    if (cached && unchanged(cached, object, receiver)) return cached;
    const geometry = object.isSprite ? billboard : object.geometry;
    const bones = object.isSkinnedMesh ? instanceSkinSize(object) : 0;
    if (!geometry || Object.getPrototypeOf(object) !== THREE.Mesh.prototype && !object.isSprite && !bones ||
        !object.matrixWorldAutoUpdate || !geometry.attributes.position ||
        !instancedDepth(object.customDepthMaterial) || !instancedDepth(object.customDistanceMaterial) ||
        object.onBeforeShadow !== THREE.Object3D.prototype.onBeforeShadow ||
        object.onAfterShadow !== THREE.Object3D.prototype.onAfterShadow) return null;
    const state = instanceAppearance(object);
    if (!state || hasMorphs(geometry) && !(bones && state.flash) || (object.castShadow || bones) && !state.exact) return null;
    // Compare in place. Build a key string only when an input changes.
    // A presentation variant batches as its base (state.material), drawn
    // see-through when it is (a fade): its own values go per instance.
    const inputs = this.inputs, material = object.material;
    inputs[0] = geometry.id; inputs[1] = state.outline || state.material.id; inputs[2] = object.layers.mask;
    inputs[3] = object.renderOrder; inputs[4] = state.exact; inputs[5] = state.eyes ? "eyes" : state.flash ? "rig" : Boolean(state.data);
    inputs[6] = object.castShadow; inputs[7] = object.receiveShadow; inputs[8] = receiver; inputs[9] = bones;
    inputs[10] = object.customDepthMaterial?.id; inputs[11] = object.customDistanceMaterial?.id;
    inputs[12] = state.exact && material.transparent;
    let record = cached;
    if (!record || !sameInputs(record.inputs, inputs)) {
      record = { key: inputs.join("/"), inputs: inputs.slice(), geometry, object, receiver, bones, z: 0, inSun: false, inCamera: true,
        mask: object.layers.mask, unit: null };
      this.records.set(object, record);
    }
    record.material = material; record.version = material.version; record.map = material.map;
    record.renderOrder = object.renderOrder; record.castShadow = object.castShadow;
    record.receiveShadow = object.receiveShadow; record.hook = object.onBeforeRender;
    record.depth = object.customDepthMaterial; record.distance = object.customDistanceMaterial;
    record.state = state;
    return record;
  }

  collect(object, receiver, reserve, seen, casts = true, unit = null) {
    if ((!reserve && (!object.visible || !object.matrixWorldAutoUpdate && isFixedWorldBranch(object))) ||
        object.userData.renderPipeline === false || object.userData.groundProjection || object.userData.liveInstanceBatch ||
        object.isGroup && object.renderOrder) return;
    receiver &&= object.userData.groundProjectionReceiver !== false;
    if ((object.isMesh || object.isSprite) && (casts || !object.castShadow)) {
      const record = this.record(object, receiver);
      if (record && (!seen || !seen.has(object))) {
        seen?.add(object);
        record.unit = unit;
        this.enlist(record);
      }
    }
    const units = object.isScene ? this.crowd?.roots : null;
    for (const child of object.children) {
      if (units?.has(child) && !reserve) continue;
      this.collect(child, receiver, reserve, seen, casts, unit ?? (units?.has(child) ? child : null));
    }
  }

  enlist(record) {
    // The per-key lists stay between frames (emptied, not dropped).
    let members = this.pending.get(record.key);
    if (!members) this.pending.set(record.key, members = new ReuseList());
    if (!members.count) this.pendingKeys.push(record.key);
    members.push(record);
  }

  // IN_VIEW: drawn by the batch; CULLED: drawn by nothing (out of the view
  // and of the shadow's, or not visible); OWN_DRAW: three draws it itself
  // (a reflected or sheared transform).
  inView(record) {
    const { object, state, geometry } = record;
    record.inSun = object.castShadow;
    if (!object.material.visible || !state.material.visible || object.layers.mask === 0) return CULLED;
    const shear = state.exact && geometry.userData.instanceShear && !record.bones;
    if (!object.isSprite && !instanceTransform(object.matrixWorld, shear)) return OWN_DRAW;
    record.inCamera = true;
    if (!object.frustumCulled) return IN_VIEW;
    if (object.isSprite) return this.frustum.intersectsSprite(object) ? IN_VIEW : CULLED;
    const bounded = object.boundingSphere === undefined ? geometry : object;
    if (!bounded.boundingSphere) bounded.computeBoundingSphere();
    const sphere = this.sphere.copy(bounded.boundingSphere).applyMatrix4(object.matrixWorld);
    if (shear) sphere.radius *= Math.SQRT2;
    record.inSun = object.castShadow && !!this.shadow?.intersectsSphere(sphere);
    record.inCamera = this.frustum.intersectsSphere(sphere);
    if (!record.inCamera && record.inSun && this.sun && !record.unit && !shadowReaches(this.frustum, sphere, this.sun)) {
      object.layers.mask = 0;
      this.suppressed.push(record);
      return CULLED;
    }
    return record.inCamera || record.inSun ? IN_VIEW : CULLED;
  }

  // units: actor roots not yet registered (spawn pool samples): their parts
  // get batches even alone, as a crowd unit's do in play.
  prepare(roots = [], units = []) {
    const seen = new Set();
    for (const root of units) this.collect(root, true, true, seen, true, root);
    for (const root of [this.scene, ...roots]) this.collect(root, true, true, seen);
    this.root.visible = true;
    const show = batch => { batch.mesh.count = 1; batch.mesh.visible = true; };
    for (const list of this.pending.values()) {
      const records = list.items.slice(0, list.count);
      if (records.length < 2 && !records.some(r => r.unit && !r.state.whole)) continue;
      const capacity = records[0].bones ? Math.min(skinCapacity, records.length) : records.length;
      show(this.reserve(records, capacity));
      // An actor's opaque part fades out see-through when it falls (a fade
      // copy, instance-look.js): its see-through batch is drawn now too, so
      // its program links under the loading screen, not at the first fall,
      // and with room for every member: a blast fells many at once, and a
      // batch that grows then is rebuilt (buffers, VAO, bone texture) mid-raid.
      const first = records[0];
      if (first.unit && first.state.exact && !first.state.flash && !first.inputs[12]) {
        const inputs = first.inputs.slice();
        inputs[12] = true;
        show(this.reserve([{ ...first, inputs, key: inputs.join("/") }], capacity));
      }
    }
    this.pending.clear();
    this.pendingKeys.clear();
  }

  reserve(records, capacity) {
    const { key, geometry, state, object, receiver, bones, inputs } = records[0];
    const { material, exact, data } = state, transparent = inputs[12];
    let batch = this.byKey.get(key);
    if (!batch) {
      // A shader with its own instance inputs (state.data) reads them under
      // REED_INSTANCE_DATA in both stages (three defines USE_INSTANCING in the
      // vertex stage only). Its material draws only in batches.
      if (data && !exact && !("REED_INSTANCE_DATA" in (material.defines ??= {}))) {
        material.defines.REED_INSTANCE_DATA = "";
        material.needsUpdate = true;
      }
      const skin = bones ? new InstancedSkin(bones, capacity, this.skinSources) : null;
      // Exact materials draw through a copy with the instance look
      // (instance-look.js: a flashed or fading member's own values).
      const mesh = new THREE.InstancedMesh(geometry, skin ? skin.material(material, transparent) :
        exact ? lookMaterial(material, transparent, geometry.userData.instanceShear) : data ? material : makeMaterial(material), capacity);
      mesh.name = "Live instances / " + sourceName(object, geometry);
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = mesh.matrixWorldAutoUpdate = false;
      mesh.layers.mask = object.layers.mask;
      mesh.renderOrder = object.renderOrder;
      mesh.castShadow = object.castShadow;
      mesh.receiveShadow = object.receiveShadow;
      mesh.userData.outline = object.userData.outline;
      mesh.userData.groundProjectionReceiver = receiver;
      mesh.userData.liveInstanceBatch = true;
      if (exact && !state.flash) mesh.onBeforeRender = object.onBeforeRender;
      if (skin && object.castShadow) {
        mesh.customDepthMaterial = skin.material(object.customDepthMaterial ?? new THREE.MeshDepthMaterial(), false, false);
        mesh.customDistanceMaterial = skin.material(object.customDistanceMaterial ?? new THREE.MeshDistanceMaterial(), false, false);
      } else if (object.castShadow) { // the members' own (a detail level's fade, model-lod.js)
        mesh.customDepthMaterial = object.customDepthMaterial;
        mesh.customDistanceMaterial = object.customDistanceMaterial;
      }
      batch = { key, mesh, geometry, material, capacity: 0, exact, skin, ownedMaterial: !!skin || !exact && !data };
      if (mesh.castShadow) batch.sunRange = liveShadowRange(mesh, this.shadowTail);
      this.byKey.set(key, batch);
      this.batches.push(batch);
      if (this.root.parent !== this.scene) this.scene.add(this.root);
      this.root.add(mesh);
    } else if (batch.capacity >= capacity) return batch;
    else {
      batch.mesh.dispose();
      disposeShell(batch.mesh.geometry);
      batch.mesh.instanceMatrix = instanceAttribute(16, capacity, "instanceMatrix");
      batch.skin?.resize(capacity);
    }
    const { mesh } = batch;
    batch.capacity = capacity;
    prepareStreamingAttribute(mesh.instanceMatrix);
    mesh.instanceMatrix.name ||= "instanceMatrix";
    mesh.geometry = shellGeometry(geometry);
    if (state.flash) batch.skin.prepareRig(mesh, object, capacity, state);
    if (exact) mesh.geometry.setAttribute("reedInstanceLook", batch.look = instanceAttribute(4, capacity, "reedInstanceLook"));
    else {
      mesh.geometry.setAttribute("reedInstanceUv", batch.uv = instanceAttribute(4, capacity, "reedInstanceUv"));
      mesh.geometry.setAttribute("reedInstanceTint", batch.tint = instanceAttribute(4, capacity, "reedInstanceTint"));
      if (data) mesh.geometry.setAttribute("reedInstanceData", batch.payload = instanceAttribute(4, capacity, "reedInstanceData"));
    }
    return batch;
  }

  // canCast(root): whether a unit's shadow casters may be batched (asked per
  // unit by the crowd).
  begin(camera, shadow = null, canCast = null, shadowCamera = null) {
    const { projection, frustum, cameraTurn } = this;
    this.activeCount = 0;
    this.frame = (this.frame ?? 0) + 1;
    this.shadow = shadow;
    this.sun = shadowCamera?.isOrthographicCamera ? shadowCamera : null;
    this.canCast = canCast;
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    cameraTurn.setFromRotationMatrix(camera.matrixWorld);
    if (this.root.visible) for (const mesh of this.reserved) mesh.visible = false;
    this.root.visible = true;
    this.collect(this.scene, true, false);
    this.crowd?.collect(this, camera);
    const keys = this.pendingKeys.items;
    for (let k = 0; k < this.pendingKeys.count; k++) {
      const list = this.pending.get(keys[k]), records = list.items, batch = this.byKey.get(keys[k]);
      // A unit's part batches even alone (its unit can then leave three's
      // traversal); a loose singleton keeps Three's own culling.
      const alone = !batch && (!records[0].unit || records[0].state.whole);
      if (alone && list.count < 2 && !(this.sun && records[0].object.castShadow)) { list.clear(); continue; }
      let count = 0;
      for (let i = 0; i < list.count; i++) {
        const record = records[i], seen = this.inView(record);
        if (seen === IN_VIEW) records[count++] = record;
        // Three would cull it too: nothing of its unit is left to draw.
        else if (seen === CULLED && record.unit) record.unit.packed++;
      }
      list.cut(count);
      if (!count || alone && count < 2) { list.clear(); continue; }
      if (records[0].bones && count > skinCapacity) list.cut(count = skinCapacity);
      const capacity = Math.max(count, (batch?.capacity ?? 1) * 2);
      const ready = batch?.capacity >= count ? batch :
        this.reserve(records, records[0].bones ? Math.min(skinCapacity, capacity) : capacity);
      ready.sunRange?.(shadow && shadowCamera, records, count);
      this.pack(ready, records, count, camera);
      list.clear();
    }
    this.pendingKeys.clear();
    trim(this.active, this.activeCount);
    sortPrefix(this.active, this.activeCount, byOrder);
    this.root.children = this.active;
    const plans = this.unitPlans.items;
    for (let p = 0; p < this.unitPlans.count; p++) {
      const plan = plans[p];
      if (!plan.open && plan.packed === plan.shown) {
        plan.root.visible = false;
        this.hiddenUnits.push(plan.root);
        continue;
      }
      // Three draws the rest of this unit: the batched parts leave its draw.
      const parts = plan.parts.items;
      for (let i = 0; i < plan.parts.count; i++) {
        const record = parts[i];
        record.mask = record.object.layers.mask;
        record.object.layers.mask = 0;
        this.suppressed.push(record);
      }
      this.crowd?.opened(plan);
    }
    // The profiler's count: units drawn only through batches this frame.
    this.batchedUnits = this.hiddenUnits.count;
    this.unitPlans.clear();
  }

  // visible[0 .. n): the batch's members drawn this frame.
  pack({ mesh, material, uv, tint, payload, look, skin }, visible, n, camera) {
    const { projection, origin, offset, scale, billboardMatrix, cameraTurn, billboardTurn, roll } = this;
    const state = visible[0].state, drawn = mesh.material;
    if (tint && !payload && !state.atlas) {
      drawn.visible = material.visible;
      drawn.opacity = material.opacity;
      drawn.color.copy(material.color);
    }
    // The look copy follows its base's colour and map (opacity and emissive
    // are per instance).
    if (look && drawn !== material) {
      if (drawn.color && material.color) drawn.color.copy(material.color);
      if (drawn.map !== material.map) drawn.map = material.map;
    }
    if (drawn.transparent) {
      // Back to front inside the draw; Three sorts the draw among other
      // transparent ones by its bounding sphere centre: the instances' centre.
      const centre = (mesh.boundingSphere ||= new THREE.Sphere()).center.set(0, 0, 0);
      for (let i = 0; i < n; i++) {
        const record = visible[i];
        origin.setFromMatrixPosition(record.object.matrixWorld);
        centre.add(origin);
        record.z = origin.applyMatrix4(projection).z;
      }
      centre.divideScalar(n);
      if (n > 1) sortPrefix(visible, n, compareDepth);
    }
    syncShell(mesh.geometry);
    this.active[this.activeCount++] = mesh;
    mesh.visible = true;
    mesh.count = n;
    for (let i = 0; i < n; i++) {
      const record = visible[i], { object, state } = record, rect = state.uv;
      let matrix = object.matrixWorld;
      if (object.isSprite) {
        scale.setFromMatrixScale(matrix);
        billboardTurn.copy(cameraTurn).multiply(roll.setFromAxisAngle(forward, object.material.rotation));
        if (camera.isPerspectiveCamera && !object.material.sizeAttenuation) {
          origin.setFromMatrixPosition(matrix).applyMatrix4(camera.matrixWorldInverse);
          scale.multiplyScalar(-origin.z);
        }
        offset.set((.5 - object.center.x) * scale.x, (.5 - object.center.y) * scale.y, 0).applyQuaternion(billboardTurn);
        origin.setFromMatrixPosition(matrix).add(offset);
        matrix = billboardMatrix.compose(origin, billboardTurn, scale);
      }
      mesh.setMatrixAt(i, matrix);
      skin?.write(i, object, this.frame, state);
      if (state.flash) state.flash.toArray(look.array, i * 4);
      else if (look) writeInstanceLook(look, i, object.material);
      if (uv) {
        uv.setXYZW(i, rect?.x ?? 0, rect?.y ?? 0, rect?.z ?? 1, rect?.w ?? 1);
        const color = (state.atlas ? object.material.color : state.color) || white;
        const opacity = state.atlas ? object.material.opacity : state.opacity ?? 1;
        tint.setXYZW(i, color.r, color.g, color.b, opacity);
      }
      if (payload) {
        const p = state.data;
        payload.setXYZW(i, p.x, p.y, p.z, p.w);
      }
      if (record.unit) {
        record.unit.packed++;
        record.unit.parts.push(record);
      } else {
        object.layers.mask = 0;
        this.suppressed.push(record);
      }
    }
    uploadStreamingPrefix(mesh.instanceMatrix, mesh.count);
    if (look) uploadStreamingPrefix(look, mesh.count);
    if (uv) { uploadStreamingPrefix(uv, mesh.count); uploadStreamingPrefix(tint, mesh.count); }
    if (payload) uploadStreamingPrefix(payload, mesh.count);
    skin?.upload(mesh.count);
  }

  end() {
    const hidden = this.hiddenUnits.items, suppressed = this.suppressed.items;
    for (let i = 0; i < this.hiddenUnits.count; i++) hidden[i].visible = true;
    this.hiddenUnits.clear();
    for (let i = 0; i < this.suppressed.count; i++) suppressed[i].object.layers.mask = suppressed[i].mask;
    this.suppressed.clear();
    for (const mesh of this.root.children) {
      mesh.visible = false;
      mesh.count = 0;
    }
    this.root.children = this.reserved;
    this.root.visible = false;
  }

  dispose() {
    this.end();
    for (const { mesh, skin, ownedMaterial, exact, material } of this.batches) {
      if (exact && !skin) releaseLook(material);
      mesh.removeFromParent();
      mesh.dispose();
      disposeShell(mesh.geometry);
      if (ownedMaterial) mesh.material.dispose();
      if (skin) {
        mesh.customDepthMaterial?.dispose();
        mesh.customDistanceMaterial?.dispose();
        skin.dispose();
      }
    }
    this.active.length = this.batches.length = 0;
    this.byKey.clear();
    this.pending.clear();
    this.pendingKeys.clear();
  }
}
