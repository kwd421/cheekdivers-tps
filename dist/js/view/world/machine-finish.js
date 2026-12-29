import * as THREE from "three";

// One set of surface samples for imported models and baked assemblies.
// Each tile holds tangent XY, roughness, metalness. No colour, baked light
// or alpha blending. Independent of the albedo UVs and of a moving belt.
const FINISH = {
  enamel: [.34, .07, .013], cast: [.50, .23, .037], steel: [.25, .82, .021], blued: [.31, .64, .026],
  glass: [.12, 0, .003], rubber: [.91, 0, .047], iron: [.71, .42, .064], trim: [.53, .04, .026],
};
const tile = Object.fromEntries(Object.keys(FINISH).map((name, i) => [name, i]));
let surface;
function makeSurface() {
  const side = 128, w = 4*side, h = 2*side;
  const pixels = new Uint8Array(w*h*4);
  let state = 37;
  const random = () => ((state = Math.imul(state, 1664525) + 1013904223 >>> 0) / 4294967296) - .5;
  for (const [key, [rough, metal, grain]] of Object.entries(FINISH)) {
    const off = (tile[key] % 4 + (tile[key] >> 2)*w)*side;
    // Brushing, shallow rolls in sheet stock and an occasional short scuff.
    // The marks affect light response, never printed spots in the paint.
    // Follow the same shallow height variations in the normal and the
    // width of the highlight. Grinding leaves a longer grain along U.
    const brush = metal > .5, heights = new Float32Array(side);
    for (let y = 0; y < side; y++) {
      const line = brush ? random() * .9 : 0, fy = y / side;
      let stroke = 0, left = 0;
      for (let x = 0; x < side; x++) {
        const i = (off + x + y*w) * 4, fx = x / side;
        stroke += (random()-stroke) * (brush ? .11 : .32);
        const above = heights[x], height = above + (stroke-above) * (brush ? .66 : .32);
        const wave = .72*Math.sin(12*fx + 5*fy) + .4*Math.cos(31*fy - 4*fx);
        pixels[i] = 128 + 127*grain*(wave + random() + 9*(left-height));
        pixels[i+1] = 128 + 127*grain*(line + .6*Math.cos(17*fy + 7*fx) + random() + 9*(above-height));
        pixels[i+2] = Math.min(255,255*(rough + grain*(line + .5*wave + 1.4*random() + 16*height)));
        pixels[i+3] = 255*metal;
        heights[x] = left = height;
      }
    }
    if (key === "glass" || key === "rubber") continue;
    for (let n = 0; n < 20; n++) {
      const x = 12 + (random()+.5)*84, y = 16 + (random()+.5)*96, slope = random()*.92;
      const len = 3 + (random()+.5)*10;
      for (let j = 0; j < len; j++) {
        const i = (off + Math.floor(x+j) + Math.floor(y+slope*j)*w)*4;
        const k = Math.sin(Math.PI*j/len);
        pixels[i+1] -= 9*k;
        pixels[i+1+4*w] += 9*k;
        pixels[i+2] *= 1 - .19*k;
        pixels[i+3] += (255 - pixels[i+3]) * .13*k;
      }
    }
  }
  const texture = new THREE.DataTexture(pixels, w, h);
  texture.name = "Machine finishes";
  texture.channel = 2;
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 2;
  texture.userData.shared = true;
  texture.needsUpdate = true;
  return texture;
}

export function finishMaterial(source, glaze = false) {
  source.normalMap = surface ??= makeSurface();
  source.userData.toonRamp = "coated";
  source.userData.packedSurface = true;
  source.userData.glazedInDark = glaze;
  return source;
}

// A flat panel takes its two in-plane axes. Only switch projection at a
// split edge: a smooth indexed shell needs one continuous projection, or
// the triangles crossing the seam stretch a brush mark across the body.
function panelAxes({ attributes: { position }, index }, panels, finishes) {
  const axes = new Int8Array(position.count);
  const start = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3();
  function plane(a, b, c) {
    // Authored normals can point along a panel on a thin rolled edge.
    start.fromBufferAttribute(position,a);
    u.fromBufferAttribute(position,b).sub(start);
    v.fromBufferAttribute(position,c).sub(start);
    u.cross(v);
    const x = Math.abs(u.x), y = Math.abs(u.y), z = Math.abs(u.z);
    return x >= y && x >= z ? 1 : y >= z ? 2 : 3;
  }
  if (!index && !panels) {
    for (let i = 0; i < axes.length; i += 3) axes[i] = axes[i+1] = axes[i+2] = plane(i,i+1,i+2);
    return axes;
  }
  // Components share indices within one UV island. Leave the bed flat
  // even when it shares a material with curved fittings and tyres.
  const parent = new Uint32Array(axes.length);
  for (let i = 0; i < parent.length; i++) parent[i] = i;
  function root(i) {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  }
  for (let i = 0; i < (index?.count ?? axes.length); i += 3) {
    const first = index ? index.getX(i) : i, second = index ? index.getX(i+1) : i+1, third = index ? index.getX(i+2) : i+2;
    const a = root(first), axis = plane(first, second, third);
    axes[a] = axes[a] && axes[a] !== axis ? -1 : axis;
    for (let j = 1; j <= 2; j++) {
      const b = root(j === 1 ? second : third);
      if (axes[b] && axes[a] !== axes[b]) axes[a] = -1;
      parent[b] = a;
    }
  }
  // Select a whole connected shell, never individual vertices. Otherwise
  // interpolating between atlas tiles paints unrelated finishes on a seam.
  if (panels) {
    const fits = new Uint8Array(axes.length);
    for (const [kind, halfWidth, y0, y1, z0, z1] of panels) {
      fits.fill(1);
      for (let i = 0; i < axes.length; i++) {
        const y = position.getY(i), z = position.getZ(i);
        if (Math.abs(position.getX(i)) > halfWidth || y < y0 || y > y1 || z < z0 || z > z1) fits[root(i)] = 0;
      }
      for (let i = 0; i < axes.length; i++) if (fits[root(i)]) finishes[i] = kind;
    }
  }
  for (let i = 0; i < axes.length; i++) axes[i] = Math.max(0, axes[root(i)]);
  return axes;
}

// Project in part space during loading, with a gutter for mip filtering.
// Limit texel density on thin strips and small fittings so a bolt does
// not sample a whole panel. 4 bytes per vertex including both axes.
export function finishUv(geometry, finishAt, { panels, inlay } = {}) {
  const p = geometry.attributes.position;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const x = max.x-min.x, y = max.y-min.y, z = max.z-min.z;
  const finishes = panels && new Array(p.count);
  const axes = !inlay && panelAxes(geometry, panels, finishes), span = Math.max(.32, .5*x, .5*y, .5*z);
  const sx = .78/Math.max(span,x), sy = .78/Math.max(span,y), sz = .78/Math.max(span,z);
  const u = .78/Math.max(span, z + .78*x), v = .78/Math.max(span, y + .31*x + .14*z);
  const uv = new THREE.BufferAttribute(new Uint16Array(p.count*2), 2, true);
  // Centre the brush at the junction in the model, not its bounding box.
  // The same two coordinates locate the lower pad on a continuous UV shell.
  const su = inlay && .39/(Math.max(.01, max.z-inlay.z, inlay.z-min.z) + .06*x);
  const sv = inlay && .39/(Math.max(.01, max.y-inlay.y, inlay.y-min.y) + .08*x);
  for (let i=0; i<p.count; i++) {
    const n = tile[finishes?.[i] ?? finishAt(i)] ?? tile.enamel;
    const dx = p.getX(i)-min.x-x*.5, dy = p.getY(i)-min.y-y*.5, dz = p.getZ(i)-min.z-z*.5;
    if (inlay) {
      const a = (p.getZ(i)-inlay.z + .12*dx)*su, b = (p.getY(i)-inlay.y - .16*dx)*sv;
      uv.setXY(i, (n%4 + .5 + a)/4, ((n>>2) + .5 + b)/2);
      continue;
    }
    const axis = axes[i];
    const a = axis ? (axis === 3 ? dx*sx : dz*sz) : (dz + .78*dx)*u;
    const b = axis ? (axis === 2 ? dx*sx : dy*sy) : (dy - .31*dx + .14*dz)*v;
    uv.setXY(i, (n%4 + .5 + a)/4, ((n>>2) + .5 + b)/2);
  }
  geometry.setAttribute("uv2", uv);
}

export function finishModel(scene, finishes) {
  scene.traverse(o => {
    if (!o.isMesh || !finishes[o.material.name]) return;
    const m = o.material, finish = finishes[m.name];
    const { surface, color, glaze, palette, grain, inlay, panels, glassTint, polish } = finish;
    // Retain the authored PBR maps and UVs. A polished fitting and lens
    // use only the two response pairs, without binding the packed atlas.
    if (polish && m.roughnessMap && m.metalnessMap)
      m.userData.toonPolish = polish.flatMap(kind => FINISH[kind].slice(0, 2));
    const authored = m.roughnessMap || m.metalnessMap || (m.normalMap && !m.userData.packedSurface);
    if ((inlay || panels) && authored) return;
    if (color) m.color.set(color);
    if (grain) m.userData.toonGrain = grain;
    if (!surface && !palette) return;
    // Side panels and door seams are often viewed almost edge-on.
    if ((glaze || inlay || panels) && m.map) m.map.anisotropy = Math.max(4, m.map.anisotropy);
    if (inlay || glassTint) m.userData.toonInlay = [...(inlay?.metal ?? [0, 0]), glassTint ?? 0];
    finishMaterial(m, glaze);
    const uv = o.geometry.attributes.uv;
    finishUv(o.geometry, palette ?
      i => palette[Math.floor(uv.getY(i)*4)*4 + Math.floor(uv.getX(i)*4)] ?? surface :
      () => surface, finish);
  });
}
