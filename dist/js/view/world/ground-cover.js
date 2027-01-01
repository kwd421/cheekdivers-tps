import { meadowBlades } from "./meadow-blades.js";
import { SPROUT_TURN } from "./meadow-sheet.js";
import { GRASS, groundCoverPlacements } from "../../content/maps/ground-cover-rules.js";
import * as THREE from "three";
import { random } from "../../engine/lib/math/scalar.js";
import { meadowCover, meadowLight } from "./ground-paint.js";
import { CAMERA_YAW } from "../core/renderer.js";
import { registerInstanceDetail } from "../../engine/render/model-lod.js";
import { GrassBend, GRASS_BEND_PADDING } from "../../engine/render/grass-bend.js";
import { animeRealism, gouache } from "../../engine/core/scene-look.js";
import { niloToon } from "../../engine/render/actors/nilo-toon.js";
import { applyGrassInk } from "../../engine/render/grass-ink.js";

const shortGrass = new WeakMap();
export function animateGroundCover(root, raid, dt) {
  const turf = shortGrass.get(root);
  if (turf) turf.visible = animeRealism.value || gouache.value;
  const bend = GrassBend.forRoot(root);
  if (!bend?.enabled || !raid) return;
  const player = raid.player;
  bend.begin(player, player.root.position);
  raid.tyreMarks?.bendGrass(bend, player.root.position, player.vehicle);
  raid.combat?.grenades?.view?.fx?.bendGrass(bend);
  const enemies = raid.ai.enemies;
  for (let i = 0; i < enemies.length; ++i) {
    const enemy = enemies[i];
    if (enemy.alive) bend.offer(enemy, enemy.root.position);
  }
  bend.step(dt);
}

// The ground painting's tones (tile_grass.webp luminance percentiles
// 50 / 85 / 97 / 99.5) keep the base close to the soil and lighten the tip.
const ROOT = "#5e8540", LIGHT = "#678e40", TIP = "#74993e", BRIGHT = "#7ba03f";
const BLADE = { count: 16, spread: 0.42, width: [0.014, 0.024], height: [0.2, 0.46], lean: [0.03, 0.2] }; // m

// The free camera sees both sides, lit with the ground's upward normal.
// Tips and bases of the meadow in ELF 11, from the near hedge to full sun.
const SHADE = "#5eaa53", FRESH = "#70bb5b", LIME = "#8dc155", SUN = "#b9e864", SEED = "#f9fe71";
// Four little fans, each a folded blade and two short neighbours. Keep
// one complete fan per four triangles so every LOD has connected roots.
function fieldTuft(rng) {
  const positions = [], colors = [], roots = [], sprays = [], c = new THREE.Color();
  function face(root, a, b, d, color, tip) {
    positions.push(...a, ...b, ...d);
    c.set(color); colors.push(c.r, c.g, c.b, c.r, c.g, c.b);
    c.set(tip); colors.push(c.r, c.g, c.b);
    for (let i = 0; i < 3; i++) roots.push(root[0], root[2]);
  }
  for (let i = 0; i < 4; i++) {
    const a = SPROUT_TURN * i + .37 * rng(), radius = .16 + .25 * rng();
    const x = Math.cos(a) * radius, z = Math.sin(a) * radius;
    const h = .21 + rng() * .197, w = .016 + .011 * rng(), lean = h * (.31 + .34 * rng());
    const u = Math.cos(a + .57), v = Math.sin(a + .57);
    const point = (side, y, bend) => [x + u * side - v * bend, y, z + v * side + u * bend];
    const base = point(0, -.072, 0), left = point(-w, h * .39, lean * .21), right = point(w, h * .39, lean * .21);
    face(base, left, right, base, FRESH, SHADE);
    face(base, right, left, point(w, h, lean), FRESH, i === 0 ? SEED : i % 2 ? LIME : SUN);
    // Pair the same four triangles as two overlapping sprays. Each
    // corner carries its position relative to the original blade root.
    for (const side of [-1, 1]) {
      const dx = side < 0 ? u : -v, dz = side < 0 ? v : u;
      const width = .215 + 3.9 * w, height = .86 * h + (side < 0 ? .40 : .29);
      const corner = (sign, tip) => {
        const span = sign * width * (tip ? 1.12 : 1) + side * w * 1.43;
        const reach = tip ? (.59 + side * .18) * lean : 0;
        sprays.push(span * dx - reach * dz, tip ? height : -.078, span * dz + reach * dx, side < 0 ? sign : sign*2);
      };
      // Start at the two shared corners. In the solid blade these are
      // the left and right folds. On a cutout they form its diagonal.
      corner(1,0); corner(-1,1); corner(-1,0);
      corner(-1,1); corner(1,0); corner(1,1);
    }
    for (const sign of [-1, 1]) {
      const off = sign * (.038 + w);
      face(base, point(off - w, -.039, .018), point(off + w, -.039, .018),
        point(off * 2.16, (.56 + .35 * rng()) * h, lean * (rng() - .33)), SHADE, sign > 0 ? FRESH : LIME);
    }
  }
  const geo = coverGeometry(positions, colors, roots);
  geo.setAttribute("grassSpray", new THREE.Float32BufferAttribute(sprays, 4));
  reuseCorners(geo, false);
  return geo;
}

// Reuse both ends of each diagonal for the position, wind and shade.
// The two short neighbours have independent vertices in the solid style.
// On the short-grass layer only the cutouts are ever drawn.
function reuseCorners(geo, turf) {
  const indices = [];
  for (let i = 0; i < geo.attributes.position.count; i += 6) {
    if (turf || i % 12 === 0) indices.push(i, i+1, i+2, i+1, i, i+5);
    else indices.push(i, i+1, i+2, i+3, i+4, i+5);
  }
  geo.setIndex(indices);
}

// The meadow's eight sprays cover a wider patch of short turf. Keep the
// same bend, cutouts and lighting. Each spray here has its own anchor.
function turfGeometry(source) {
  const geo = source.clone(), { grassSpray, grassBladeRoot, position } = geo.attributes;
  position.array.fill(0); // No visible blades when previewing the original style.
  for (let i = 0; i < grassBladeRoot.count; i += 6) {
    const [x, z] = GRASS.turf.roots[i / 6];
    for (let j = i; j < i + 6; j++) {
      grassBladeRoot.setXY(j, x, z);
      grassSpray.setW(j, 3 * Math.sign(grassSpray.getW(j)));
    }
  }
  reuseCorners(geo, true);
  return geo;
}

function tuftGeometry(rng, allSides, field) {
  if (field && allSides) return fieldTuft(rng);
  const position = [], color = [], bladeRoots = [], c = new THREE.Color(), between = ([a, b]) => a + (b - a) * rng();
  for (let i = 0; i < BLADE.count; i++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * BLADE.spread, x = Math.cos(a) * r, z = Math.sin(a) * r,
      facing = (rng() - 0.5) * (allSides ? Math.PI : 1.6), w = between(BLADE.width) * (allSides ? 1.72 : 1), h = between(BLADE.height) * (1 - r / BLADE.spread * 0.35),
      lean = between(BLADE.lean), tilt = rng() * Math.PI * 2,
      // local +Z is turned to the camera by the instance; the blade's width runs across it
      sx = Math.cos(facing) * w, sz = -Math.sin(facing) * w, tone = rng(),
      base = c.set(ROOT).toArray(), tip = c.set(tone < 0.35 ? LIGHT : tone < 0.8 ? TIP : BRIGHT).toArray();
    const dx = Math.cos(tilt) * lean, dz = Math.sin(tilt) * lean;
    if (field) {
      // The same 16 triangles. Alternate a few taller seed heads with
      // short blades and let their bases tuck into the uneven ground.
      const tall = i % 5 === 1, width = tall ? .69 : 1.08;
      position.push(x - sx * width, -.047, z - sz * width, x + sx * width, -.047, z + sz * width,
        x + dx, h * (tall ? 1.48 : 1.07), z + dz);
      c.set(tone > .67 ? FRESH : SHADE);
      color.push(c.r, c.g, c.b, c.r, c.g, c.b);
      c.set(tall ? SEED : tone < .37 ? FRESH : tone < .72 ? LIME : SUN);
      color.push(c.r, c.g, c.b);
    } else {
      position.push(x - sx, 0, z - sz, x + sx, 0, z + sz, x + dx, h, z + dz);
      color.push(...base, ...base, ...tip);
    }
    bladeRoots.push(x, z, x, z, x, z);
  }
  return coverGeometry(position, color, bladeRoots);
}

function coverGeometry(position, color, bladeRoots) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(position.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  geo.setAttribute("grassBladeRoot", new THREE.Float32BufferAttribute(bladeRoots, 2));
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  geo.boundingBox.expandByScalar(GRASS_BEND_PADDING);
  geo.boundingSphere.radius += GRASS_BEND_PADDING;
  return geo;
}

// Broad folded leaves at the foot of a tree, and flowering herbs in
// clearings. All petals on one stem share a bend anchor and sway together.
// Big shapes come first so the second LOD can omit the smallest leaflets.
function rosette(rng, bloom) {
  const points = [], colors = [], roots = [], sprays = [], shade = new THREE.Color();
  function triangle(a, b, c, color, tip = color, anchor = [0, 0, 0], sector = -1, height, width) {
    for (const p of [a, b, c]) {
      shade.set(p === c ? tip : color);
      points.push(...p); colors.push(shade.r, shade.g, shade.b); roots.push(anchor[0], anchor[2]);
      // Four of the same 16 triangles form a crossed stem. It keeps a
      // little width all the way to the corolla, even when seen edge-on.
      if (width && sector < 3) {
        const second = (sector + 1) % 2, top = second ? p !== b : p === c;
        const side = (p === b || (second && p === c) ? 1 : -1) * (top ? .0059 : .008);
        const scale = top ? 1 / .52 : 1;
        sprays.push(anchor[0]*scale + (sector < 1 ? side : 0), top ? height : -.046,
          anchor[2]*scale + (sector < 1 ? 0 : side), -.5);
      } else if (width) {
        const t = (sector - 3 + (p === c ? 1 : 0)) * -Math.PI / 6;
        sprays.push(p === a ? 0 : Math.cos(t), p === a ? 0 : Math.sin(t), height, width);
      } else sprays.push(0,0,0,0);
    }
  }
  const polar = (a, r, h) => [Math.cos(a) * r, h, Math.sin(a) * r];
  const base = [0, -.059, 0], dark = "#456b4b";
  function leaf(i, short) {
    const first = sprays.length;
    const a = i * SPROUT_TURN, length = (.52 + .28 * rng()) * (bloom ? .58 : short ? .66 : 1);
    const h = (.34 + .27 * rng()) * (bloom ? .57 : short ? 1.12 : .71);
    const mid = polar(a, length * .6, h), end = polar(a, length, h * (.68 + rng() * .43));
    const left = polar(a - .34, length * .64, h * .74), right = polar(a + .34, length * .64, h * .78);
    const top = i % 3 === 0 ? LIME : short ? BRIGHT : LIGHT;
    triangle(base, right, mid, dark, FRESH); triangle(base, left, mid, SHADE, top);
    triangle(right, mid, end, FRESH, LIGHT); triangle(left, mid, end, top, short ? SUN : BRIGHT);
    if (!bloom) {
      // Each broad leaf can carry a rounded cluster on its four faces.
      // Keep the original positions, root and LOD for all three styles.
      const uv = [[-1,1],[1,1],[0,0],[-1,-1],[1,-1]];
      let k = first;
      for (const corner of [0,1,2, 0,3,2, 1,2,4, 3,2,4]) {
        sprays[k] = uv[corner][0]; sprays[k+1] = uv[corner][1];
        sprays[k+2] = i + 1;
        k += 4;
      }
    }
  }
  // Three arched fronds above the larger leaves. Each opposing pair of
  // leaflets meets its own part of the curved spine. The whole plant bends
  // around one point, including at the reduced detail level.
  function frond(i) {
    const a = .57 + i * SPROUT_TURN, length = .59 + rng() * .27, h = .42 + rng() * .20;
    const u = Math.cos(a), v = Math.sin(a);
    const p = (t, side, lift = 0) =>
      [u * t * length - v * side, h * t * (2.58 - 1.67 * t) + lift - .045, v * t * length + u * side];
    for (let k = 0; k < 4; k++) {
      const t = k * .21, s = t + .21, half = .02 - t * .01;
      const l = p(t, -half), r = p(t, half), left = p(s, -half + .0021), right = p(s, half - .0021);
      triangle(l, r, left, k ? LIGHT : dark, LIME); triangle(left, r, right, LIGHT, LIME);
      const width = .168 - .13 * (t - .19) ** 2 - .07 * t;
      triangle(l, left, p(s + .07, -width, -.048), k ? FRESH : dark, LIME);
      triangle(r, right, p(s + .13, width, -.026), k ? LIGHT : FRESH, k > 1 ? SUN : BRIGHT);
    }
    triangle(p(.84, -.045), p(.84, .045), p(1, 0), LIME, SUN);
  }
  for (let i = 0; i < 5; i++) leaf(i, false);
  let middle;
  if (!bloom) {
    frond(0); frond(1);
    middle = points.length / 3;
    frond(2);
  }
  if (bloom) for (let i = 0; i < 5; i++) {
    const a = i * SPROUT_TURN, radius = .11 + .25 * rng(), rise = .34 + rng() * .31;
    const [x, y, z] = polar(a, radius, rise), w = .074 + .048 * rng();
    const foot = polar(a, radius * .52, -.046), centre = [x, y, z];
    triangle(foot, [foot[0] + .015, 0, foot[2] + .008], centre, dark, LIGHT, foot, -1, y, w);
    // Tilt each bloom out of the plane. It stays legible at shoulder
    // height, including when seen across the hill instead of from above.
    const u = Math.cos(a), v = Math.sin(a);
    const point = (angle, r, h) => {
      const side = Math.cos(angle) * r * w, up = Math.sin(angle) * r * w;
      return [x - v * side - u * (.65 * up - h * w), y + .76 * up + h * w, z + u * side - v * (.65 * up - h * w)];
    };
    const petal = i === 4 ? "#ffd0d4" : "#fff6d8";
    for (let j = 0; j < 5; j++) {
      const t = j * Math.PI * .4;
      const left = point(t - .45, .83, .17), tip = point(t, 1, .19), right = point(t + .45, .83, .17);
      triangle(centre, left, right, petal, petal, foot, j*3, y, w);
      triangle(left, tip, right, petal, "#fffef7", foot, j*3+1, y, w);
      triangle(point(t - .63, .34, .10), point(t + .63, .34, .10), point(0, 0, .25), "#ffdfa0", "#fff1d6", foot, j*3+2, y, w);
    }
    if (i === 2) middle = points.length / 3;
  }
  for (let i = 0; i < (bloom ? 5 : 2); i++) leaf(i + 17, true);
  const geo = coverGeometry(points, colors, roots);
  geo.setAttribute("grassSpray", new THREE.Float32BufferAttribute(sprays, 4));
  return { geo, middle };
}

export function addGroundCover(data, riverX, { distanceDetail = false, allSides = false, moisture = null, growth = null } = {}) {
  const rng = random(growth ? data.mapDocument.terrain.seed : 8841);
  const field = { paths: data.paths, clearings: data.clearings,
    buildings: data.buildings.map(b => b.userData.bounds), height: data.height, moisture, growth,
    width: data.width, depth: data.depth, holes: data.groundCoverHoles, reserved: data.reserved };
  const items = groundCoverPlacements(field, riverX, rng);
  const mat = allSides ? new THREE.MeshToonMaterial({ vertexColors: true })
    : new THREE.MeshStandardMaterial({ color: "#ffffff", vertexColors: true, roughness: 1 });
  mat.userData.celGround = true; // nilo-toon.js: shade and take shadows as the terrain
  if (allSides) mat.userData.toonFoliage = true;
  const bend = GrassBend.forRoot(data.root) ?? new GrassBend(data.root);
  if (allSides) mat.side = THREE.DoubleSide;
  bend.apply(mat, { allSides });
  if (growth && allSides) meadowBlades(mat);
  const geometry = tuftGeometry(rng, allSides, !!growth);
  if (allSides) niloToon(mat);
  else applyGrassInk(mat, geometry);
  if (growth) {
    if (allSides) meadowCover(data.ground, items);
    const blades = [], leaves = [], blooms = [];
    for (const item of items) (item.species === "bloom" ? blooms : item.species === "leaf" ? leaves : blades).push(item);
    scatter(blades, geometry, false);
    for (const [group, bloom] of [[leaves, false], [blooms, true]]) {
      const { geo, middle } = rosette(rng, bloom);
      scatter(group, geo, middle);
    }
    if (allSides && distanceDetail && moisture) {
      const seed = random(data.mapDocument.terrain.seed ^ 0x1569);
      const turf = new THREE.Group();
      turf.visible = animeRealism.value || gouache.value;
      shortGrass.set(data.root, turf);
      data.root.add(turf);
      scatter(groundCoverPlacements({ ...field, turf: true }, riverX, seed), turfGeometry(geometry), false, turf, seed);
    }
  } else scatter(items, geometry, false);

  function scatter(items, geometry, middle, turf = null, roll = rng) {
    if (!items.length) return;
    const grass = new THREE.InstancedMesh(geometry, mat, items.length),
      o = new THREE.Object3D(), tint = new THREE.Color();
    items.forEach((p, i) => {
      o.position.set(p.x, p.y, p.z);
      const height = p.scale * (0.8 + roll() * 0.45);
      const spread = p.species ? .74 + p.variant * .5 : 1;
      o.scale.set(p.scale * spread, growth ? Math.min(p.species === "leaf" ? 1.6 : 1.19, height) : height, p.scale);
      o.rotation.y = allSides ? p.rotation : CAMERA_YAW + (roll() - .5) * .5;
      o.updateMatrix();
      if (moisture) {
        const m = o.matrix.elements;
        m[1] = m[0] * p.dx + m[2] * p.dz;
        m[9] = m[8] * p.dx + m[10] * p.dz;
      }
      grass.setMatrixAt(i, o.matrix);
      const l = 0.94 + roll() * 0.12;
      tint.setRGB(l, l, l);
      if (moisture) {
        const fresh = p.wet, dry = 1 - fresh;
        tint.r *= .76 + .56 * dry;
        tint.g *= 1 + .13 * dry;
        tint.b *= 1.06 + .52 * fresh;
        if (p.species === "bloom") {
          // The flower palette belongs to a patch, with a few neighbouring
          // plants mixed in along its boundary. Keep the leaves saturated.
          tint.set(p.variant < .35 ? "#e4b9ff" : p.variant < .57 ? "#ffd0d4" :
            p.variant < .75 ? "#fffef7" : "#ffdfa0").multiplyScalar(l);
        } else if (!p.species && growth?.surfaces.palette && allSides) {
          const sun = meadowLight(p.x, p.z);
          tint.r *= .76 + 1.94 * sun;
          tint.g *= .82 + .63 * sun;
          tint.b *= .83 + .16 * sun;
        } else if (p.species === "leaf") {
          tint.r *= .72 + .40 * p.variant;
          tint.b *= 1.52 - .63 * p.variant;
        }
      }
      grass.setColorAt(i, tint);
    });
    grass.receiveShadow = true;
    grass.castShadow = false;
    // Option "풀 밀도" thins it: placements are shuffled, so drawing the first
    // N instances thins evenly.
    grass.userData.grass = true;
    if (turf) registerInstanceDetail(grass, [null], [0, 41], 24);
    else if (distanceDetail) {
      // The last LOD costs no draw. Its nearest corner is already past the
      // shader fade even on the way back (10% hysteresis, 24 m chunks).
      const levels = (middle ? [middle] : [24, 12]).map(vertices => {
        const geometry = new THREE.BufferGeometry();
        for (const [name, attribute] of Object.entries(grass.geometry.attributes))
          geometry.setAttribute(name, attribute);
        geometry.setIndex(grass.geometry.index);
        geometry.setDrawRange(0, vertices);
        return geometry;
      });
      if (middle) registerInstanceDetail(grass, [...levels, null], [0, 32, 101], 24);
      else if (allSides) registerInstanceDetail(grass, [...levels, null], [0, 34, 53, 105], 24);
      else registerInstanceDetail(grass, levels, [0, 40, 62], 16);
    }
    (turf ?? data.root).add(grass);
  }
}
