import * as THREE from "three";
import { cloudSkyUniforms } from "../../engine/render/cloud-shadow.js";
import { gouache, sunbreak } from "../../engine/core/scene-look.js";
import { FIELD_SURFACES, MEADOW_LIGHT } from "./field-surfaces.js";
import { groundTint, woodGrain, barkFacing, barkPaint, trunkShade, stonePaint } from "./gouache.js";
import { MARK_SIZE, drawMarks } from "./field-marks.js";
import { cloudField } from "../../engine/render/cloud-field.js";
import { allowInstanceShader } from "../../engine/render/instance-shader.js";
import { niloToon } from "../../engine/render/actors/nilo-toon.js";
import { canvasTexture, tileMap } from "../../engine/world/materials.js";
import { surfaceTexture } from "../../engine/world/surface-slots.js";
import { readPaint, paintSize } from "../../engine/world/paint-grid.js";

let marks;
function fieldMarks() {
  if (marks) return marks;
  marks = canvasTexture(MARK_SIZE, MARK_SIZE, g => drawMarks(g, Path2D));
  marks.colorSpace = THREE.NoColorSpace;
  marks.wrapS = marks.wrapT = THREE.RepeatWrapping;
  marks.userData.shared = true;
  return marks;
}

// PlaneGeometry rows run north to south after rotating the plane onto XZ.
// Stamp only the local footprint of each prop. Shared vertices make the
// contact continuous over terrain chunk boundaries and across prop LODs.
export function fieldContact(geometry, blocks, gates = []) {
  const { width, height, widthSegments: nx, heightSegments: nz } = geometry.parameters;
  const data = new Uint8Array(geometry.attributes.position.count * 4), dx = width / nx, dz = height / nz;
  // Work only on a small rectangle around each feature. X/Z directions
  // are in map space, so rotating a stamp also rotates its shade.
  function stamp(x, z, radius, draw) {
    const cx = (x + width/2) / dx, cz = (z + height/2) / dz;
    const left = Math.max(0, Math.ceil(cx-radius/dx)), right = Math.min(nx,cx+radius/dx);
    const top = Math.max(0, Math.ceil(cz-radius/dz)), bottom = Math.min(nz,cz+radius/dz);
    for (let j = top; j <= bottom; j++) for (let i = left; i <= right; i++)
      draw(4 * (j*(nx+1)+i), (i-cx)*dx, (j-cz)*dz);
  }
  for (const { x, z, dx: a, dz: b } of gates) {
    const turn = Math.sin(x*.81 + z*.37) < 0 ? -1 : 1;
    stamp(x, z, 10, (k, u, v) => {
      const along = u*a+v*b;
      const off = u*b-v*a - turn * .019 * along * along;
      if (Math.abs(off) > 3.8) return;
      const strength = Math.max(0, 1-((along-2)/7.6)**2) * THREE.MathUtils.smoothstep(3.2-Math.abs(off),0,1.4);
      const value = Math.round(255*strength);
      if (value < data[k+3]) return;
      data[k+2] = Math.round(255 * (.5 + off/8));
      data[k+3] = value;
    });
  }
  for (const b of blocks) {
    const tree = b.kind === "woods";
    if (!tree && b.kind !== "stones") {
      if (!b.w || !b.d || b.parts) continue;
      const c = Math.cos(b.rotation || 0), s = Math.sin(b.rotation || 0);
      stamp(b.x, b.z, Math.hypot(b.w,b.d)/2 + 2, (k, u, v) => {
        const a = Math.max(0,Math.abs(c*u-s*v)-b.w/2);
        const d = Math.max(0,Math.abs(s*u+c*v)-b.d/2);
        const close = 1 - THREE.MathUtils.smoothstep(a*a+d*d,0,2.8);
        data[k] = Math.max(data[k], Math.round(255 * close));
        data[k+1] = Math.max(data[k+1], Math.round(255 * close * close));
      });
      continue;
    }
    for (const [x, z, size] of b.parts ?? []) {
      if (size < .3) continue;
      const foot = tree ? 1.64 * size : 1.34 * size + .52;
      const radius = tree ? 3.73 * size : foot;
      const cx = (x + width / 2) / dx, cz = (z + height / 2) / dz;
      const left = Math.max(0, Math.ceil(cx - radius / dx)), right = Math.min(nx, cx + radius / dx);
      const top = Math.max(0, Math.ceil(cz - radius / dz)), bottom = Math.min(nz, cz + radius / dz);
      for (let j = top; j <= bottom; j++) for (let i = left; i <= right; i++) {
        const r2 = ((i - cx) * dx) ** 2 + ((j - cz) * dz) ** 2;
        if (r2 >= radius * radius) continue;
        const k = 4 * (j * (nx + 1) + i);
        if (tree) data[k] = Math.max(data[k], Math.round(255 * (1 - r2 / (radius * radius))));
        const t = Math.max(0, 1 - r2 / (foot * foot));
        data[k + 1] = Math.max(data[k + 1], Math.round(255 * t * t));
      }
    }
  }
  return new THREE.BufferAttribute(data, 4, true);
}

// Deposit each tuft on the four surrounding terrain vertices once, before
// partitioning. Unlike contact marks, low growth may simplify with the grid.
export function meadowCover(geometry, plants) {
  const cover = geometry?.attributes.fieldGrass?.array;
  if (!cover) return;
  const { width, height, widthSegments: nx, heightSegments: nz } = geometry.parameters;
  const add = (k, strength) => { cover[k] = Math.min(255, cover[k] + Math.round(strength)); };
  for (const { x, z, scale } of plants) {
    const u = (x / width + .5) * nx, v = (z / height + .5) * nz;
    const i = Math.floor(u), j = Math.floor(v);
    if (i < 0 || i >= nx || j < 0 || j >= nz) continue;
    const k = i + j * (nx + 1), a = u - i, b = v - j;
    const top = 120 * scale * (1-b), bottom = 120 * scale * b;
    add(k, top * (1-a)); add(k+1, top*a);
    add(k+nx+1, bottom * (1-a)); add(k+nx+2, bottom*a);
  }
}

// Project the height gradient (metres) onto the surface in view space.
// Limit the tilt across a sharp stone edge or a grazing camera angle.
const RELIEF_NORMAL = `
vec3 reliefNormal(vec3 n, float height) {
  vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
  vec3 u = cross(dy, n), v = cross(n, dx);
  float area = dot(dx,u);
  vec3 grad = dFdx(height) * u + dFdy(height) * v;
  float weight = max(abs(area), 1.e-9) + 1.18 * length(grad);
  return normalize(n - sign(area) * grad / weight);
}`;

function fieldBlend(ground, width, depth, tiles) {
  const names = [tiles.rock, tiles.bank, tiles.yard, tiles.trail];
  const [rock, bank, yard, trail] = names.map(surfaceTexture);
  if (!ground.material.map || !rock || !bank || !yard || !trail) return null;
  ground.geometry.setAttribute("fieldContact", fieldContact(ground.geometry, tiles.blocks ?? [], tiles.gates));
  if (tiles.palette) ground.geometry.setAttribute("fieldGrass",
    new THREE.BufferAttribute(new Uint8Array(ground.geometry.attributes.position.count), 1, true));
  const mask = new THREE.DataTexture();
  mask.magFilter = THREE.LinearFilter;
  mask.minFilter = THREE.LinearMipmapLinearFilter;
  mask.generateMipmaps = true;
  // Keep the owned texture on the material for world disposal. The detail
  // images and continuous noise texture are shared by all maps.
  const mat = new THREE.MeshToonMaterial({ vertexColors: true, map: ground.material.map });
  mat.userData.celGround = true;
  // MeshToonMaterial.copy resets defines. The static world can clone this
  // material before its first draw, so carry the switches in the hook.
  const flags = "#define FIELD_RELIEF\n" + (tiles.palette ? "#define FIELD_PALETTE\n" : "");
  const cover = tiles.palette && tiles.cover;
  mat.fieldPaint = mask;
  mat.userData.fieldStyle = Boolean(tiles.palette);
  mat.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, {
      groundMask: { value: mask }, tileRock: { value: rock.texture }, tileBank: { value: bank.texture },
      tileYard: { value: yard.texture }, tileTrail: { value: trail.texture }, groundNoise: { value: cloudField().texture },
      fieldMarks: { value: fieldMarks() },
      inverseField: { value: new THREE.Vector2(1 / width, 1 / depth) },
    });
    if (tiles.palette) {
      if (cover) Object.assign(shader.uniforms, cover);
      shader.uniforms.sunbreak = sunbreak;
      shader.uniforms.skySunset = cloudSkyUniforms.skySunset;
      shader.uniforms.gouache = gouache;
      shader.uniforms.turfSheet = { value: surfaceTexture("field_relief").texture };
      for (const name of ["Meadow", "Sunlight", "Stone", "Earth", "Grit"]) {
        const color = tiles.palette[name.toLowerCase()];
        shader.uniforms["field" + name] = { value: new THREE.Color(color) };
      }
    }
    // Fade the tuft layer before static-terrain merges flat 2 m patches.
    const growth = tiles.palette ? "fieldGrass * (1. - smoothstep(110., 175., distance(position, cameraPosition)))" : "0.";
    shader.vertexShader = "attribute vec4 fieldContact; attribute float fieldGrass; varying vec4 vContact, vTerrain; varying vec3 vEarth;\n" + shader.vertexShader
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vEarth = position; vContact = fieldContact; vTerrain = vec4(normal, ${growth});`);
    const bed = cover ? "\n if (belowWater()) return;\n" : "";
    shader.fragmentShader = (cover ? "#define RIVER_BED\n" : "") + flags + shader.fragmentShader
      .replace("void main() {", RELIEF_NORMAL + "\n" + FIELD_SURFACES + "\nvoid main() {" + bed)
      .replace("#include <map_fragment>", "diffuseColor.rgb *= fieldAlbedo();")
      .replace("#include <color_fragment>", `
        // Keep the terrain's concave shading, but soften its moisture
        // tint only where blades already carry the meadow's colour.
        #if defined(FIELD_PALETTE) && defined(USE_COLOR)
          if (gouache) diffuseColor.rgb *= ${groundTint("vColor")};
          else
        #endif
        {
          #include <color_fragment>
        }`)
      .replace("#include <normal_fragment_begin>", `
        #include <normal_fragment_begin>
        #ifdef FIELD_PALETTE
          if (animeRealism) normal = reliefNormal(normal, fieldHeight);
        #else
          if (animeRealism) normal = normalize(normal + mat3(viewMatrix) * vec3(fieldSlope.x, 0., fieldSlope.y));
        #endif
      `)
      .replace("#include <opaque_fragment>", `
        ${tiles.palette ? MEADOW_LIGHT : ""}
        #if NUM_DIR_LIGHTS > 0
          if (animeRealism) {
            vec3 ray = reflect(-geometryViewDir, normal);
            float shine = saturate(dot(ray,directionalLights[0].direction));
            float streak = smoothstep(.68,.985,shine);
            float fresnel = 1. - saturate(dot(normal,geometryViewDir));
            float lit = smoothstep(.04,.23,luminance(reflectedLight.directDiffuse));
            outgoingLight += fieldGloss * (.17*fresnel*fresnel + .63*streak*streak*lit);
          }
        #endif
        #if defined(USE_FOG) && defined(FIELD_PALETTE) && NUM_DIR_LIGHTS > 0
          if (sunbreak && wetSoil.x > .001 && fogSky.x > .5) {
            vec3 bounce = reflect(normalize(vEarth-cameraPosition),normalize(vTerrain.xyz));
            outgoingLight = rainLight(outgoingLight,reedlineSky(bounce),bounce,fogSunDir,fogSunGlow,toonSunVisibility);
          }
        #endif
        #include <opaque_fragment>
      `);
  };
  mat.customProgramCacheKey = () => cover ? "covered-field" : tiles.palette ? "field-surfaces-palette" : "field-surfaces";
  ground.material = niloToon(mat);
  return {
    names,
    update(live, cols, rows) {
      const channels = live.tiles.map(name => names.indexOf(name));
      const data = mask.image.data?.length === 4 * cols * rows ? mask.image.data.fill(0) : new Uint8Array(cols * rows * 4);
      for (let i = 0; i < live.cells.length; i++) {
        const cell = live.cells[i];
        if (cell && channels[cell - 1] >= 0) data[i * 4 + channels[cell - 1]] = 255;
      }
      if (mask.image.data && (mask.image.width !== cols || mask.image.height !== rows)) mask.dispose();
      mask.image = { data, width: cols, height: rows };
      mask.needsUpdate = true;
    },
  };
}

function lightTexel(x, z, n, span) {
  const i = (Math.floor(x / span * n) % n + n) % n;
  const j = (Math.floor(z / span * n) % n + n) % n;
  return 4 * (i + j * n);
}

// Same low-frequency light pools as fieldAlbedo. Read just two texels
// once at placement, so each blade can start close to its own turf colour.
export function meadowLight(x, z) {
  const { data, texture } = cloudField(), n = texture.image.width;
  const a = lightTexel(x, z, n, 154), b = lightTexel(x, z, n, 13);
  const exposure = (data[a] + data[a+1] * .64 + data[b+1] * .31) / 255 - .975;
  return THREE.MathUtils.smoothstep(exposure, -.24, .29) ** 2;
}

// Draw the grain in trunk space, including on the far trunk. A change in
// scale, wind on the crown, or the player's cutaway must not slide it.
const PAINTED_BARK = `
      if (gouache) {
${barkPaint("diffuseColor.rgb", `        #if NUM_DIR_LIGHTS > 0
${barkFacing("directionalLights[0].direction")}
        #endif`)}
      }`;

const bark = new Map();
export function fieldBark(middle) {
  if (bark.has(middle)) return bark.get(middle);
  const mat = new THREE.MeshToonMaterial({ color: "#79644e", vertexColors: true });
  mat.userData.shared = true;
  mat.onBeforeCompile = shader => {
    shader.uniforms.gouache = gouache;
    shader.uniforms.barkNoise = { value: cloudField().texture };
    shader.uniforms.trunkMiddle = { value: middle };
    shader.vertexShader = "varying vec3 vBark; uniform float trunkMiddle;\n" +
      shader.vertexShader.replace("#include <begin_vertex>", `
      #include <begin_vertex>
      vBark = vec3(position.x, position.y + trunkMiddle, position.z);
    `);
    shader.fragmentShader = "uniform bool gouache; varying vec3 vBark; uniform sampler2D barkNoise;\n" +
      shader.fragmentShader.replace("#include <normal_fragment_begin>", `
      #include <normal_fragment_begin>
${woodGrain("diffuseColor.rgb")}
      ${PAINTED_BARK}
      if (animeRealism) {
        vec4 splitGrain = texture2D(barkNoise, split * vec2(3.1, .36) + .16 * grain) - .5;
        float n = splitGrain.r + .62 * splitGrain.g + .27 * sampleWood.b;
        float fissure = 1. - smoothstep(.033,.135,abs(n + .47 * ridge.x));
        float relief = .62 * (n + grain.x) + .17 * sampleWood.a - .12 * line;
        normal = normalize(normal + relief * cross(normal, viewMatrix[1].xyz));
        diffuseColor.rgb *= (1. + .21 * flake - .22 * line - .37 * fissure + .25 * n);
        diffuseColor.rgb *= .49 + .51 * smoothstep(.00, .57, vBark.y + .14 * n);
      }
    `).replace("#include <opaque_fragment>", `
      #if NUM_DIR_LIGHTS > 0
        if (gouache) {
${trunkShade("directionalLights[0].color.r")}
        }
      #endif
      #include <opaque_fragment>
    `);
  };
  mat.customProgramCacheKey = () => "field-bark";
  allowInstanceShader(mat);
  bark.set(middle, niloToon(mat));
  return mat;
}

// A common world-space grain joins neighbouring rock faces. Work on
// albedo so lichen and bedding take the same lights, shadows and fog.
// The stone surface itself is also the hull used by the shot query.
const stoneLooks = new WeakMap();
export function weatheredStone(source) {
  if (stoneLooks.has(source)) return stoneLooks.get(source);
  const mat = new THREE.MeshToonMaterial({ color: source.color, vertexColors: source.vertexColors });
  mat.userData.shared = true;
  mat.onBeforeCompile = shader => {
    shader.uniforms.gouache = gouache;
    shader.uniforms.stoneNoise = { value: cloudField().texture };
    shader.uniforms.stoneGrowth = { value: new THREE.Color("#7a984d") };
    shader.vertexShader = "varying vec3 vStone;\n" + shader.vertexShader.replace("#include <begin_vertex>", `
      #include <begin_vertex>
      vec4 stone = vec4(transformed, 1.0);
      #ifdef USE_BATCHING
        stone = batchingMatrix * stone;
      #endif
      #ifdef USE_INSTANCING
        stone = instanceMatrix * stone;
      #endif
      vStone = (modelMatrix * stone).xyz;
    `);
    shader.fragmentShader = "uniform bool gouache; varying vec3 vStone; uniform sampler2D stoneNoise; uniform vec3 stoneGrowth;\n" +
      shader.fragmentShader.replace("void main() {", RELIEF_NORMAL + "\nvoid main() {")
      .replace("#include <normal_fragment_begin>", `
      #include <normal_fragment_begin>
      vec3 axis = transformDirectionByInverseViewMatrix(normal, viewMatrix);
${stonePaint("diffuseColor.rgb")}
      if (animeRealism) {
        // Interrupted ledges cross the upright joints between blocks.
        // Seat the lichen in sheltered recesses just above the lower lip.
        vec4 shale = texture2D(stoneNoise, plane * vec2(.51,1.43) + .14 * slab) - .5;
        float bed = fract(.79 * plane.y + .69 * slab.y + .21 * grain.y + .08 * chip.y + .5) - .5;
        float cut = smoothstep(.31,.62,stratum - .24 * slab.x + .34 * chip.x);
        float joint = abs(slab.x + .075 * chip.y + .042 * shale.x);
        float fissure = max(cut * (1. - smoothstep(.01,.082,abs(bed))),
          (1. - smoothstep(.004,.034,joint)) * smoothstep(.39,.65,grain.y + .41 * chip.x));
        float lip = cut * (1. - smoothstep(.023,.145,abs(bed+.11)));
        float split = smoothstep(.07,.16,shale.x + .57 * shale.y);
        float relief = .14 * slab.x + .079 * stratum + .035 * chip.y + .015 * split;
        normal = reliefNormal(normal, relief + .059 * lip - .091 * fissure);
        vec3 slabColor = mix(vec3(.1845,.2016,.2270),vec3(.5333,.4851,.4452),shelf);
        diffuseColor.rgb = mix(diffuseColor.rgb, slabColor, .53 - .35 * moss);
        float growth = lip * smoothstep(.044,.25,.47 * slab.x + chip.x + .32 * shale.x + .24 * shale.y);
        diffuseColor.rgb = mix(diffuseColor.rgb, mantle, .78 * growth);
        diffuseColor.rgb *= .92 + .45 * slab.x + .22 * rim - .09 * moss + .17 * split + .09 * shale.b
          + .31 * lip - .42 * fissure;
      }
    `);
  };
  mat.customProgramCacheKey = () => "weathered-stone";
  allowInstanceShader(mat);
  stoneLooks.set(source, niloToon(mat));
  return mat;
}

// The terrain's painted tiles (engine/world/paint-grid.js): one sheet per
// tile over the terrain's own surface (its geometry, so it follows every
// height change), shown where that tile is painted and thinning into its
// neighbours over a cell. ground.userData.paint.show(live) redraws it (the
// map editor's tile brush, while it is dragged).
export function groundPaint(ground, paint, width, depth, outskirts = 0, surfaces = null) {
  const blend = surfaces && paint && !outskirts ? fieldBlend(ground, width, depth, surfaces) : null;
  const layers = new Map(), span = Math.max(width, depth) + outskirts * 2;
  const layer = (id, cols, rows, step) => {
    if (layers.has(id)) return layers.get(id);
    const tile = surfaceTexture(id), map = tileMap(id, span);
    if (!map) return null; // Node builders, an unknown tile: nothing to draw
    const alpha = new THREE.DataTexture(new Uint8Array(cols * rows * 4), cols, rows);
    alpha.magFilter = alpha.minFilter = THREE.LinearFilter;
    // Rows run from the north (the plane's v = 1) down; a last cell may reach past the map.
    alpha.repeat.set((width + outskirts * 2) / (cols * step), (depth + outskirts * 2) / (rows * step));
    alpha.offset.set(-outskirts / (cols * step), 1 - (depth + outskirts) / (rows * step));
    const material = new THREE.MeshStandardMaterial({ map, color: tile.tint, alphaMap: alpha, vertexColors: true, roughness: 0.98,
      transparent: true, alphaTest: 1 / 255, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    material.userData.celGround = true; // shades as the ground it lies on (nilo-toon.js)
    const mesh = new THREE.Mesh(ground.geometry, material);
    mesh.userData.groundPaint = true;
    mesh.renderOrder = -1; // under the roads and worn ground laid over it
    mesh.receiveShadow = true;
    mesh.raycast = () => {};
    ground.parent.add(mesh);
    layers.set(id, { mesh, alpha });
    return layers.get(id);
  };
  const show = (live) => {
    const { cols, rows } = paintSize(width, depth, live.step), seen = new Set();
    blend?.update(live, cols, rows);
    live.tiles.forEach((id, k) => {
      if (blend?.names.includes(id)) return;
      const made = layer(id, cols, rows, live.step);
      if (!made) return;
      const data = made.alpha.image.data;
      let left = cols, right = -1, north = rows, south = -1;
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        const on = live.cells[j * cols + i] === k + 1, at = ((rows - 1 - j) * cols + i) * 4;
        data[at] = data[at + 1] = data[at + 2] = data[at + 3] = on ? 255 : 0;
        if (!on) continue;
        left = Math.min(left, i); right = Math.max(right, i);
        north = Math.min(north, j); south = Math.max(south, j);
      }
      made.alpha.needsUpdate = true;
      made.mesh.visible = right >= 0;
      // The alpha texture is linearly filtered and clamped at the edges.
      // Include its half-cell fringe, and keep edge texels on the outskirts.
      made.mesh.userData.paintBounds = right < 0 ? null : {
        minX: left === 0 ? -Infinity : (left - .5) * live.step - width / 2,
        maxX: right === cols - 1 ? Infinity : (right + 1.5) * live.step - width / 2,
        minZ: north === 0 ? -Infinity : (north - .5) * live.step - depth / 2,
        maxZ: south === rows - 1 ? Infinity : (south + 1.5) * live.step - depth / 2,
      };
      // A layer can have paint at opposite edges and almost nothing in
      // between. Check the actual texels plus their linear-filter fringe
      // before creating a draw for a terrain cell.
      const cell = (p, extent, edge, n) =>
        Math.max(0, Math.min(n - 1, edge((p + extent / 2) / live.step - .5)));
      made.mesh.userData.paintIntersects = ({ min, max }) => {
        const x0 = cell(min.x, width, Math.floor, cols), x1 = cell(max.x, width, Math.ceil, cols);
        const z0 = cell(min.z, depth, Math.floor, rows), z1 = cell(max.z, depth, Math.ceil, rows);
        for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++)
          if (live.cells[z * cols + x] === k + 1) return true;
        return false;
      };
      seen.add(id);
    });
    for (const [id, { mesh }] of layers) if (!seen.has(id)) mesh.visible = false;
    // Separate sheets need their original ground. The blended field can
    // simplify away from contact shadows and tyre marks.
    if (blend && !seen.size) ground.userData.gridDetailMask = "fieldContact";
    else delete ground.userData.gridDetailMask;
  };
  ground.userData.paint = { show };
  if (paint) show(readPaint(paint, width, depth));
}
