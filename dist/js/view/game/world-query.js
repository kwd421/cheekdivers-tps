import { updateStaticPlacement } from "../../engine/core/static-world.js";
import { refreshWorld } from "../../engine/core/scene-matrices.js";
import { WorldQuery as QueryRules } from "../../rules/game/world-query.js";
import * as THREE from "three";
import { vehicleRecord, vehicleCollider } from "../../rules/game/vehicle-drive.js";
import { vehicleDisplayPose } from "../../rules/game/vehicle-body.js";
import { stowVehicle } from "../../rules/combat/support-cover.js";
import { roofData } from "./roof-data.js";
import { reserveSupportCover } from "../../rules/combat/support-cover.js";
export { localPoint, contains } from "../../engine/lib/geometry/rotated-rect.js";

export class WorldQuery extends QueryRules {
  constructor(map) {
    super({ get width() { return map.width; }, get depth() { return map.depth; }, interiors: map.interiors, surfaces: map.surfaces,
      height: (x, z) => map.height(x, z),
      groundSurfaceHeight: map.root?.userData?.groundSurfaceHeight,
      waterAt: (x, z) => map.waterAt?.(x, z),
      walkable: (x, z) => map.walkable?.(x, z),
      roofs: roofData(map.buildings).concat(map.decks ?? []) });
    this.map = map;
    this.roomData = (map.buildings || []).filter(b => b.userData.bounds).map(b => {
      b.updateWorldMatrix(true, false);
      const d = b.userData, bounds = d.bounds;
      return { inverse: b.matrixWorld.clone().invert().toArray(), floor: d.floorOffset ?? .24,
        rooms: d.visibilityRooms || [{ id: "main", x0: -bounds.w/2, z0: -bounds.d/2, x1: bounds.w/2, z1: bounds.d/2 }] };
    });
    this.doorViews = new Map();
    this.vehicles = [];
    this.vehicleViews = new Map();
    this.registerMapTags(map);
    map.root.updateWorldMatrix(true, true);
    for (const r of map.colliders || []) this.addCollider(r);
    for (const b of map.buildings || []) {
      const bounds = b.userData.bounds;
      if (!bounds) continue;
      const areas = this.floorAreas(b, bounds);
      for (const a of areas) {
        const p = b.localToWorld(new THREE.Vector3(a.x, a.y, a.z));
        this.surfaces.push({
          x: p.x,
          z: p.z,
          w: a.w,
          d: a.d,
          y: p.y,
          rotation: b.rotation.y,
          kind: "floor",
        });
      }
      const registered = new Set();
      if (b.userData.doorSpec && b.userData.door) {
        this.registerDoor(b, b.userData.doorSpec);
        registered.add(b.userData.door);
      }
      for (const { object, spec } of b.userData.doors || []) {
        if (!object || !spec || registered.has(object)) continue;
        this.registerDoor(b, spec, object);
        registered.add(object);
      }
    }
    map.root.traverse((o) => {
      if (o.userData.collisionInstances) {
        // Placements are in the mesh's own space (a wood's group sits at its block): to the world's.
        const at = new THREE.Vector3();
        o.updateWorldMatrix(true, false);
        this.addCollisionInstances(o.userData.collisionInstances.map((p) => {
          at.set(p.x, p.y || 0, p.z).applyMatrix4(o.matrixWorld);
          return { ...p, x: at.x, y: p.y === undefined ? undefined : at.y, z: at.z };
        }));
      }
      for (const c of [
        ...(o.userData.colliders || []),
        ...(o.userData.collider ? [o.userData.collider] : []),
      ]) {
        const p = o.localToWorld(new THREE.Vector3(c.x || 0, 0, c.z || 0)),
          scale = o.getWorldScale(new THREE.Vector3());
        this.addCollider({
          ...c,
          x: p.x,
          z: p.z,
          w: c.w * scale.x,
          d: c.d * scale.z,
          minY: p.y + (c.minY || 0) * scale.y,
          height: c.height * scale.y,
          angle:
            Math.atan2(o.matrixWorld.elements[8], o.matrixWorld.elements[0]) +
            (c.angle || 0),
          kind: c.kind || "furniture",
        });
      }
      if (o.userData.vehicle) {
        const p = o.getWorldPosition(new THREE.Vector3()), v = vehicleRecord(o.userData.vehicle, p.x, p.y, p.z, Math.atan2(o.matrixWorld.elements[8], o.matrixWorld.elements[0]));
        v.collider = vehicleCollider(v);
        // Held for a call that brings it (rules/combat/support-cover.js): stowed till then.
        if (o.userData.deployCall) stowVehicle(v, o.userData.deployCall);
        const rest = o.userData.rig?.legs.restSeat;
        // Bake the static model scale once; runtime vehicle motion is x/y/z/yaw.
        if (rest) {
          const scale = o.getWorldScale(new THREE.Vector3());
          v.restSeat = [rest[0] * scale.x, rest[1] * scale.y, rest[2] * scale.z];
        }
        o.userData.vehicleState = v; // the rig draws its wheels, lamps and doors from it
        this.dynamic.push(v.collider);
        this.vehicles.push(v);
        this.vehicleViews.set(v, o);
      }
      if (o.userData.walkSurface) {
        const c = o.userData.walkSurface,
          p = o.localToWorld(new THREE.Vector3(0, c.y, 0));
        this.surfaces.push({
          ...c,
          x: p.x,
          z: p.z,
          y: p.y,
          rotation: o.rotation.y,
        });
      }
    });
    reserveSupportCover(map, this);
    let slot = 0;
    for (const r of this.dynamic) if (r.deployCall) r.object = map.supportCoverModels?.[slot++];
    this.indexSurfaces();
  }
  // Moves a vehicle's model to its record (its parent is the map root).
  poseVehicle(v) {
    if (!v.displayPose) this.poseVehicleView(v, v);
    super.poseVehicle(v);
  }
  // Main-thread counterpart of WorkerViewState's post-step sample.
  displayVehicles() {
    for (const v of this.vehicles) {
      const pose = vehicleDisplayPose(v);
      if (pose === v && !v.displayPose) continue;
      v.displayPose = pose === v ? null : pose;
      this.poseVehicleView(v, pose);
    }
  }
  // A guest renders buffered motion, but its movement checks always use the
  // latest authoritative collider (poseVehicle above).
  poseVehicleView(record, v) {
    const o = this.vehicleViews.get(record);
    o.position.set(v.x, v.y, v.z);
    o.parent.worldToLocal(o.position);
    // Yaw on the map, then its tilt on the ground (a wheeled body in physics: rules/game/vehicle-drive.js).
    o.rotation.set(v.pitch || 0, v.yaw - Math.atan2(o.parent.matrixWorld.elements[8], o.parent.matrixWorld.elements[0]), v.roll || 0, "YXZ");
    // Vehicles are live branches (world/static-world.js). Updating them as
    // frozen scenery invalidated every ground receiver tree every frame
    // that a scorch, blast glow or warning was visible at the wheel.
    // A preloaded car can have a manually composed local matrix.
    if (!o.matrixAutoUpdate) o.updateMatrix();
    refreshWorld(o, false, true);
  }
  registerDoor(building, spec, object = building.userData.door) {
    const home = (object.userData.doorHome ||= {
      position: object.position.toArray(),
      rotation: object.rotation.y,
    });
    const wasOpen = Boolean(object.userData.doorOpen);
    // Keep the authored doorway reachable after a leaf swings or slides away.
    // Use its closed transform and spec center, not a hinge's object origin.
    const entryMatrix = new THREE.Matrix4().compose(
      new THREE.Vector3(...home.position),
      new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), home.rotation),
      object.scale,
    ).premultiply(object.parent.matrixWorld);
    const entryCenter = new THREE.Vector3(...(spec.center || [0, spec.h / 2, 0]))
      .applyMatrix4(entryMatrix);
    const door = this.registerDoorState(spec, wasOpen, {
      x: entryCenter.x, z: entryCenter.z,
      minY: entryCenter.y - spec.h / 2, maxY: entryCenter.y + spec.h / 2,
      angle: Math.atan2(entryMatrix.elements[8], entryMatrix.elements[0]) + (spec.angle || 0),
    }, building.name);
    door.placement = { position: [...home.position], rotation: home.rotation,
      scale: object.scale.toArray(), parent: object.parent.matrixWorld.toArray() };
    this.doorViews.set(door, { building, object, closed: new THREE.Vector3(...home.position),
      closedRotation: home.rotation });
    this.updateDoor(door, 0);
    return door;
  }
  updateDoor(door, dt) {
    const before = door.appliedProgress;
    super.updateDoor(door, dt);
    if (door.appliedProgress !== before) this.poseLeaf(door, door.progress, door.swing ?? 1);
  }
  // A leaf at open share t, swinging one way (1) or the other (-1).
  poseLeaf(door, t, swing) {
    const spec = door.spec, view = this.doorViews.get(door);
    if (spec.motion === "slide") {
      view.object.position.copy(view.closed);
      view.object.position.x += t * (spec.w + 0.3);
    } else if (spec.motion === "hinge-z") {
      view.object.rotation.y = view.closedRotation - swing * t * Math.PI * 0.5;
    } else {
      const a = swing * t * Math.PI * 0.5;
      view.object.rotation.y = view.closedRotation + a;
      view.object.position.copy(view.closed);
      view.object.position.x += -spec.w / 2 + (Math.cos(a) * spec.w) / 2;
      view.object.position.z -= (Math.sin(a) * spec.w) / 2;
    }
    updateStaticPlacement(view.object);

  }
  pushSwing(door, from) {
    return super.pushSwing(door, from);
  }
  interactDoor(door, actor = "player", from = null) {
    return super.interactDoor(door, actor, from, (d, p) => this.pushSwing(d, p),
      open => { this.doorViews.get(door).object.userData.doorOpen = open; });
  }
}
