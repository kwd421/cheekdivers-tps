import { paintCanopy } from "./canopy-paint.js";
import { facets } from "../../../engine/world/geometry/primitives.js";
import { random } from "../../../engine/lib/math/scalar.js";
import * as THREE from "three";
import { TREE_MODELS } from "../../../content/world/tree-models.js";
import { leafCardGeometry, leafCards, leafClumpTexture } from "../../../engine/render/leaf-cards.js";
import { niloToon } from "../../../engine/render/actors/nilo-toon.js";
import { animeRealism, gouache } from "../../../engine/core/scene-look.js";
import { allowInstanceShader } from "../../../engine/render/instance-shader.js";
import { placedAs } from "../../../engine/render/placed-vertices.js";
import { ramp } from "../../actors/sd-toon.js";

const decode = (text, Type) => {
  const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  return new Type(bytes.buffer, 0, bytes.byteLength / Type.BYTES_PER_ELEMENT);
};
// The field's crowns, built once for the same instanced near meshes and
// the same distant atlas. Every twig in a stand shares one of three meshes.
// Geometry is in metres above the trunk foot. Colours are albedo multipliers.
const polar = (a, r, h) => [Math.cos(a) * r, h, Math.sin(a) * r];
const TAU = 2 * Math.PI;

// The near cedar and its distant atlas share the same needle cutouts.
function canopy() {
  const solid = facets(), uv = [], normals = [], tint = new THREE.Color();
  function spray(root, tip, a, half, twist, light) {
    const x = Math.cos(a), z = Math.sin(a), bend = Math.cos(twist);
    const dx = -z * bend * half, dy = Math.sin(twist) * Math.min(half, Math.max(0, Math.min(root[1], tip[1]) - 2.82)), dz = x * bend * half;
    const corner = (p, k) => [p[0] + dx * k, p[1] + dy * k, p[2] + dz * k];
    const l = corner(root, -.86), r = corner(root, .86), t = corner(tip, 1), u = corner(tip, -1);
    tint.setRGB(light * (1.08 + light * .25), light * 1.16, light);
    solid.face(l, r, u, tint);
    solid.face(r, t, u, tint);
    uv.push(.055, .025, .945, .025, .055, .975, .945, .025, .945, .975, .055, .975);
    // Shade the foliage like its surrounding crown instead of darkening
    // every other card. Hold the same normal along the quad's diagonal.
    const normal = new THREE.Vector3(x, .66 + .48 * bend, z).normalize();
    normals.push(normal);
  }
  function finish() {
    const g = solid.finish(), attr = g.attributes.normal;
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    normals.forEach((n, i) => {
      for (let j = 0; j < 6; j++) attr.setXYZ(6 * i + j, n.x, n.y, n.z);
    });
    return g;
  }
  return { spray, finish };
}

// Local variation within a stand, independent of the map generator and
// shared by the near branches and their far views.
export function canopyTint(out, { x, z }, pine) {
  const warm = Math.sin(.52 * x + .15 * z) * .57 + Math.cos(z * 1.232 - x * .9) * .43;
  return pine ? out.setRGB(1.35 + warm * .54, 1.13 + .19 * warm, .91 - .13 * warm)
    : out.setRGB(1 + warm * .22, 1.01 + warm * .097, 1.02 - .18 * warm);
}

// A longer, lower limb on one side, its shorter neighbour reaching up.
// Work in metres from the foot so the wood and the sprays meet at the forks.
const GROWTH = `uniform bool animeRealism; uniform bool gouache;
vec3 treeGrowth(vec3 p, vec2 form) {
  vec2 reach = vec2(form.x * form.x - form.y * form.y, 2. * form.x * form.y);
  float tip = max(0., p.y - 5.66);
  float fork = smoothstep(1.47, 3.82, p.y) * (1. - .8 * smoothstep(2.8, 10., dot(p.xz,p.xz) + tip * tip));
  float side = clamp(dot(p.xz, reach), -1.46, 1.46);
  p.xz += fork * (.36 * reach + p.xz * (.12 * form.y + .15 * side));
  p.y += fork * (.31 * form.x - .33 * side);
  return p;
}
`;
const trunks = new WeakMap();
export function shapeTrunk(mesh, middle) {
  const fill = mesh.material;
  if (!trunks.has(fill)) {
    const placed = { key: "trunk-" + middle.toFixed(3), uniforms: { animeRealism, gouache }, pars: GROWTH + `
    void stand() {}
    vec3 turned(vec3 n) { return n; }
    vec3 placed(vec3 p, vec3 n) {
      #ifdef USE_INSTANCING
      if (animeRealism || gouache) {
        vec2 form = normalize(instanceMatrix[0].xz);
        p.y += ${middle.toFixed(3)};
        float root = 1. - smoothstep(.33, 1.47, p.y);
        float ridge = root * dot(p.xz, form);
        p.xz *= 1. + .44 * ridge + (.09 * root + .14 * form.y) * (1. - smoothstep(1.,2.1,p.y));
        p.y = p.y < 0. ? min(p.y, -.05 - .62 * length(p.xz)) : p.y * (1. + .83 * ridge);
        p = treeGrowth(p, form);
        p.y -= ${middle.toFixed(3)};
      }
      #endif
      return p;
    }` };
    mesh.userData.placed = placed;
    const depth = new THREE.MeshDepthMaterial();
    depth.userData.shared = true;
    for (const mat of [fill, depth]) allowInstanceShader(placedAs(mat, mesh));
    trunks.set(fill, { placed, depth });
  }
  const { placed, depth } = trunks.get(fill);
  mesh.userData.placed = placed;
  mesh.customDepthMaterial = depth;
}

// Share the opening, lean and 2.82 m clearance at both LODs and in shadow.
function shapeCrown(material, kind, far = false) {
  const oak = kind === "oak", sprays = oak && !far;
  const prior = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    prior.call(material, shader, renderer);
    Object.assign(shader.uniforms, { animeRealism, gouache });
    const varying = "varying vec2 vCrown;\n";
    const forks = sprays ? "attribute vec4 crownFork;\n" : "";
    shader.vertexShader = forks + varying + GROWTH + shader.vertexShader.replace("#include <project_vertex>", `
      vCrown = vec2(0.);
      #ifdef USE_INSTANCING
      if (animeRealism || gouache) {
        // The planted rotation survives cell rebasing and atlas swaps.
        vec2 form = normalize(instanceMatrix[0].xz);
        ${sprays ? `
        vec3 corner = transformed - position;
        vec3 bud = treeGrowth(crownFork.xyz, form);
        float lobe = sin(dot(crownFork.xz, vec2(.94,1.37) + form) + crownFork.y * .64);
        float outer = smoothstep(3.91,5.81,crownFork.y);
        transformed = bud + (position - crownFork.xyz) * ((gouache ? .81 : 1.) - .14 * outer);
        transformed.xz += crownFork.xz * (.13 + .14 * lobe) * outer;
        transformed.y += .39 * lobe * outer;` : "transformed = mix(transformed, treeGrowth(transformed, form), .35);"}
        ${!oak && !far ? "transformed.xz *= 1. - .205 * smoothstep(6.25,12.8,dot(transformed.xz,transformed.xz));" : ""}
        float rise = max(0., transformed.y - 4.55);
        // Lean with the planting. Swapping the axes pushes every tip towards world +Z.
        transformed.xz *= mix(vec2(1.), vec2(1.02,.99) + .085 * form, smoothstep(3.3,5.4,transformed.y));
        transformed.xz += .045 * rise * form;
        transformed.y -= rise * (.09 - .065 * form.x);
        ${sprays ? "transformed += corner * (.95 - .035 * outer + .09 * lobe);" : ""}
        float tip = saturate((transformed.y - 3.14) * .217);
        ${far ? "tip = mix(tip, .82, vCardTop.z);" : ""}
        vCrown = vec2(tip, form.x - .44 * form.y);
        ${far ? `// Move the silhouette ahead of the trunk, just as the front sprays are.
        transformed += cross(cardRight(),cardUp()) * .83;` : ""}
        ${sprays ? `
        // Let a pinned spray overlap the wood in both the eye and sun views.
        if (crownFork.w > 0.) transformed = bud + corner * crownFork.w + .28 * cross(cardRight(), cardUp());` : ""}
        transformed.y = max(transformed.y, 2.82);
      }
      #endif
      #include <project_vertex>`);
    if (material.isMeshToonMaterial) shader.fragmentShader = varying + shader.fragmentShader.replace("#include <color_fragment>", `
      #include <color_fragment>
      if (animeRealism) {
        float leaf = smoothstep(${oak ? ".022,.78" : ".015,.63"}, diffuseColor.g);
        float exposed = saturate(.65 * vCrown.x + .087 * vCrown.y + .49 * leaf);
        vec3 foliage = mix(vec3(.017,.084,.061), vec3(.114,.292,.076), exposed);
        ${oak ? `
        // Pale sunlit tips, cooler interior, and a few honey-coloured
        // crowns. The planting orientation is shared by near and far LODs.
        float warm = smoothstep(.935,1.091,vCrown.y);
        foliage = mix(foliage,vec3(.08,.179,.126), .48 * smoothstep(.13,.82,-vCrown.y));
        foliage += vec3(.221,.171,.026) * smoothstep(.63,1.,exposed);
        foliage = mix(foliage, mix(vec3(.10,.077,.039),vec3(.72,.39,.056),exposed*exposed), warm);`
          : `foliage = foliage * vec3(.93,.91,1.11) + vec3(.019,.067,.018);`}
        diffuseColor.rgb = foliage * (.56 + .78 * leaf);
      }`);
    paintCanopy(shader, oak, far, material.isMeshDepthMaterial);
  };
  material.customProgramCacheKey = () => key + "-crown" + (material.isMeshToonMaterial ? "-" + kind : "");
  allowInstanceShader(material);
}

const crowns = new Map();
export function crownMaterial(kind, color) {
  const key = kind + ":" + (color?.isColor ? color.getHexString() : color);
  if (!crowns.has(key)) {
    const map = globalThis.document ? leafClumpTexture(kind) : null;
    const m = niloToon(new THREE.MeshToonMaterial({ color, map, vertexColors: true, gradientMap: ramp, userData: { toonFoliage: true },
      side: THREE.DoubleSide, shadowSide: THREE.DoubleSide, alphaTest: .41 }));
    const depth = new THREE.MeshDepthMaterial({ map, alphaTest: m.alphaTest });
    if (kind === "oak") {
      leafCards(m);
      leafCards(depth);
    }
    shapeCrown(m, kind);
    shapeCrown(depth, kind);
    m.userData.shared = depth.userData.shared = true;
    crowns.set(key, { fill: m, depth });
  }
  return crowns.get(key);
}

// Drooping fans grow in irregular whorls around a slightly leaning axis.
// The shorter new shoots turn up into the light at the very top.
function cedar(rng, variant) {
  const { spray, finish } = canopy(), rings = [6, 8, 7][variant];
  const wide = [1.19, .81, 1.01][variant], rise = [.75, .91, .83][variant];
  for (let j = 0; j < rings; j++) {
    const t = j / (rings - 1), r = (2.48 - 1.87 * t) * wide * (.91 + rng() * .19);
    const count = 10 - Math.floor(5 * t), y = [4.18, 4.84, 4.52][variant] + j * rise, phase = rng() * TAU;
    const x = (variant - .88) * .76 * t * t, z = .32 * Math.sin(t * 4);
    const pt = (a, d, h) => [x + Math.cos(a) * d, y + h, z + Math.sin(a) * d];
    const base = pt(0, 0, -.43);
    // Reuse each pair of solid wedge triangles for one short hanging
    // shoot between boughs. Keep the outer branches' random stream intact.
    const fork = a => pt(a, r * (.56 + rng() * .19), -.81 - rng() * .26 + t * .36);
    const first = fork(phase);
    for (let k = 0; k < count; k++) {
      const a = phase + TAU * (k + .5) / count, gap = a + Math.PI / count;
      const inner = k === count - 1 ? first : fork(gap);
      const length = r * (.84 + rng() * .32), bough = pt(a, length * .33, .39);
      const light = .76 + .64 * t + rng() * .26;
      spray(base, inner, gap, r * .12 + .045, .5 * Math.sin(gap * 3), light * .64);
      for (let b = -1; b <= 1; b++) {
        const angle = a + b * (.19 + rng() * .16);
        const tip = pt(angle, length * (b ? .92 : 1.13), -.76 - rng() * .54 + t * .51);
        spray(bough, tip, angle, length * .3 + .18, b * .89 + (rng() - .5) * .47, light * (b ? .84 : 1.13));
      }
    }
    if (j === rings - 1) for (let k = 0; k < 4; k++) {
      const a = k * 1.54;
      spray(pt(0, 0, -.43 - rise), pt(a, .17, 1.34 + rng() * .41), a, .47, .17, 1.49);
    }
  }
  return finish();
}

// Share the two branch tips with the leaf layout, even on a narrow oak.
function bough(k, middle) {
  const a = k * 2.4, span = [1.63, 1.36, 1.48, 1.29][k];
  const y = 2.26 + .31 * k - middle, rise = 4.96 + .18 * k - middle - y;
  const at = (angle, r, h) => polar(angle, span * r, y + rise * h);
  return { root: [-.045, y, .08], elbow: at(a + .18, .42, .32), wrist: at(a - .09, .83, .61),
    end: at(a, 1, 1.04), twig: at(a + .58, .74, .8 + .038 * (k % 3)) };
}

// Anchor sprays in three dimensions around the four forks below, with
// higher, shorter limbs towards the leader. Only the leaf faces turn. The
// normals run around each bough and the whole crown for a continuous shade.
function oak(rng, variant) {
  const sprays = [], forks = [], width = [1, 1.18, .93][variant], height = [.96, .79, 1.14][variant];
  function branch(x, y, z, r, count, tucked = false) {
    const phase = rng() * TAU;
    for (let k = 0; k < count; k++) {
      const a = k * 2.4 + phase, h = 2 * (k + .5) / count - 1;
      const reach = r * Math.sqrt(1 - h * h) * (tucked ? .57 : 1) * (.55 + .48 * rng());
      const u = Math.cos(a) * reach, v = Math.sin(a) * reach;
      const centre = [x + u, y + r * (h * .65 + .12 * rng()), z + v];
      const t = Math.max(0, Math.min(1, (centre[1] - 3.75) / (height * 4.6)));
      const size = Math.min((centre[1] - 2.82) / Math.SQRT2, r * ((tucked ? .58 : .37) + .26 * rng()));
      const normal = new THREE.Vector3(.46 * x + u, .13 + h * .62 + t, .46 * z + v).normalize();
      const light = (.78 + .38 * rng()) * (1 + .16 * h);
      const color = new THREE.Color().setRGB(.21 + 1.52 * t, .54 + 1.05 * t, 1.05 + .18 * t).multiplyScalar(light);
      sprays.push({ centre, normal, size, color, turn: rng() * TAU, tile: Math.floor(rng() * 4) });
      // One spray from each upper limb wraps the exposed end of the leader.
      if (count > 5 && k === 2) {
        const angle = Math.atan2(centre[2], centre[0]);
        const cap = [.17 + .32 * Math.cos(angle), 5.11 + .43 * Math.sin(3 * angle), .21 + .32 * Math.sin(angle), 1.19];
        for (let j = 0; j < 4; j++) forks.push(...cap);
        continue;
      }
      // One spray sits right on the joint. Its neighbours fan out from
      // there, still leaving the full standing clearance under the card.
      const keep = count > 5 || k === 2 ? 0 : .65, cy = y + (centre[1] - y) * keep;
      const reachScale = count > 5 ? 0 : Math.min(1.22, (cy - 2.82) / (size * Math.SQRT2));
      for (let j = 0; j < 4; j++) forks.push(x + u * keep, cy, z + v * keep, reachScale);
    }
  }
  for (let j = 0; j < 12; j++) {
    const t = j / 11, a = j * 2.4 + (rng() - .5) * .34;
    const span = (1.9 - 1.58 * t * t) * width + (rng() - .5) * .47;
    const [x, , z] = polar(a, span, 0);
    branch(x, 4.6 + (.52 * rng() + t * 2.78) * height, z, 1.06 + rng() * .45, 15);
  }
  // Lower sprays break up the underside where each smaller fork enters
  // the crown. They also shade the trunk when the player looks straight up.
  for (let k = 0; k < 4; k++) {
    const { end, twig, wrist } = bough(k, 0);
    branch(...end, .92, 5);
    branch(...twig, .72 + .17 * rng(), 5, true);
    branch(wrist[0] * 1.09, wrist[1] + .33, wrist[2] * 1.09, .61, 3, true);
  }
  // An upward view sees the wood in front of the upper leaves. Pull a few
  // smaller shoots back along the fork rather than thickening the whole tree.
  for (let k = 0; k < 4; k++) {
    const { elbow, wrist, end, twig } = bough(k, 0);
    for (const [base, tip] of [[elbow, twig], [wrist, end]]) {
      const [x, y, z] = tip.map((v, i) => v * .81 + base[i] * .19);
      branch(x, y - .08, z, .52 + .15 * rng(), 4, true);
    }
  }
  const geometry = leafCardGeometry({ sprays, tiles: 2 });
  geometry.setAttribute("crownFork", new THREE.Float32BufferAttribute(forks, 4));
  return geometry;
}

// The foot sits on the collision axis. Only the forks above head height
// spread beyond it. Start each fork inside the trunk and end in the crown.
export function fieldTrunk(middle, pine, far = false) {
  const rng = random(216), ids = new Map(), positions = [], colors = [], indices = [];
  // Share each ring around the whole limb. Light flows along its grain,
  // while two crossing branches keep their own normals at the fork.
  function face(a, b, c, shade) {
    for (const point of [a, b, c]) {
      if (!ids.has(point)) {
        ids.set(point, ids.size);
        positions.push(...point);
        colors.push(shade, shade, shade);
      }
      indices.push(ids.get(point));
    }
  }
  function finish() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    g.setIndex(indices);
    g.computeVertexNormals();
    g.computeBoundingBox();
    g.computeBoundingSphere();
    g.boundingSphere.radius += .55; // Include the widest root and tilted leader.
    return g;
  }
  function ring(h, radius, x, z, count, base = false) {
    return Array.from({ length: count }, (_, i) => {
      const root = base && i % 2;
      const reach = radius * (.9 + rng() * .17 + (root ? .94 : 0));
      // Sink the open edge under the steepest planting grade (.62).
      // The longest, downhill roots used to end above the soil.
      const [u, y, v] = polar(i * TAU / count + .048 * h + .094 * Math.sin(i * 5.2),
        reach, h - middle - (base ? .62 * reach : 0));
      return [u + x, y, v + z];
    });
  }
  function join(low, high, value) {
    for (let i = 0; i < low.length; i++) {
      const j = (i + 1) % low.length, shade = value * (.83 + .33 * rng());
      face(low[i], high[i], high[j], shade);
      face(low[i], high[j], low[j], shade);
    }
  }
  if (far) {
    join(ring(-.31, .31, 0, 0, 6), ring(4.54, .146, -.08, .18, 6), .94);
    return finish();
  }
  const foot = ring(-.05, pine ? .41 : .49, 0, 0, 8, true);
  const base = ring(pine ? .32 : .45, pine ? .32 : .364, .013, -.01, 8);
  // Raised ridges at the root tips, lower and tucked in between. Vary
  // their heights to keep the flare from becoming a straight cuff.
  base.forEach((p, i) => {
    const raised = i % 2;
    p[1] += (raised ? .19 : -.124) + .12 * Math.sin(i * 2.7);
    p[0] *= raised ? 1.1 : .82;
    p[2] *= raised ? 1.1 : .82;
  });
  const trunk = ring(1.47, .265, .05, -.033, 8);
  const fork = ring(pine ? 3.24 : 2.68, pine ? .19 : .24, -.069, .071, 8);
  const top = ring(pine ? 6.1 : 5.66, .074, pine ? -.12 : .21, .23, 8);
  join(foot, base, .82); join(base, trunk, 1.27); join(trunk, fork, 1.24); join(fork, top, .85);

  // A cross-section perpendicular to the growth direction. In particular,
  // a limb growing almost horizontally still has a round shoulder.
  function section(p, from, to, radius, sides) {
    const axis = new THREE.Vector3().fromArray(to).sub(new THREE.Vector3().fromArray(from)).normalize();
    const u = new THREE.Vector3(axis.z, 0, -axis.x).normalize();
    const v = new THREE.Vector3().crossVectors(u, axis);
    return Array.from({ length: sides }, (_, i) => {
      const turn = TAU * i / sides + .29;
      return new THREE.Vector3().fromArray(p).addScaledVector(u, Math.cos(turn) * radius)
        .addScaledVector(v, Math.sin(turn) * radius).toArray();
    });
  }
  function tip(low, end, value) {
    for (let i = 0; i < low.length; i++) face(low[i], end, low[(i + 1) % low.length], value);
  }
  if (pine) {
    // Short, thin drooping whorls. Their starts stay high under the skirt.
    for (let k = 0; k < 7; k++) {
      const a = k * 2.4 + .63, y = 3.94 + k * .165 - middle, span = .82 + rng() * .87;
      const start = [-.07, y, .07], elbow = polar(a, span * .46, y - .21 - rng() * .16);
      const end = polar(a + .09, span, y - .15);
      const root = section(start, start, elbow, .079, 4), bend = section(elbow, start, end, .052, 4);
      join(root, bend, .79);
      tip(bend, end, .7);
    }
  } else for (let k = 0; k < 4; k++) {
    // Stagger the forks, carrying their tangents up into the lower sprays.
    // Shared azimuth with oak() keeps every tip inside a leafy bough.
    const { root, elbow, wrist, end, twig } = bough(k, middle);
    const low = section(root, root, elbow, .163 - k * .014, 4);
    const mid = section(elbow, root, wrist, .117 - k * .009, 4);
    const high = section(wrist, elbow, end, .055, 4);
    join(low, mid, 1); join(mid, high, .93); tip(high, end, .75);
    tip(section(elbow, elbow, twig, .054, 3), twig, .86);
  }
  return finish();
}

const geometries = new Map();
export function treeModelVariants(kind) {
  if (geometries.has(kind)) return geometries.get(kind);
  const shape = kind === "cedar" ? cedar : kind === "oak" ? oak : null;
  const made = shape ? [0, 1, 2].map(i => shape(random(5921 + 327 * i), i)) : TREE_MODELS[kind].map((v) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(decode(v.position, Float32Array), 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(decode(v.normal, Int8Array), 3, true));
    geometry.setIndex(new THREE.BufferAttribute(decode(v.index, Uint16Array), 1));
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    return geometry;
  });
  for (const geometry of made) {
    if (shape) geometry.boundingSphere.radius += .64;
    geometry.userData.shared = true;
  }
  geometries.set(kind, made);
  return made;
}

// A full slot for each side view. Four half-size top views fit the last slot.
const SLOT = 256;
const impostors = new Map();
export function treeImpostors(kind, color) {
  const key = `${color.getHexString()}:${kind}`;
  if (impostors.has(key)) return impostors.get(key);
  const variants = treeModelVariants(kind), n = variants.length;
  const target = new THREE.WebGLRenderTarget(SLOT * (n + 1), SLOT, { depthBuffer: true });
  target.texture.generateMipmaps = true;
  target.texture.minFilter = THREE.LinearMipmapLinearFilter;
  const fill = leafCards(niloToon(new THREE.MeshToonMaterial({ color, gradientMap: ramp, map: target.texture, alphaTest: 0.5, userData: { toonFoliage: true },
    shadowSide: THREE.DoubleSide })), { upright: "ground" });
  const depth = leafCards(new THREE.MeshDepthMaterial({ map: target.texture, alphaTest: 0.5 }), { upright: "ground" });
  if (variants[0].attributes.uv) for (const mat of [fill, depth]) shapeCrown(mat, kind, true);
  const frames = variants.map((geometry, v) => {
    const box = geometry.boundingBox, centre = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
    return { centre, half: Math.max(size.x, size.z, size.y) * .51, x: n + (v % 2) * .5, y: Math.floor(v / 2) * .5 };
  });
  const geometries = frames.map(({ centre, half, x: topX, y: topY }, v) => {
    const geometry = new THREE.BufferGeometry(), corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(corners.flatMap(() => [centre.x, centre.y, centre.z]), 3));
    geometry.setAttribute("card", new THREE.Float32BufferAttribute(corners.flatMap(([x, y]) => [x * half, y * half, half]), 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(new Array(12).fill(0), 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(corners.flatMap(([x, y]) => [(v + (x + 1) / 2) / (n + 1), (y + 1) / 2]), 2));
    const reach = .25 * Math.SQRT1_2;
    geometry.setAttribute("cardTop", new THREE.Float32BufferAttribute(corners.flatMap(() => [(topX + .25) / (n + 1), topY + .25, reach / (n + 1), reach]), 4));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    geometry.boundingBox = new THREE.Box3().setFromCenterAndSize(centre, new THREE.Vector3(half * 2, half * 2, half * 2));
    geometry.boundingSphere = new THREE.Sphere(centre.clone(), half * Math.SQRT2);
    geometry.userData.shared = true;
    return { geometry, material: fill, depth };
  });
  let baked = false;
  const bake = (renderer) => {
    const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -20, 20);
    const shade = new THREE.MeshBasicMaterial({ color: 0xffffff, vertexColors: Boolean(variants[0].attributes.color),
      ...(variants[0].attributes.uv && { map: leafClumpTexture(kind), alphaTest: .41 }), side: THREE.DoubleSide });
    // Keep the shade between boughs in the overhead tile alone.
    if (shade.vertexColors) shade.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader.replace("#include <color_vertex>", `#include <color_vertex>
        if (modelViewMatrix[1].z > .9) vColor.rgb *= mix(.68, 1., smoothstep(.08, .78, normal.y));`);
    };
    if (variants[0].attributes.card) leafCards(shade);
    const prior = { target: renderer.getRenderTarget(), alpha: renderer.getClearAlpha(), color: renderer.getClearColor(new THREE.Color()),
      autoClear: renderer.autoClear, scissor: renderer.getScissorTest() };
    renderer.setRenderTarget(target);
    renderer.setClearColor(0xffffff, 0);
    renderer.clear();
    renderer.autoClear = false;
    renderer.setScissorTest(true);
    variants.forEach((geometry, v) => {
      const { centre, half, x, y } = frames[v];
      scene.clear().add(new THREE.Mesh(geometry, shade));
      for (const top of [false, true]) {
        camera.right = camera.top = top ? half * Math.SQRT2 : half;
        camera.left = camera.bottom = -camera.right;
        camera.rotation.x = top ? -Math.PI / 2 : 0;
        camera.position.copy(centre);
        camera.translateZ(10);
        camera.updateProjectionMatrix();
        const size = top ? SLOT / 2 : SLOT;
        target.scissor.copy(target.viewport.set((top ? x : v) * SLOT, (top ? y : 0) * SLOT, size, size));
        renderer.setRenderTarget(target);
        renderer.render(scene, camera);
      }
    });
    shade.dispose();
    target.scissor.copy(target.viewport.set(0, 0, target.width, target.height));
    renderer.setScissorTest(prior.scissor);
    renderer.autoClear = prior.autoClear;
    renderer.setClearColor(prior.color, prior.alpha);
    renderer.setRenderTarget(prior.target);
  };
  // Bake once after the first compile, outside the current draw.
  const compile = fill.onBeforeCompile;
  fill.onBeforeCompile = (shader, renderer) => {
    compile.call(fill, shader, renderer);
    if (baked || !renderer) return;
    baked = true;
    queueMicrotask(() => bake(renderer));
  };
  const made = { geometries };
  impostors.set(key, made);
  return made;
}
