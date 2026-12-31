import * as THREE from "three";
import { batchOutline, ownsLines, stockOutlineKey } from "./actors/outline.js";
import { cellFadeMaterial, isInstanceCell } from "./model-lod.js";
import { prepareStreamingAttribute, uploadStreamingPrefix } from "./effect-batch.js";
import { CellCulling } from "./cell-culling.js";
import { GrassCells, SpatialBranches, shown } from "./spatial-branches.js";
import { derivedMaterial } from "./asset-registry.js";
import { receiverBounds, receiverCells } from "./ground-receivers.js";

function fixed(object) {
  for (let p = object; p && !p.isScene; p = p.parent)
    if (p.matrixWorldAutoUpdate || p.userData.liveMatrix || p.userData.renderPipeline === false ||
        p.renderOrder && p.isGroup) return false;
  return true;
}

// A still prop that can hide later (userData.hideable, e.g. a destructible
// one): its plain meshes are frozen in place and join as single placements.
function hideable(object) {
  for (let p = object; p; p = p.parent) if (p.userData.hideable) return true;
  return false;
}
const single = (object) => Object.getPrototypeOf(object) === THREE.Mesh.prototype && hideable(object);
const instanceCount = (object) => object.isInstancedMesh ? object.instanceMatrix.count : 1;

// A fixed prop can also be deployed as an ordinary live mesh. Three stores
// the last program on the material and would select it again twice per frame
// while both are visible. Isolate the instanced use of immutable assets only.
function placementMaterial(object) {
  const source = object.material;
  const shared = source.userData.shared || source.userData.sharedLook;
  if (object.isInstancedMesh || object.userData.outline || !shared || source.isShaderMaterial)
    return source;
  return derivedMaterial(source, "spatial instances", template => {
    const copy = template.clone();
    // Material.copy omits the look hooks (toon lighting, roof cuts).
    copy.onBeforeCompile = template.onBeforeCompile;
    copy.customProgramCacheKey = template.customProgramCacheKey;
    copy.onBeforeRender = template.onBeforeRender;
    return copy;
  });
}

function beneath(object, root) {
  for (let p = object; p; p = p.parent) if (p === root) return true;
  return false;
}

// Coalesce compatible, already partitioned immutable placements. Keep the
// source chunks for room/LOD visibility, shadow culling and collision data.
export class SpatialInstances {
  constructor(scene) {
    this.scene = scene;
    this.batches = [];
    this.lods = new Set();
    this.blends = new WeakMap();
    this.frustum = new THREE.Frustum();
    this.projection = new THREE.Matrix4();
    this.hidden = [];
    this.cached = [];
    // LODs whose every level draws through a batch (wholeLods), hidden from
    // three for the draw once their levels are: three walked ~1,100 such
    // nodes on the third-person field in every pass and updated each LOD
    // again after visitLod had (2026-12-19).
    this.wholeLods = [];
    this.grass = [];
    this.hiddenLods = [];
    this.draws = 0;
    this.branches = new SpatialBranches();
    // The draw being prepared (begin): what the walk's visits read.
    this.view = { camera: null, frustum: this.frustum, shadow: null, caster: false };
    this.visitLod = (lod, node, blank) => {
      const camera = this.view.camera;
      if (!lod.autoUpdate || !lod.visible || !lod.layers.test(camera.layers) || (lod.parent !== node && !shown(lod))) return;
      if (!blank || lod.update !== THREE.LOD.prototype.update || lod.levels[lod.levels.length - 1] !== blank) {
        lod.update(camera);
        if (lod.userData.blendLevels) {
          const pair = this.blends.get(lod);
          if (pair) blendLevels(camera, lod, pair);
        }
        return;
      }
      // A fixed cell at its empty far level has no entries to draw. Stay
      // there only beyond the outer threshold. At the edge give Three the
      // exact choice again, including its zoom and hysteresis.
      if (!blank.object.visible || lod.getCurrentLevel() !== lod.levels.length - 1 ||
          !beyond(camera, lod, blank.distance)) lod.update(camera);
      if (blank.object.visible) {
        lod.visible = false;
        this.hiddenLods.push(lod);
      }
    };
    this.visitEntry = (entry, node) => this.place(entry, node);
    this.clearEntry = (entry) => this.count(entry, 0, 0);
    // The fixed worlds' plain leaves, culled by cells (cell-culling.js).
    this.cells = new CellCulling();
  }
  // A fixed world branch drawn by the main camera (the map, an alternate
  // world look) joins the cell culling; its instanced placements stay here.
  cullCells(root) {
    const entries = new Set();
    for (const { entries: list } of this.batches) for (const { object } of list) entries.add(object);
    this.cells.add(root, entries);
  }

  prepare(root, cachedCasters) {
    if (!root) return;
    const groups = new Map(), matrix = new THREE.Matrix4(), placements = new Map();
    // Levels and outline twins can share the same immutable source buffer.
    // Keep one premultiplied copy per placement in this preparation. The
    // source attribute alone is insufficient under different parent poses.
    const identity = new THREE.Matrix4();
    const worldTransforms = object => {
      const { instanceMatrix, matrixWorld } = object;
      if (!object.isInstancedMesh) return matrixWorld.toArray(new Float32Array(16));
      // Cells partitioned directly in world space (notably grass) already
      // own this exact immutable array. Density changes the prefix length.
      if (matrixWorld.equals(identity) && instanceMatrix.usage === THREE.StaticDrawUsage)
        return instanceMatrix.array;
      const stored = placements.get(instanceMatrix);
      if (stored && stored.world.equals(matrixWorld)) return stored.transforms;
      const transforms = new Float32Array(16 * instanceMatrix.count);
      for (let i = 0; i < instanceMatrix.count; i++) {
        object.getMatrixAt(i, matrix);
        matrix.premultiply(matrixWorld).toArray(transforms, i * 16);
      }
      placements.set(instanceMatrix, { world: matrixWorld, transforms });
      return transforms;
    };
    root.traverse(object => {
      const outline = object.userData.outline;
      const placed = single(object);
      if (!placed && !isInstanceCell(object) && !(outline && isInstanceCell(object.parent))) return;
      const { geometry, material } = object;
      const cached = object.castShadow && beneath(object, cachedCasters);
      if (!(object.isInstancedMesh || placed) || !fixed(object) || Array.isArray(material) || material.transparent ||
          (object.castShadow && !cached && !object.userData.liveShadow && !object.parent.isLOD && !placed) ||
          object.morphTexture || object.customDistanceMaterial ||
          object.userData.groundProjectionReceiver === false || object.userData.groundProjection) return;
      // Lines of an object that recolours them alone (outline.js ownsLines: a
      // cover's mark) batch with the other twins that own theirs in the same
      // ink, apart from the shared ones, and draw with a material of the
      // batch's own (batchOutline): a recoloured twin draws as itself (place)
      // and the rest keep their colour. Each alone, a camp's sandbags were 38
      // draws of 14k triangles (2026-12-19).
      const own = outline && ownsLines(object);
      const stock = outline ? stockOutlineKey(material) : null, ink = stock && (own ? "own:" + stock : stock);
      // A shared variant of a line (asset-registry.js derivedMaterial: a cut
      // trunk's) batches with the twins drawn with that same material.
      const variant = outline && !own && material.userData.derivedFrom !== undefined;
      if (outline ? !(ink || own || variant) : object.onBeforeRender !== THREE.Object3D.prototype.onBeforeRender) return;
      const key = [geometry.id, ink || material.id, object.layers.mask, object.renderOrder,
        object.castShadow, object.receiveShadow, cached, Boolean(object.instanceColor),
        Boolean(object.userData.grass), Boolean(object.userData.foliage),
        // A shared depth material of its own (leaf cards): batched with it.
        object.customDepthMaterial?.id ?? ""].join("/");
      if (!groups.has(key)) groups.set(key, { cached, objects: [], ownInk: Boolean(own && ink) });
      groups.get(key).objects.push(object);
    });
    for (const { cached, objects, ownInk } of groups.values()) {
      if (objects.length < 2) continue;
      const lines = ownInk ? batchOutline(objects[0]) : null;
      if (ownInk && !lines) continue;
      const first = objects[0], capacity = objects.reduce((sum, object) => sum + instanceCount(object), 0);
      const label = first.parent.userData.modelPropId || first.material.name ||
        (first.userData.outline ? "outline" : first.userData.foliage ? "foliage" : first.geometry.type);
      const make = (caster) => {
        const mesh = new THREE.InstancedMesh(first.geometry, lines?.material ?? placementMaterial(first), capacity);
        mesh.name = "Spatial instances / " + label;
        mesh.layers.mask = first.layers.mask;
        mesh.renderOrder = first.renderOrder;
        mesh.castShadow = caster;
        mesh.customDepthMaterial = first.customDepthMaterial;
        mesh.receiveShadow = first.receiveShadow;
        mesh.userData.outline = first.userData.outline;
        // A moving leaf keeps its projection behaviour after batching.
        mesh.userData.grass = first.userData.grass;
        mesh.userData.foliage = first.userData.foliage;
        mesh.onBeforeRender = lines?.hook ?? first.onBeforeRender;
        mesh.matrixWorldAutoUpdate = false;
        mesh.frustumCulled = false;
        mesh.count = 1; // Preload the fixed buffer and program.
        prepareStreamingAttribute(mesh.instanceMatrix);
        if (first.instanceColor)
          mesh.instanceColor = prepareStreamingAttribute(new THREE.InstancedBufferAttribute(new Float32Array(3 * capacity), 3));
        this.scene.add(mesh);
        return mesh;
      };
      const mesh = make(false), caster = first.castShadow && !cached ? make(true) : null;
      const entries = objects.map(object => {
        const parent = object.userData.outline ? object.parent : object;
        if (parent.parent.isLOD) this.lods.add(parent.parent);
        const bounded = object.isInstancedMesh ? object : object.geometry;
        if (!bounded.boundingSphere) bounded.computeBoundingSphere();
        const sphere = bounded.boundingSphere.clone().applyMatrix4(object.matrixWorld);
        const transforms = worldTransforms(object);
        // An outline's colour may change later (a cover lit white): it then
        // draws as itself until the colour is back.
        return { object, material: object.material, transforms, sphere, mask: object.layers.mask,
          color: object.userData.outline ? object.material.color.clone() : null,
          count: 0, shadowCount: 0, single: !object.isInstancedMesh };
      });
      const batch = { mesh, caster, entries, cached, count: 0, shadowCount: 0, changed: false, shadowChanged: false };
      if (!mesh.userData.outline && !mesh.userData.foliage && !mesh.userData.grass && objects.every(receiverBounds))
        receiverCells.set(mesh, []);
      for (const entry of entries) entry.batch = batch;
      this.batches.push(batch);
    }
    const batched = new Map(), blanks = new Map();
    for (const { entries } of this.batches) for (const entry of entries) batched.set(entry.object, entry);
    this.wholeLods = [];
    for (const lod of this.lods) {
      const entries = [];
      let whole = true;
      lod.traverse(o => { if (o === lod || !whole) return; if (batched.has(o)) entries.push(batched.get(o)); else if (o.isMesh || o.isLine || o.isPoints || o.isSprite || o.isLight) whole = false; });
      if (!whole || !entries.length) continue;
      const record = { lod, self: -1 };
      for (const entry of entries) entry.whole = record;
      this.wholeLods.push(record);
      // Only paired, fully batched levels whose shadows are independent.
      if (lod.userData.blendLevels && entries.length === 2 && entries.every(e => !e.object.castShadow)) {
        this.blends.set(lod, entries);
        for (const { batch } of entries) if (!batch.fade) {
          const mesh = batch.mesh, source = mesh.geometry;
          mesh.geometry = source.clone();
          batch.fade = prepareStreamingAttribute(new THREE.InstancedBufferAttribute(new Int8Array(mesh.instanceMatrix.count), 1, true));
          mesh.geometry.setAttribute("cellFade", batch.fade);
          mesh.material = derivedMaterial(mesh.material, "cell fade", cellFadeMaterial);
        }
      }
      // Only unadorned, immutable LOD cells. Normal models, independently
      // animated parts and partially batched children still visit each level.
      const last = lod.levels.at(-1);
      if (last?.object.isGroup && !last.object.children.length && lod.levels.length === entries.length + 1 &&
          entries.every(e => isInstanceCell(e.object) && e.object.parent === lod) &&
          lod.levels.every(level => level === last || batched.has(level.object))) blanks.set(lod, last);
    }
    const grouped = new Set(), stands = new Set();
    this.grass.length = 0;
    for (const lod of blanks.keys()) if (lod.parent?.userData.grassCells) stands.add(lod.parent);
    for (const stand of stands) {
      if (!stand.children.every(lod => blanks.has(lod) && lod.autoUpdate && lod.update === THREE.LOD.prototype.update &&
          lod.levels.every(({ object }) => !object.castShadow && !object.children.length))) continue;
      for (const lod of stand.children) grouped.add(lod);
      this.grass.push(new GrassCells(stand, blanks, batched));
    }
    this.wholeLods = this.wholeLods.filter(({ lod }) => !grouped.has(lod));
    this.branches.build(this.batches, this.lods, blanks, grouped);
    this.cullCells(root);
  }

  begin(camera, sun) {
    const { frustum, projection } = this;
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.cells.begin(frustum);
    if (!this.batches.length) return;
    this.draws++;
    if (sun) sun.shadow.updateMatrices(sun);
    const view = this.view;
    view.camera = camera;
    view.shadow = sun?.shadow.getFrustum() ?? null;
    // Only what changed is counted again: an entry's drawn and shadow counts
    // move its batch's totals (count), and a batch is uploaded only then.
    for (const stand of this.grass) stand.draw(camera, this);
    this.branches.walk(this.visitLod, this.visitEntry, this.clearEntry);
    for (const batch of this.batches) {
      const { mesh, caster, entries } = batch;
      mesh.count = batch.count;
      mesh.visible = batch.count > 0;
      if (batch.changed && batch.count) this.upload(mesh, entries, "count");
      if (batch.fade && batch.count && (batch.changed || batch.fadeChanged)) {
        let at = 0;
        for (const e of entries) if (e.count) {
          batch.fade.array.fill(e.fade || 0, at, at + e.count);
          at += e.count;
        }
        uploadStreamingPrefix(batch.fade, at);
        batch.fadeChanged = false;
      }
      if (caster) {
        caster.count = batch.shadowCount;
        caster.visible = false;
        if (batch.shadowChanged && batch.shadowCount) this.upload(caster, entries, "shadowCount");
      }
      batch.changed = batch.shadowChanged = false;
    }
    this.hideWholeLods();
  }

  // After the walk: a LOD all of whose shown levels went into batches (place
  // hid them) leaves three's walk with its levels; one level drawing as
  // itself (a cover lit) keeps it.
  hideWholeLods() {
    const draw = this.draws;
    for (const record of this.wholeLods) {
      const lod = record.lod;
      if (record.self === draw || !lod.visible) continue;
      lod.visible = false;
      this.hiddenLods.push(lod);
    }
  }

  // An entry under a shown node (or none): hidden from three while its batch
  // draws it, counted where the camera and the sun's shadow see it.
  place(entry, node) {
    const { object } = entry;
    // Most levels on a field are off. Clear once when a level changes,
    // without reading its material or testing the frustum on later draws.
    if (!object.visible) {
      if (entry.count || entry.shadowCount) this.count(entry, 0, 0);
      return;
    }
    const { material, mask, sphere, color, batch } = entry, { frustum, shadow } = this.view;
    const ready = object.material === material && material.visible && object.layers.mask === mask &&
      (!color || color.equals(material.color)) && (object.parent === node || shown(object));
    // A shown level that draws as itself this time keeps its LOD in three's walk.
    if (!ready && entry.whole) entry.whole.self = this.draws;
    if (ready) {
      object.layers.mask = 0;
      this.hidden.push(entry);
      if (batch.cached) this.cached.push(entry);
    }
    const size = entry.single ? 1 : object.count;
    const drawn = ready && (!object.frustumCulled || frustum.intersectsSphere(sphere)) ? size : 0;
    const depth = batch.caster && shadow && ready && (!object.frustumCulled || shadow.intersectsSphere(sphere)) ? size : 0;
    this.count(entry, drawn, depth);
  }

  count(entry, drawn, depth) {
    const batch = entry.batch;
    if (entry.count !== drawn) {
      batch.count += drawn - entry.count;
      batch.changed = true;
      entry.count = drawn;
    }
    if (entry.shadowCount !== depth) {
      batch.shadowCount += depth - entry.shadowCount;
      batch.shadowChanged = true;
      entry.shadowCount = depth;
    }
  }

  upload(mesh, entries, countKey) {
    const { instanceMatrix, instanceColor } = mesh;
    const cells = receiverCells.get(mesh);
    if (cells) cells.length = 0;
    let at = 0;
    for (const entry of entries) {
      const { object, transforms } = entry, count = entry[countKey];
      if (!count) continue;
      if (cells) cells.push(entry.sphere);
      if (count * 16 === transforms.length) instanceMatrix.array.set(transforms, at * 16);
      else for (let i = 0; i < count * 16; i++) instanceMatrix.array[at * 16 + i] = transforms[i];
      if (instanceColor) {
        const colors = object.instanceColor.array;
        if (count * 3 === colors.length) instanceColor.array.set(colors, at * 3);
        else for (let i = 0; i < count * 3; i++) instanceColor.array[at * 3 + i] = colors[i];
      }
      at += count;
    }
    uploadStreamingPrefix(instanceMatrix, at);
    if (instanceColor) uploadStreamingPrefix(instanceColor, at);
  }

  cachedShadow(baking) {
    // A cache bake uses a wider frustum and runs only when invalidated.
    // Leave it the original cells; the regular color draw reuses the cache.
    for (const { object, mask } of this.cached) object.layers.mask = baking ? mask : 0;
  }

  liveShadow(drawing) {
    for (const { caster } of this.batches) if (caster) caster.visible = drawing && caster.count > 0;
  }

  end() {
    for (const lod of this.hiddenLods) lod.visible = true;
    this.hiddenLods.length = 0;
    this.cells.end();
    for (const { object, mask } of this.hidden) object.layers.mask = mask;
    this.hidden.length = 0;
    this.cached.length = 0;
    for (const { mesh, caster } of this.batches) {
      mesh.visible = false;
      if (caster) caster.visible = false;
    }
  }

  dispose() {
    this.end();
    for (const { mesh, caster, fade } of this.batches) {
      mesh.removeFromParent();
      if (fade) mesh.geometry.dispose();
      mesh.dispose();
      caster?.removeFromParent();
      caster?.dispose();
    }
    this.batches.length = 0;
    this.wholeLods.length = this.grass.length = 0;
    this.lods.clear();
    this.branches.build(this.batches, this.lods);
    this.cells.dispose();
  }
}

// Use the existing hysteresis band, so neither level draws beyond its
// previous limit. Changing coverage never reuploads the placement matrices.
function blendLevels(camera, lod, pair) {
  const near = pair[0], far = pair[1], level = lod.levels[1];
  const a = camera.matrixWorld.elements, b = lod.matrixWorld.elements;
  const x = a[12]-b[12], y = a[13]-b[13], z = a[14]-b[14], d = x*x + y*y + z*z;
  const outer = level.distance * camera.zoom, inner = outer * (1 - level.hysteresis);
  const coverage = Math.round(127 * (1 - THREE.MathUtils.smoothstep(d, inner*inner, outer*outer)));
  near.object.visible = coverage > 0;
  far.object.visible = coverage < 127;
  const q = coverage === 127 ? 0 : coverage;
  if (near.fade === q) return;
  near.fade = q;
  far.fade = -q;
  if (near.count) near.batch.fadeChanged = true;
  if (far.count) far.batch.fadeChanged = true;
}

function beyond(camera, lod, distance) {
  const a = camera.matrixWorld.elements, b = lod.matrixWorld.elements, limit = distance * camera.zoom;
  const x = a[12]-b[12], y = a[13]-b[13], z = a[14]-b[14];
  return x*x + y*y + z*z > limit*limit;
}
