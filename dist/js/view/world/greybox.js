import * as THREE from "three";
import { WorldLook } from "../../engine/core/world-look.js";
import { partitionStaticTerrain } from "../../engine/core/static-terrain.js";
import { finalizeStaticMatrices, updateStaticPlacement } from "../../engine/core/static-world.js";
import { batchStaticMeshes, pruneEmptyGroups } from "../../engine/core/static-batch.js";
import { ballisticPassThrough } from "../../engine/lib/geometry/ballistic-pass.js";
import { drawGreyboxGround, drawGreyboxWater, flatMaterial } from "./greybox-ground.js";
import { drawGreyboxLabels } from "./greybox-labels.js";
import { supportDeployableModel } from "../combat/support-deployable-models.js";
import { CALLS } from "../../content/calls.js";

const colors = {
  ground: "#bcc1c5", fineGrid: "#9ca4aa", majorGrid: "#75828c", route: "#ffed32", sitePath: "#dedbd1",
  high: "#414950", solid: "#747e86", cover: "#ef872f", fence: "#346ed5", tree: "#298257",
  building: "#a78bcc", deep: "#275998", shallow: "#5eb8df", site: "#f5ce9a", exit: "#50e38b", spawn: "#ffffff",
};

function greyboxColor(record) {
  if (record.kind === "cover") return "cover";
  if (record.kind === "tree") return "tree";
  if (ballisticPassThrough(record)) return "fence";
  if (record.doorId) return "building";
  if ((record.height ?? record.maxY - record.minY) >= 1.7 && record.occludes !== false) return "high";
  return "solid";
}

function shadeSides(geometry) {
  const { normal } = geometry.attributes, colors = new Float32Array(normal.count * 3);
  for (let i = 0; i < normal.count; i++) {
    const light = normal.getY(i) > .5 ? 1 : normal.getX(i) > .5 || normal.getZ(i) > .5 ? .78 : .64;
    colors.fill(light, i * 3, i * 3 + 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geometry;
}

function pose(mesh, r) {
  mesh.visible = !r.disabled;
  if (!mesh.visible) return;
  if (mesh.aimPivot) {
    mesh.position.set(r.x, r.minY, r.z);
    mesh.aimPivot.rotation.y = r.aimYaw;
    mesh.aimPivot.updateMatrix();
    return;
  }
  const h = r.maxY - r.minY;
  mesh.position.set(r.x, r.minY + h / 2, r.z);
  mesh.rotation.y = r.angle;
  mesh.scale.set(r.w, h, r.d);
}

function movingSolid(mesh, record) {
  // It hides when disabled and is placed again from its record: it keeps
  // its own meshes out of the fixed batches (static-batch.js).
  mesh.userData.hideable = true;
  pose(mesh, record);
  return { mesh, record, x: NaN, y: NaN, z: NaN, height: NaN, angle: NaN, yaw: NaN, lit: undefined };
}

function drawSolids(root, world) {
  const groups = new Map(), materials = new Map(), moving = [];
  const exits = new Set(world.doors.filter(door => door.spec.extract).map(door => door.record));
  const box = shadeSides(new THREE.BoxGeometry()), trunk = shadeSides(new THREE.CylinderGeometry(.5, .5, 1, 9));
  const add = (r, live) => {
    if (r.trigger || !(r.w > 0 && r.d > 0 && r.maxY > r.minY)) return;
    if (r.disabled && !live) return;
    if (r.deployLook) {
      const mesh = supportDeployableModel(r.deployLook, CALLS[r.deployCall].cover.sentry, true);
      root.add(mesh);
      moving.push(movingSolid(mesh, r));
      return;
    }
    const kind = exits.has(r) ? "exit" : greyboxColor(r);
    if (!materials.has(kind)) materials.set(kind, flatMaterial(colors[kind], { vertexColors: true,
      ...(kind === "tree" && { opacity: .78, transparent: true }) }));
    if (live) {
      const material = kind === "cover" ? materials.get(kind).clone() : materials.get(kind);
      const mesh = new THREE.Mesh(box, material);
      root.add(mesh);
      moving.push(movingSolid(mesh, r));
    } else {
      if (!groups.has(kind)) groups.set(kind, []);
      groups.get(kind).push(r);
    }
  };
  for (const r of world.records) add(r, r.kind === "cover" || Boolean(r.breakable));
  for (const r of world.dynamic) add(r, true);
  const dummy = new THREE.Object3D();
  for (const [kind, records] of groups) {
    const mesh = new THREE.InstancedMesh(kind === "tree" ? trunk : box, materials.get(kind), records.length);
    for (let i = 0; i < records.length; i++) {
      pose(dummy, records[i]);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    root.add(mesh);
  }
  if (!groups.has("tree")) trunk.dispose();
  if (!moving.length && ![...groups.keys()].some(kind => kind !== "tree")) box.dispose();
  if (!groups.has("cover")) materials.get("cover")?.dispose();
  return () => {
    for (const state of moving) {
      const { mesh, record: r } = state;
      if (r.disabled) { mesh.visible = false; continue; }
      if (!mesh.visible || state.x !== r.x || state.y !== r.minY || state.z !== r.z ||
          state.height !== r.maxY || state.angle !== r.angle || state.yaw !== r.aimYaw) {
        pose(mesh, r);
        updateStaticPlacement(mesh);
        state.x = r.x; state.y = r.minY; state.z = r.z;
        state.height = r.maxY; state.angle = r.angle; state.yaw = r.aimYaw;
      }
      if (r.kind === "cover" && state.lit !== r.lit) {
        state.lit = r.lit;
        mesh.material.color.set(r.lit ? "#fff2dc" : colors.cover);
      }
    }
  };
}

function drawFloors(root, world) {
  // Existing walk surfaces show enterable footprints and bridge decks, keeping door gaps open.
  const surfaces = world.surfaces.filter(s => s.kind === "floor" || s.kind === "bridge" || s.kind === "ramp");
  if (!surfaces.length) return;
  const deck = new THREE.BoxGeometry(), material = flatMaterial(colors.building);
  for (const s of surfaces) {
    const mesh = new THREE.Mesh(deck, material);
    mesh.position.set(s.x, world.floorHeightAt(s.x, s.z) - .04, s.z);
    mesh.scale.set(s.w, .12, s.d);
    mesh.rotation.y = s.rotation ?? s.angle ?? 0;
    root.add(mesh);
  }
}

export function mountGreybox(render, map, world) {
  render.worldLook?.dispose();
  render.worldLook = null;
  if (!(map.width > 0 && map.depth > 0 && map.height)) return;
  // Built the first time it is shown (WorldLook builder), not with the raid.
  let updateSolids = () => {}, updateLabels = () => {};
  const build = () => {
    const root = new THREE.Group();
    root.name = "World / Greybox";
    map.root.updateMatrixWorld(true);
    drawGreyboxGround(root, map, colors);
    drawGreyboxWater(root, map, colors);
    drawFloors(root, world);
    updateSolids = drawSolids(root, world);
    updateLabels = drawGreyboxLabels(root, map, world, colors);
    partitionStaticTerrain(root, new Set(), 48);
    finalizeStaticMatrices(root, new Set());
    // Drawn as the art's fixed world is (static-batch.js): one multi-draw per
    // look, its terrain cells culled as instances (nothing else reads them).
    batchStaticMeshes(root, { whole: true });
    pruneEmptyGroups(root);
    updateLabels(render.size);
    return root;
  };
  render.worldLook = new WorldLook(render.scene, map.root, build, {
    background: new THREE.Color("#56616b"),
    update() { updateSolids(); updateLabels(render.size); },
    // Built after the raid's warmup: its live batches and cells are made then.
    onBuilt: (root) => {
      render.liveInstances?.prepare([root]);
      render.spatialInstances?.cullCells(root);
      // Its programs link now (allowed), not as a late shader in the next draw.
      if (render.renderer && render.camera) {
        root.visible = true;
        try { render.renderer.compile(root, render.camera, render.scene); } finally { root.visible = false; }
      }
      render.revision = (render.revision ?? 0) + 1;
    },
  });
  render.worldLook.defaultEnabled = Boolean(map.greybox);
  render.applyWorldLook();
}
