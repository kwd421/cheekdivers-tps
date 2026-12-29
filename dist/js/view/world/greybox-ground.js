import * as THREE from "three";
import { ribbon } from "./geometry/landscape.js";

export function flatMaterial(color, options) {
  // In the scene's fog: a level camera's far ground fades into its sky (render/horizon-sky.js).
  return new THREE.MeshBasicMaterial({ color, toneMapped: false, ...options });
}

// The grid is the ground's own picture, so its lines lie on every slope: a
// tile of GRID_TILE m with a thin line every 5 m and a wide one at its edges.
const GRID_TILE = 40, GRID_PIXELS = 1024, GRID_STEP = 5, MAJOR_WIDTH = .23; // m, px, m, m
function gridTexture(palette) {
  const data = new Uint8Array(GRID_PIXELS * GRID_PIXELS * 4), px = GRID_PIXELS / GRID_TILE;
  const bytes = colour => { const hex = new THREE.Color(colour).getHex(); return [hex >> 16, hex >> 8 & 255, hex & 255, 255]; };
  const ground = bytes(palette.ground), fine = bytes(palette.fineGrid), major = bytes(palette.majorGrid);
  const half = Math.round(MAJOR_WIDTH * px / 2), every = GRID_STEP * px;
  const line = i => i < half || i >= GRID_PIXELS - half ? 2 : i % every === 0 ? 1 : 0;
  for (let y = 0; y < GRID_PIXELS; y++) for (let x = 0; x < GRID_PIXELS; x++)
    data.set([ground, fine, major][Math.max(line(x), line(y))], (y * GRID_PIXELS + x) * 4);
  const texture = new THREE.DataTexture(data, GRID_PIXELS, GRID_PIXELS);
  Object.assign(texture, { colorSpace: THREE.SRGBColorSpace, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
    magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 8, needsUpdate: true });
  return texture;
}

const GROUND_ORDER = -2, BAND_ORDER = -1;
export function drawGreyboxGround(root, map, palette) {
  const { width: w, depth: d, height } = map;
  // A quad every 2 m, or as fine as the map's own height grid: coarser, it covers the feet standing on it.
  const step = Math.min(2, map.mapDocument?.terrain?.heights?.step ?? 2);
  const geometry = new THREE.PlaneGeometry(w, d, Math.ceil(w / step), Math.ceil(d / step)).rotateX(-Math.PI / 2);
  const { position: p, uv } = geometry.attributes;
  for (let i = 0; i < p.count; i++) {
    p.setY(i, height(p.getX(i), p.getZ(i)));
    uv.setXY(i, p.getX(i) / GRID_TILE, p.getZ(i) / GRID_TILE);
  }
  const ground = new THREE.Mesh(geometry, flatMaterial("#ffffff", { map: gridTexture(palette) }));
  ground.name = "Greybox ground";
  ground.userData.visionTerrain = true;
  // The ground first, then the bands lying on it, then all that stands
  // (render order 0). A band does not write depth (landscape.js ribbon) and
  // floats a little over the ground: drawn with the rest, the ground painted
  // over it wherever nothing stood (the band showed only on a foot standing
  // on it), and writing depth it would hide the foot's sole instead.
  ground.renderOrder = GROUND_ORDER;
  root.add(ground);
  if (map.sitePaths?.length) {
    const trail = flatMaterial(palette.sitePath);
    for (const path of map.sitePaths) ribbon(root, path, 2.6, trail, (x, z) => height(x, z) + .07).renderOrder = BAND_ORDER;
  }
  const route = flatMaterial(palette.route);
  for (const path of map.requiredRoutes ?? []) if (path.length > 1)
    ribbon(root, path, .9, route, (x, z) => height(x, z) + .10).renderOrder = BAND_ORDER;
  if (!map.requiredRoutes?.some(path => path.length > 1)) route.dispose();
}

export function drawGreyboxWater(root, map, palette) {
  const materials = new Map();
  map.root.traverse(object => {
    if (!object.isMesh || !object.userData.water) return;
    const color = object.userData.shallowWater ? palette.shallow : palette.deep;
    if (!materials.has(color)) materials.set(color, flatMaterial(color, { side: THREE.DoubleSide }));
    // A cell of a cut sheet shares the whole sheet's vertices: take its own triangles only.
    const geometry = (object.geometry.index ? object.geometry.toNonIndexed() : object.geometry.clone()).applyMatrix4(object.matrixWorld);
    root.add(new THREE.Mesh(geometry, materials.get(color)));
  });
}
