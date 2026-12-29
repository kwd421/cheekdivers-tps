import * as THREE from "three";
import { SHADER_BASICS } from "../../engine/render/shader-basics.js";
const clamp = (u) => Math.min(1, Math.max(0, u)), outCubic = (u) => 1 - (1 - u) ** 3;

//   as they go the ship is pushed out of the gate nose first as a fine
//     whitish lattice of dots (the silhouette still to come), soon tinged
//     with the hull's colour, filling in solid from the nose behind a field
//     of fine red glitter (the part being made), their edges ragged and
//     blotchy, not a straight sweep (HULL: one shader for all three, each
//     spot's turn its share of the length pushed about by noise; the PV
//     close up at 60 fps, user 2026-11-10);
//   its solid part flickers as the PV's escort does (FLICKER, read off
//     the PV at its 60 fps frame by frame: three bursts of colour, the
//     first changing colour through a blend, black for 6 frames between
//     them, bands light and dark across the hull on some holds, the last
//     dimming), in the PV's colours (COLOURS, sampled off its hulls);
//   then it stays black (its shadow, the PV's black hull) and the gate shuts.
// The ship: pushed out over its push time, the fill lagging by lag, held, then black for good.
export const SHIP = { start: -0.02, escort: 0.32, flagship: 0.55, lag: 0.12, hold: 0.3, opacity: 0.85, lattice: 0xece6ee, tinge: 0.6, tingeIn: 0.15 };
// The hull: its lattice's dots across its width, the glitter's run ahead of
// the fill (share of the length) and colour, how far noise pushes a spot's
// turn about (share of the length) and its blotches' sizes (per length, per width).
// (the glitter sampled off the PV, 2026-11-10: a muted rose, its brightest specks near white)
const HULL = { dots: 44, zone: 0.3, glitter: 0xd38a96, ragged: 0.28, blotch: [6, 3, 17, 8],
  // its faked glow (added over it, no scene light: user 2026-11-10): the haze, each speck's halo, the brightest's cross.
  haze: 0.45, halo: 1.4, cross: 1.2, speck: 1.3 };
// The flicker, in PV frames (60 fps; PV 1:59.95-2:00.68): each hold its
// frames, its colour (a, b, c a ship's own three of COLOURS; "ab" their
// blend; null black; a "dim" one darker) and its bands' shade; stretched
// over the ship's lit time, black for good after.
const FLICKER = {
  fps: 60, bands: 6, dim: 0.45,
  holds: [[4, "a", 0.15], [4, "b", 0], [2, "ab", 0.45], [6, "a", 0.15], [6, null, 0], [4, "a", 0.45], [2, "a", 0],
    [6, null, 0], [6, "c", 0.45], [4, "c dim", 0.2]],
};
// Pink, blue, teal (the PV's hulls, 2026-11-10).
const COLOURS = [0x9e3f7c, 0x4b669b, 0x1d7d8a];
const sortColours = () => Math.random() - 0.5;
const flickerTotal = FLICKER.holds.reduce((n, [frames]) => n + frames, 0);
const blend = new THREE.Color(), dim = new THREE.Color();
const reach = u => -HULL.ragged / 2 - HULL.zone * (1 - u) + u * (1 + HULL.ragged);
const HULL_FRAGMENT = `${SHADER_BASICS}
uniform sampler2D map;
uniform vec4 cell;
uniform vec3 colour, lattice, glitter;
uniform float aspect, out_, made, fill, solid, latticeAlpha, shade, bandOffset, tick, seed, glow;
varying vec2 vUv;
float h(vec2 p) { return reedHash(vec3(p, seed)); }
float vnoise(vec2 p) {
  vec2 i = floor(p), q = fract(p);
  q = q * q * (3.0 - 2.0 * q);
  return mix(mix(h(i), h(i + vec2(1, 0)), q.x), mix(h(i + vec2(0, 1)), h(i + 1.0), q.x), q.y);
}
void main() {
  float a = texture2D(map, vUv).a;
  if (a < 0.05) discard;
  float across = (vUv.x - cell.x) / (cell.z - cell.x), share = (cell.w - vUv.y) / (cell.w - cell.y);
  if (share > out_) discard; // still in the gate
  float n = 0.6 * vnoise(vec2(share * ${HULL.blotch[0]}.0, across * ${HULL.blotch[1]}.0)) + 0.4 * vnoise(vec2(share * ${HULL.blotch[2]}.0, across * ${HULL.blotch[3]}.0));
  float turn = share + (n - 0.5) * ${HULL.ragged};
  vec2 grid = vec2(across, share / aspect) * ${HULL.dots}.0;
  bool making = turn >= fill && turn < made;
  if (glow > 0.5 && !making) discard; // the glow pass lights only the part being made
  if (turn < fill) {
    float band = step(0.5, fract(share * ${FLICKER.bands}.0 + bandOffset));
    gl_FragColor = vec4(colour * (1.0 - shade * band), solid * a);
  } else if (making) {
    // A speck per cell, re-strewn each tick: round, a little off the cell's middle, its core near white.
    vec2 g = grid * ${HULL.speck}, c = floor(g), d = fract(g) - 0.5 - (vec2(h(c + tick + 0.3), h(c + tick + 0.7)) - 0.5) * 0.4;
    float s = h(c + tick), dense = 1.0 - (turn - fill) / max(0.001, made - fill), on = step(0.7 - 0.55 * dense, s), r = length(d);
    if (glow > 0.5) {
      // Faked light, added: a rose haze over the part being made, a halo round each speck, a cross on the brightest.
      float halo = on * exp(-r * r * 8.0), cross = on * step(0.93, s) * (exp(-abs(d.x) * 28.0 - abs(d.y) * 3.5) + exp(-abs(d.y) * 28.0 - abs(d.x) * 3.5));
      gl_FragColor = vec4(glitter * (${HULL.haze} * dense + ${HULL.halo} * halo) + vec3(1.0, 0.92, 0.95) * ${HULL.cross} * cross, a);
    } else {
      float core = 1.0 - smoothstep(0.0, 0.14, r);
      gl_FragColor = vec4(mix(glitter, vec3(1.0, 0.92, 0.94), max(step(0.8, s) * 0.7, core * 0.6)), on * smoothstep(0.42, 0.18, r) * a);
    }
  } else {
    vec2 q = abs(fract(grid) - 0.5);
    gl_FragColor = vec4(lattice, step(max(q.x, q.y), 0.28) * latticeAlpha * a);
  }
}`;
const HULL_VERTEX = `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
export class WarpHull {
  constructor(shadow) {
    this.shadow = shadow;
    this.order = COLOURS.map(hex => new THREE.Color(hex));
    this.flicker = FLICKER.holds.map(([frames, key, shade]) => {
      const [name, dark] = key?.split(" ") ?? [];
      return { frames, name, dark: Boolean(dark), shade };
    });
  }
  // The hull's: its lattice, red glitter and solid colour in one (HULL_FRAGMENT), on the atlas cell's outline.
  hullMaterial(texture, uv = [0, 0, 1, 1], aspect = 0.4) {
    const u = (value) => ({ value }), uniforms = {
      map: u(texture), cell: u(new THREE.Vector4(...uv)), colour: u(new THREE.Color()), lattice: u(new THREE.Color(SHIP.lattice)),
      glitter: u(new THREE.Color(HULL.glitter)), aspect: u(aspect), out_: u(0), made: u(0), fill: u(0), solid: u(0), latticeAlpha: u(0.85),
      shade: u(0), bandOffset: u(0), tick: u(0), seed: u(0), glow: u(0),
    };
    return new THREE.ShaderMaterial({ uniforms, vertexShader: HULL_VERTEX, fragmentShader: HULL_FRAGMENT, transparent: true, depthWrite: false, depthTest: false });
  }
  // Its glow pass: the same uniforms (one update drives both) bar its own glow flag, added.
  hullGlow(material) {
    return new THREE.ShaderMaterial({ uniforms: { ...material.uniforms, glow: { value: 1 } }, vertexShader: HULL_VERTEX, fragmentShader: HULL_FRAGMENT,
      transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending });
  }
  build(w, add, geometry, texture) {
    w.hull = add(geometry, this.hullMaterial(texture), 1);
    w.hullGlow = add(geometry, this.hullGlow(w.hull.material), 2);
    w.steps = this.flicker.map(() => ({ until: 0, colour: null, shade: 0 }));
  }
  reset(w, s, ship) {
    const L = s.size, hull = w.hull.material.uniforms, seconds = w.lit - SHIP.start;
    w.hull.geometry = w.hullGlow.geometry = s.shadow.geometry;
    w.hull.scale.set(L, 1, L);
    w.hullGlow.scale.copy(w.hull.scale);
    hull.cell.value.set(ship[1], ship[2], ship[3], ship[4]);
    hull.aspect.value = ship[5];
    hull.bandOffset.value = Math.random();
    hull.seed.value = Math.random() * 10;
    this.order[0].setHex(COLOURS[0]); this.order[1].setHex(COLOURS[1]); this.order[2].setHex(COLOURS[2]);
    this.order.sort(sortColours);
    const [a, b, c] = this.order;
    blend.copy(a).lerp(b, 0.5);
    let t = 0;
    for (let i = 0; i < w.steps.length; i++) {
      const step = w.steps[i], spec = this.flicker[i];
      t += (spec.frames / flickerTotal) * seconds;
      const color = spec.name === "a" ? a : spec.name === "b" ? b : spec.name === "c" ? c : spec.name === "ab" ? blend : null;
      step.until = t;
      step.colour = color ? dim.copy(color).multiplyScalar(spec.dark ? FLICKER.dim : 1).getHex() : null;
      step.shade = spec.shade;
    }
  }
  update(w, s, k, push) {
    const L = s.size, lit = w.lit;
    // The hull pushed out of the gate as a lattice, filling in solid behind its red glitter, ragged.
    const e = outCubic(clamp((k - SHIP.start) / push)), f = clamp((k - SHIP.start - SHIP.lag) / push), slide = (1 - e) * L;
    w.hull.visible = w.hullGlow.visible = k >= SHIP.start && k < lit;
    if (!w.hull.visible) return k >= lit ? 1 : 0;
    w.hull.position.set(s.x, 0.01, s.z + slide);
    w.hullGlow.position.copy(w.hull.position);
    let colour = null, shade = 0;
    for (const step of w.steps) if (k - SHIP.start < step.until) {
      colour = step.colour;
      shade = step.shade;
      break;
    }
    const hull = w.hull.material.uniforms;
    // Its fill runs from before the nose (the ragged edge comes in) to past the stern (the last glitter goes).
    hull.out_.value = e;
    hull.fill.value = reach(f);
    hull.made.value = reach(f) + HULL.zone;
    hull.tick.value = Math.floor(k * 30);
    hull.colour.value.setHex(colour ?? 0x000000);
    hull.solid.value = colour === null ? this.shadow : SHIP.opacity;
    hull.shade.value = colour === null ? 0 : shade;
    // The lattice white at first, soon taking on the hull's colour of the moment (the PV's does).
    hull.lattice.value.setHex(SHIP.lattice);
    if (colour !== null) hull.lattice.value.lerp(hull.colour.value, SHIP.tinge * clamp((k - SHIP.start) / SHIP.tingeIn));
    return 0;
  }
  warmMeshes(texture, flat) {
    return [new THREE.Mesh(flat, this.hullMaterial(texture)),
      new THREE.Mesh(flat, this.hullGlow(this.hullMaterial(texture)))];
  }
  dispose() {}
}
