import * as THREE from "three";
import { wallKit, wallRuns, wallStretch } from "../../rules/world/wall-runs.js";
import { modelProp, modelPropInstances } from "./model-props.js";

export function modelRows(root, rows, height, own) {
  for (const { model, points: [a, b], step, id } of rows) {
    if (wallKit(model)) continue;
    own(id, () => {
      const dx = b.x - a.x, dz = b.z - a.z;
      const count = Math.max(1, Math.round(Math.hypot(dx, dz) / step)), angle = -Math.atan2(dz, dx);
      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count, x = a.x + dx * t, z = a.z + dz * t;
        modelProp(root, model, x, height(x, z), z, angle);
      }
    });
  }
  for (const run of wallRuns(rows)) {
    const group = buildWallRun(root, run, height);
    if (run.ids.size === 1) group.userData.entity = run.ids.values().next().value;
  }
}

function buildWallRun(root, run, height) {
  const kit = wallKit(run.model);
  const x = run.joints.reduce((sum, point) => sum + point.x, 0) / run.joints.length;
  const z = run.joints.reduce((sum, point) => sum + point.z, 0) / run.joints.length;
  const y = height(x, z), parts = { Panel: [], Post: [] }, boxes = [], posted = new Set();
  const ground = ({ x, z }) => height(x, z) - y;
  const pose = (p, base, angle, scale = 1, rise = 0) => {
    const c = Math.cos(angle), s = Math.sin(angle);
    return new THREE.Matrix4().set(
      c * scale, 0, s, p.x - x,
      rise, 1, 0, base,
      -s * scale, 0, c, p.z - z,
      0, 0, 0, 1,
    );
  };
  for (const stretch of run.stretches) {
    const { at, angle, box, from, to, step, inset } = wallStretch(stretch, kit);
    const width = to - from, count = Math.max(1, Math.round(width / step)), pitch = width / count;
    // Adjacent panels share a ground sample at their edge. Shear the panel
    // along the grade so the concrete faces stay joined on uneven ground.
    const levels = Array.from({ length: count + 1 }, (_, i) => ground(at(from + pitch * i)));
    let bottom = Math.min(...levels), top = Math.max(...levels);
    for (let i = 0; i < count; i++) {
      const p = at(from + pitch * (i + 0.5)), base = (levels[i] + levels[i + 1]) / 2;
      // Keep the continuous box anchored across terrain fluctuations.
      const bed = ground(p);
      bottom = Math.min(bottom, bed);
      top = Math.max(top, bed);
      parts.Panel.push(pose(p, base, angle, pitch / kit.panelWidth, (levels[i + 1] - levels[i]) / kit.panelWidth));
    }
    for (const [joint, d, yaw] of [[stretch.a, from, angle], [stretch.b, to, angle + Math.PI]]) {
      if (posted.has(joint)) continue;
      posted.add(joint);
      const p = at(d), base = ground(p);
      const scale = joint.edges.length === 1 ? 2 * inset / kit.postWidth : 1;
      parts.Post.push(pose(p, base, yaw, scale));
    }
    // A post interval is independent of the collider and is measured in
    // panels so each intermediate post lands on a panel joint.
    const intervals = kit.postEvery ? Math.min(count, Math.round(width / kit.postEvery)) : 0;
    for (let i = 1; i < intervals; i++) {
      const panel = Math.round(count * i / intervals);
      parts.Post.push(pose(at(from + pitch * panel), levels[panel], angle));
    }
    boxes.push({ ...box, x: box.x - x, z: box.z - z, minY: bottom, height: top - bottom + kit.height,
      kind: "wall", sightBox: true });
  }
  const group = modelPropInstances(root, run.model, x, y, z, parts);
  group.name = `${run.model} / Wall run`;
  group.userData.colliders = boxes;
  return group;
}
