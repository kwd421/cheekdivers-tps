import * as THREE from "three";
import { EXIT_ZONE, PROMPT_RADIUS } from "../../rules/campaign/mission-rules.js";

// The exit and objective marker shared by the raid and the editor. A radio
// pad has two ranges. Prepare both strips once and draw only the current
// one, keeping the same pulsing material for the duration of the mission.
export const EXIT_MARK = 0x96cbb0, OBJECTIVE_MARK = 0xd8b578;
export function markerRing(color, size = 0, ground = null, x = 0, z = 0, y = 0) {
  const geometry = new THREE.BufferGeometry(), vertices = [], indices = [], colors = [];
  // Local XY lies in XZ after the marker is tipped onto its back.
  const line = new THREE.Color(color), accent = new THREE.Color(0xb8d8e0);
  const point = (u, v, bright) => {
    vertices.push(u, -v, ground ? ground(x + u, z + v) - y : 0);
    const c = bright ? accent : line;
    colors.push(c.r, c.g, c.b);
  };
  const join = () => {
    const i = vertices.length / 3 - 4;
    indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
  };
  const radius = size ? PROMPT_RADIUS : EXIT_ZONE, n = size ? 96 : 40;
  for (let i = 0; i <= n; i++) {
    const a = i * Math.PI * 2 / n, cx = Math.cos(a), cz = Math.sin(a);
    const tick = size && (i + 2) % 24 <= 4, inside = radius - (tick ? .32 : size ? .147 : .09);
    point(radius * cx, radius * cz, tick);
    point(inside * cx, inside * cz, tick);
    if (i && (!size || i % 8 !== 4)) join();
  }
  const start = indices.length;
  if (size) {
    const half = size * .5, steps = Math.min(512, Math.max(8, Math.ceil(size / .45)));
    for (let side = 0; side < 4; side++) {
      const a = side * Math.PI / 2, nx = Math.cos(a), nz = Math.sin(a);
      for (let j = 0; j <= steps; j++) {
        const t = j * 2 / steps - 1, px = nx - t * nz, pz = nz + t * nx;
        const tick = Math.abs(t) > .85 || Math.abs(t) < .054, inner = half * (1 - (tick ? .042 : .02));
        point(half * px, half * pz, tick);
        point(inner * px, inner * pz, tick);
        if (j) join();
      }
    }
  }
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, opacity: .55, depthWrite: false, side: THREE.DoubleSide,
  }));
  mesh.rotation.x = -Math.PI / 2;
  if (size) {
    mesh.userData.boarding = called => geometry.setDrawRange(called ? start : 0, called ? indices.length - start : start);
    mesh.userData.boarding(true);
  }
  return mesh;
}
