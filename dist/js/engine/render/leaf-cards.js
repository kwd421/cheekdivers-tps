import * as THREE from "three";
import { allowInstanceShader, supportsInstanceShader } from "./instance-shader.js";

// Leaf cards: a canopy drawn as many small flat cards that always face the
// camera, each cut to a clump of leaves by its texture's alpha, the way
// stylized games draw trees (Genshin, BotW, Ghibli-look tutorials). Each card
// carries the normal of the round shape it sits on (a sphere's, a cone's),
// not its own flat one, so the toon ramp lights the canopy as one round
// mass with a soft clumpy outline. Built here: the geometry (cards around a
// shape) and the shader hook that turns each card to the camera.
//
// The geometry's `position` is a card's centre (all four corners), `card` the
// corner's offset in the view plane (the mesh's own units, already turned
// and sized; z: how far the normal leans to the camera, a flat card's),
// `normal` the shape's normal there times the shape's size (the
// shader bends it by the corner's offset), `uv` the clump texture.

// A mulberry32 stream, so one seed gives one canopy.
function stream(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// shape: { kind: "sphere", radius }, { kind: "flat", radius } (one card, its
// picture the whole shape, shaded as a round mass) or { kind: "cone", radius, height } (base
// radius at -height/2, tip at +height/2; `skirt` the part of its height from
// the base that has cards, 1 all); `cards` how many, `size` a card's half
// width (each 0.8–1.2 of it), `turn` how far a card turns either way in the
// view plane (radians, π any way), `seed`.
// A modelled spray supplies its own centre, normal, colour, half-size,
// rotation and tile in a square atlas. It uses the same facing and bounds.
export function leafCardGeometry({ shape, sprays, tiles = 1, cards = sprays?.length, size, turn: turning = Math.PI, seed = 1 }) {
  const random = stream(seed), centre = [], card = [], normal = [], color = [], uv = [], index = [];
  const n = new THREE.Vector3(), c = new THREE.Vector3(), reach = shape?.radius ?? 1;
  const bounds = new THREE.Box3(), corner = new THREE.Vector3();
  for (let i = 0; i < cards; i++) {
    const spray = sprays?.[i], flat = shape?.kind === "flat";
    if (spray) {
      c.fromArray(spray.centre);
      n.copy(spray.normal);
    } else if (flat) {
      // One card at the middle: the shape is its picture.
      c.set(0, 0, 0);
      n.set(0, 0, 0);
    } else if (shape.kind === "cone") {
      // Over the cone's side, most near the surface; fewer near the tip.
      const t = (1 - Math.sqrt(random())) * (shape.skirt ?? 1), a = random() * Math.PI * 2, r = shape.radius * (1 - t) * (0.8 + 0.2 * random());
      c.set(Math.cos(a) * r, -shape.height / 2 + t * shape.height, Math.sin(a) * r);
      n.set(Math.cos(a) * shape.height, shape.radius, Math.sin(a) * shape.height).normalize();
    } else {
      // In the sphere's outer shell (an even direction, 0.55–1 of the radius).
      const y = random() * 2 - 1, a = random() * Math.PI * 2, s = Math.sqrt(1 - y * y);
      n.set(Math.cos(a) * s, y, Math.sin(a) * s);
      c.copy(n).multiplyScalar(shape.radius * (0.55 + 0.45 * Math.sqrt(random())));
    }
    const half = spray?.size ?? (flat ? size : size * (0.8 + 0.4 * random()));
    const turn = spray?.turn ?? (random() * 2 - 1) * turning, cos = Math.cos(turn) * half, sin = Math.sin(turn) * half;
    const slot = spray?.tile ?? 0;
    if (spray) {
      bounds.expandByPoint(corner.copy(c).addScalar(-half * Math.SQRT2));
      bounds.expandByPoint(corner.copy(c).addScalar(half * Math.SQRT2));
    }
    const first = i * 4;
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      centre.push(c.x, c.y, c.z);
      card.push(x * cos - y * sin, x * sin + y * cos, flat ? reach : 0);
      normal.push(n.x * reach, n.y * reach, n.z * reach);
      if (spray) color.push(spray.color.r, spray.color.g, spray.color.b);
      uv.push(((slot % tiles) + (x + 1) / 2) / tiles, (Math.floor(slot / tiles) + (y + 1) / 2) / tiles);
    }
    index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(centre, 3));
  geometry.setAttribute("card", new THREE.Float32BufferAttribute(card, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  if (sprays) geometry.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  geometry.setIndex(index);
  // Bounds hold every corner however the card turns.
  if (sprays) {
    geometry.boundingBox = bounds;
    geometry.boundingSphere = bounds.getBoundingSphere(new THREE.Sphere());
  } else {
    geometry.computeBoundingBox();
    geometry.boundingBox.expandByScalar(size * 1.2 * Math.SQRT2);
    geometry.computeBoundingSphere();
    geometry.boundingSphere.radius += size * 1.2 * Math.SQRT2;
  }
  return geometry;
}

// Turns a card geometry's cards to the camera that draws it (the sun's
// shadow camera too, so a canopy casts its shadow). `material`: a built-in
// three material for card geometry, its own hook (toon) already set.
// upright: the card turns only about the mesh's up axis (a cylindrical
// billboard: tall cards such as a pine's tiers never tip with the camera's
// pitch); otherwise it faces the camera fully (round leaf bunches).
// "ground": upright through the ordinary 61 degree overhead camera.
// cardTop holds the centre and half-extent of the top picture in atlas UVs.
export function leafCards(material, { upright = false } = {}) {
  const instanceCompatible = supportsInstanceShader(material);
  // Three's default key reads the current hook. Capture it before wrapping
  // the material so atlas shading and a plain leaf draw stay distinct.
  const prior = material.onBeforeCompile, priorKey = material.customProgramCacheKey();
  const mode = upright === "ground" ? "-ground" : upright ? "-upright" : "";
  material.onBeforeCompile = (shader, renderer) => {
    prior.call(material, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
attribute vec3 card;
mat4 cardView() {
  mat4 view = modelViewMatrix;
  #ifdef USE_INSTANCING
    view = view * instanceMatrix;
  #endif
  return view;
}
// The view's right in the mesh's own space; upright: level.
vec3 cardRight() {
  mat4 view = cardView();
  vec3 right = vec3( view[0][0], view[1][0], view[2][0] );
  ${upright ? "right.y = 0.0;" : ""}
  return normalize( right );
}
${upright === "ground" ? `
// The local vertical in the camera's up and back axes, without instance scale.
vec2 cardPitch() { return normalize( cardView()[1].yz ); }
float cardOverhead() { return smoothstep( .885, .985, cardPitch().y ); }` : ""}
// The card's up: the view's, or the mesh's own.
vec3 cardUp() {
  ${upright === "ground" ? `
  vec2 tilt = normalize( mix( vec2( 1., 0. ), cardPitch(), cardOverhead() ) );
  vec3 up = vec3( 0., 1., 0. );
  return up * tilt.x - cross( cardRight(), up ) * tilt.y;` :
  upright ? "return vec3( 0.0, 1.0, 0.0 );" : "mat4 view = cardView(); return normalize( vec3( view[0][1], view[1][1], view[2][1] ) );"}
}
// The corner's offset from its card's centre, in the card's plane.
vec3 cardOffset() { return cardRight() * card.x + cardUp() * card.y; }
// Toward the camera across the card (right x up), times card.z.
vec3 cardToward() { return normalize( cross( cardRight(), cardUp() ) ) * card.z; }`)
      // The normal's length is the shape's size: adding the offset bends it
      // over the card as the shape's own normal turns there (one smooth shade).
      .replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\n  objectNormal += cardOffset() + cardToward();")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n  transformed += cardOffset();");
    if (upright === "ground") {
      // The top picture follows the planted rotation. Pack its corners
      // inside the tile even at a 45 degree diagonal. The usual view and
      // the overhead view both use one sample, blending only on the way.
      const varying = "varying vec3 vCardTop;\n";
      shader.vertexShader = "attribute vec4 cardTop;\n" + varying + shader.vertexShader.replace("#include <uv_vertex>", `
        #include <uv_vertex>
        vec2 axis = cardRight().xz;
        vec2 cornerUV = mat2(axis.x, -axis.y, axis.y, axis.x) * (card.xy / card.z);
        float overhead = cardOverhead();
        vCardTop = vec3(cardTop.xy + cornerUV * cardTop.zw, overhead);
        if (overhead >= .999) vMapUv = vCardTop.xy;`);
      shader.fragmentShader = varying + shader.fragmentShader.replace("#include <map_fragment>", `
        vec4 crownSample = texture2D(map, vMapUv);
        if (vCardTop.z > .001 && vCardTop.z < .999)
          crownSample = mix(crownSample, texture2D(map, vCardTop.xy), vCardTop.z);
        diffuseColor *= crownSample;`);
    }
  };
  material.customProgramCacheKey = () => `${priorKey}-leaf-cards${mode}`;
  if (instanceCompatible) allowInstanceShader(material);
  return material;
}

// What a card shows, white (the material's colour tints it), alpha cutting
// the card: "leaf" a round bunch with a scalloped edge, "pine" a whole pine
// tier side on.
// A sprig for fixed planes on a modelled crown. Light and dark are
// albedo values only.
function paintNeedles(g, size, random) {
  g.save();
  g.scale(size, size);
  const leaf = (x, y, angle, w, h, value) => {
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    g.fillStyle = `rgb(${value},${value},${value})`;
    g.beginPath(); g.moveTo(0, 0);
    g.quadraticCurveTo(-w, -h * .34, 0, -h);
    g.quadraticCurveTo(w, -h * .58, 0, 0);
    g.fill();
    g.restore();
  };
  leaf(.5, .95, 0, .037, .77, 141);
  for (let i = 0; i < 11; i++) {
    const side = i % 2 ? 1 : -1, t = i / 11;
    const angle = side * (1.12 - .51 * t + random() * .19);
    const length = (.27 - .13 * t) * (.87 + .28 * random());
    const y = .88 - t * .53;
    leaf(.5, y, angle, .048, length, 150);
    for (let j = 0; j < 11; j++) {
      const d = length * j / 10, a = angle + (j % 2 ? -.52 : .52) * (.72 + random() * .6);
      const v = Math.round(151 + t * 41 + random() * 62);
      leaf(.5 + Math.sin(angle) * d, y - Math.cos(angle) * d, a,
        .033, .098 + random() * .105, v);
    }
  }
  for (let i = -2; i <= 2; i++) leaf(.5, .29, i * .25, .057, .19 + random() * .05, 246);
  g.restore();
}

// A small atlas of broadleaf sprays. The outside leaves grow out along
// each stem in pairs. The darker underpainting is also made of leaves,
// leaving little gaps for sky and for the next bough to show through.
function broadLeaves(g, size, random) {
  g.save();
  g.scale(size / 2, size / 2);
  for (let tile = 0; tile < 4; tile++) {
    g.save();
    g.translate(tile % 2, Math.floor(tile / 2));
    const leaf = (x, y, a, length, shade) => {
      const w = length * (.29 + random() * .25);
      g.save();
      g.translate(x, y); g.rotate(a);
      const tint = Math.floor(shade);
      g.fillStyle = `rgb(${tint},${tint},${tint})`;
      const tip = (random() - .5) * .43 * w;
      g.beginPath(); g.moveTo(0, 0);
      g.bezierCurveTo(-w, -length * .14, -w * .93, -length * .48, tip, -length);
      g.bezierCurveTo(w * .66, -length * .61, w * .82, -length * .22, 0, 0);
      g.fill();
      g.fillStyle = "rgba(255,255,230,.17)";
      g.beginPath(); g.moveTo(0, 0);
      g.bezierCurveTo(-w, -length * .14, -w * .93, -length * .48, tip, -length);
      g.quadraticCurveTo(-w * .22, -length * .44, 0, 0);
      g.fill();
      g.restore();
    };
    const angle = random() * 6.28;
    for (let k = 0; k < 16; k++) {
      const a = k * 2.4 + angle, r = (.16 + .115 * random()) * (k < 10 ? 1 : .54);
      const x = .5 + Math.sin(a) * r, y = .5 - Math.cos(a) * r;
      const lit = 169 + 33 * random() + 36 * (1 - y);
      for (let j = 0; j < 6; j++) {
        const turn = a + (j % 2 ? 1 : -1) * (j * .42 + .31 * random());
        leaf(x, y, turn, .095 + .087 * random(), lit + 25 * random() - 4 * j);
      }
      // The upper pair breaks the silhouette into small light-catching tips.
      const t = a - .42 + .84 * random();
      const px = x + .086 * Math.sin(t), py = y - .086 * Math.cos(t);
      leaf(px, py, t - .55, .065 + .052 * random(), lit - 8);
      leaf(px, py, t + .39, .056 + .053 * random(), lit + 24);
    }
    g.restore();
  }
  g.restore();
}

const clumps = new Map();
export function leafClumpTexture(kind = "leaf") {
  if (clumps.has(kind)) return clumps.get(kind);
  const size = kind === "oak" ? 512 : 256, canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const g = canvas.getContext("2d"), random = stream(7);
  g.fillStyle = g.strokeStyle = "#fff";
  const blob = (x, y, r) => { g.beginPath(); g.arc(x * size, y * size, r * size, 0, Math.PI * 2); g.fill(); };
  if (kind === "oak") {
    broadLeaves(g, size, random);
  } else if (kind === "cedar") {
    paintNeedles(g, size, random);
  } else if (kind === "pine") {
    // A pine tier side on: a point at the top, a toothed skirt at the bottom.
    g.beginPath(); g.moveTo(size * 0.5, size * 0.02);
    for (let i = 0; i <= 12; i++) {
      const x = 0.03 + 0.94 * (i / 12), tooth = i % 2 ? 0.84 : 0.97 - random() * 0.04;
      g.lineTo(size * x, size * tooth);
    }
    g.closePath(); g.fill();
    // The skirt's underside in shade, as the solid tiers' dark rim.
    g.globalCompositeOperation = "source-atop";
    g.fillStyle = "#b4b4b4";
    g.beginPath(); g.moveTo(0, size * 0.74);
    for (let i = 0; i <= 12; i++) g.lineTo(size * (0.03 + 0.94 * (i / 12)), size * (i % 2 ? 0.7 : 0.8));
    g.lineTo(size, size); g.lineTo(0, size); g.closePath(); g.fill();
    g.globalCompositeOperation = "source-over";
  } else {
    blob(0.5, 0.5, 0.3);
    for (let i = 0; i < 15; i++) {
      const a = (i / 15) * Math.PI * 2 + random() * 0.25, d = 0.3 + random() * 0.05;
      blob(0.5 + Math.cos(a) * d, 0.5 + Math.sin(a) * d, 0.08 + random() * 0.05);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.userData.shared = true;
  clumps.set(kind, texture);
  return texture;
}
