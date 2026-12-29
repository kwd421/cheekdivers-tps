import * as THREE from "three";
import { allowInstanceShader, supportsInstanceShader } from "../instance-shader.js";
import { shaderTime } from "../shader-basics.js";

// The crayon line of a character (a source material's `userData.lineLook =
// "crayon"`), the light way: no screen pass, no extra draw. The line is wax
// on paper (Rudolf & Mould 2005; the face test page's crayon66, user
// 2026-12-04: one paper texture, no noise): the paper is a height field read
// in screen space, and wax stays on the peaks higher than 1 - pressure (the
// picture is equalised, so pressure = the covered share). The band lies over
// the silhouette as crayon66's does, in two halves that meet there:
// - outside, the outline hull (outline.js, crayonShader), brown;
// - inside, the skin's own shader (crayonSkin) inks the pixels next to its
//   silhouette, so a bare speck there shows skin, not the background.
// Pressure is full at the silhouette and falls to both edges of the band, so
// the middle is whole and both edges break on the paper's tooth.
// How far a pixel is from a silhouette, on either: the silhouette is where
// the (smooth) normal turns edge-on to the view, and f = (n.v)^2 grows from 0
// there linearly in screen distance (a round section: f = 2 d / R), so
// d = f / |grad f| in pixels, whatever the curvature.
// The hull's width also wanders a little with the paper read on the model
// (its rest position: the lumps stay on the body as it moves).
// Line boil (the wobble of a line traced again for every drawing: mainly its
// PATH misses the last one by a little, premiumbeat.com "how to create line
// boil animations": 4 tracings at 8 a second; Squigglevision: 5): a few times
// a second the whole band moves out or in by up to CRAYON.boil[2] pixels, by
// a smooth amount along the body (the paper read between pixels on the model,
// from another place for each drawing). The hull grows by it and the skin's
// half shrinks by it. The tooth is read from another place too.
export const CRAYON = Object.freeze({
  width: 2.8, // the hull: of the plain line's width (1.6 px), at its mean
  inner: 3.2, // the skin's half, pixels (times the pixel ratio)
  wander: [0.9, 1.1], // of the hull's width, over the paper's lows and highs (wider pokes specks through the skin)
  lump: 0.02, // metres on the model per paper pixel (read between pixels: lumps this far apart)
  color: [98, 54, 50], // sRGB, Trickcal's line brown (Butter's eye line 97,57,52; the test page's pastel)
  pressure: [0.5, 0.8], // at the band's edges, in it
  // The skin's half only where (n.v)^2 is under this. 0.1 let a coarse mesh's normal crease just inside its
  // silhouette (f / |grad f| jumps there) read as a second edge: Uros's back hair drew a thin line parallel to
  // its outline with bare hair between (2026-12-18). 0.05: gone; the elves' inner half 2.4 % less ink.
  grazing: 0.05,
  edge: 2, // pixels (times the pixel ratio) from an edge to full pressure
  // A bare speck in the skin's half shows the surface at most this much lighter than the ink (linear luminance):
  // on a light surface (Uros's white hair, 0.65 over the ink at the median) the specks read as white holes, on
  // the elves' (0.13 at the median, 0.25 at the 90th centile) as a darker tooth. The elves' are kept as they are.
  speck: 0.2,
  paper: 0.9,
  // The band is this wide up to near[0] metres from the camera; farther, it thins as the body shrinks on
  // screen (1 / distance), not under near[1] of it (about the plain line's width). A fixed pixel width
  // covered a body 6 m and more away: its legs were all line (user's far enemies, 2026-12-12).
  near: [4, 0.36],
  boil: [8, 4, 1.6, 0.06], // line boil: drawings a second (0: still), drawings in the loop, pixels the line moves out or in (times the pixel ratio), metres on the model per paper pixel for that (the wobble's length) // screen pixels per paper pixel, times the pixel ratio
});
export const crayonColor = () => new THREE.Color().setRGB(CRAYON.color[0] / 255, CRAYON.color[1] / 255, CRAYON.color[2] / 255, THREE.SRGBColorSpace);
const uniforms = { crayonPaper: { value: null }, crayonOn: { value: 0 }, crayonScale: { value: new THREE.Vector2(1, 1) },
  crayonLump: { value: new THREE.Vector2(1, 1) }, crayonEdge: { value: CRAYON.edge }, crayonInner: { value: CRAYON.inner },
  crayonInk: { value: crayonColor() }, crayonBoil: { value: new THREE.Vector2() },
  crayonBoilLump: { value: new THREE.Vector2(1, 1) }, crayonBoilPx: { value: CRAYON.boil[2] } };
const paperSize = new THREE.Vector2(1024, 600);
// The paper height picture (the view loads it: engine code imports no assets).
export function setCrayonPaper(texture) {
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.NoColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.userData.shared = true;
  uniforms.crayonPaper.value = texture;
  const size = () => {
    if (!texture.image?.width) return;
    uniforms.crayonOn.value = 1;
    paperSize.set(texture.image.width, texture.image.height);
    uniforms.crayonLump.value.set(1 / (CRAYON.lump * paperSize.x), 1 / (CRAYON.lump * paperSize.y));
    uniforms.crayonBoilLump.value.set(1 / (CRAYON.boil[3] * paperSize.x), 1 / (CRAYON.boil[3] * paperSize.y));
  };
  size();
  return size; // call when the picture has loaded
}
export const isCrayon = (source) => source?.userData?.lineLook === "crayon";
// Each frame, with the outline's own uniforms.
export function crayonFrame(renderer) {
  const ratio = renderer.getPixelRatio();
  uniforms.crayonScale.value.copy(paperSize).multiplyScalar(CRAYON.paper * ratio);
  uniforms.crayonEdge.value = CRAYON.edge * ratio;
  uniforms.crayonInner.value = CRAYON.inner * ratio;
  uniforms.crayonBoilPx.value = CRAYON.boil[0] > 0 ? CRAYON.boil[2] * ratio : 0;
  // Where on the paper (in paper widths) this drawing reads: golden-ratio steps, far apart.
  const drawing = CRAYON.boil[0] > 0 ? Math.floor(shaderTime.value * CRAYON.boil[0]) % CRAYON.boil[1] : 0;
  uniforms.crayonBoil.value.set((drawing * 0.618034) % 1, (drawing * 0.754878) % 1);
}
// crayonShift( rest position ): pixels this drawing's line lies outside (+) or inside (-) its place.
const SHIFT = `uniform sampler2D crayonPaper;
uniform float crayonOn;
uniform vec2 crayonBoil;
uniform vec2 crayonBoilLump;
uniform float crayonBoilPx;
// A moving shoulder camera would slide screen-space paper across every
// strand of hair. Keep the ink tied to the bind pose in perspective.
float crayonShift( vec3 p ) {
  if ( !isOrthographic ) return 0.;
  return ( texture2D( crayonPaper, ( p.xy + p.z * vec2( .37, .71 ) ) * crayonBoilLump + crayonBoil ).r * 2. - 1. ) * crayonBoilPx * crayonOn;
}`;
const PARS = "uniform sampler2D crayonPaper;\nuniform float crayonOn;\nuniform float crayonEdge;\nuniform float crayonInner;\nuniform vec2 crayonScale;\nuniform vec2 crayonBoil;\nuniform vec3 crayonInk;";
// crayonFar( n, v ): pixels from the silhouette; crayonWax( d ): whether wax
// lies on this pixel, d pixels from the band's nearer edge (four paper
// readings on a 2x2 sub-grid, as the test page's wax(): specks stay,
// one-pixel stairs go).
// crayonThin( w ): the band's share of its full width at clip w (the view depth; 1 for an orthographic camera).
const THIN = `float crayonThin( float w ) { return clamp( ${CRAYON.near[0].toFixed(2)} * ( isOrthographic ? 1. : .62 ) / max( w, 1e-3 ), ${CRAYON.near[1].toFixed(3)}, isOrthographic ? 1. : .62 ); }`;
const WAX = `${THIN}
float crayonFar( vec3 n, vec3 v ) {
  float z = dot( normalize( n ), normalize( v ) ), f = z * z;
  return f / max( length( vec2( dFdx( f ), dFdy( f ) ) ), 1e-6 );
}
float crayonPaperCoverage( float d ) {
  if ( !isOrthographic ) return 1.;
  float press = mix( ${CRAYON.pressure[0].toFixed(3)}, ${CRAYON.pressure[1].toFixed(3)}, smoothstep( 0.0, crayonEdge * crayonThin( 1.0 / gl_FragCoord.w ), d ) ), wax = 0.0;
  for ( int j = 0; j < 2; j ++ ) for ( int i = 0; i < 2; i ++ ) {
    float h = texture2D( crayonPaper, ( gl_FragCoord.xy + ( vec2( float( i ), float( j ) ) - 0.5 ) * 0.9 ) / crayonScale + crayonBoil ).r;
    wax += smoothstep( 0.92 - press, 1.08 - press, h );
  }
  return wax * .25;
}
bool crayonWax( float d ) { return crayonPaperCoverage( d ) >= .5; }`;
// The outside half: lays the look on an outline material's shader (after outline.js's own edit).
export function crayonShader(shader) {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", `#include <common>\n${SHIFT}\n${THIN}\nuniform vec2 crayonLump;\nvarying vec3 crayonNormal;\nvarying vec3 crayonView;`)
    .replace("vec3 outlineNormal=outlineSmooth;", `float crayonWide=mix(1.,mix(${CRAYON.wander[0].toFixed(3)},${CRAYON.wander[1].toFixed(3)},texture2D(crayonPaper,(position.xy+position.z*vec2(.37,.71))*crayonLump).r),crayonOn)+crayonShift(position)/max(outlineWidth,1e-3);
vec3 outlineNormal=outlineSmooth;`)
    .replace("normalize(outlineDir)*outlineWidth*2.", "normalize(outlineDir)*outlineWidth*crayonWide*mix(1.,crayonThin(gl_Position.w),crayonOn)*2.")
    .replace("gl_Position.z+=outlineDepthBias", "crayonNormal=normalMatrix*outlineNormal;\ncrayonView=-mvPosition.xyz;\ngl_Position.z+=outlineDepthBias");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", `#include <common>\n${PARS}\nvarying vec3 crayonNormal;\nvarying vec3 crayonView;\n${WAX}`)
    .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>
  if ( crayonOn > 0.5 && ! crayonWax( crayonFar( crayonNormal, crayonView ) ) ) discard;`);
  if (!shader.vertexShader.includes("crayonWide*mix(") || !shader.vertexShader.includes("crayonNormal=") || !shader.fragmentShader.includes("crayonFar( crayonNormal"))
    console.error("outline-crayon: outline shader lines not found");
}
// The inside half: inks a lit surface's pixels within CRAYON.inner of its
// silhouette. shader: { vertexShader, fragmentShader, uniforms } (three's
// hook argument or a ShaderMaterial's own); at: where the lines go:
// { vertexTop, fragmentTop: a line to put the declarations after ("": the
// start), vertexAt: a line to put the boil's read after, fragmentAt: a line to
// put the ink before; normal, view: GLSL in one space (view: toward the eye);
// colour: the vec3 it paints; ink: what it paints with, in that colour's space
// (default the linear ink); shown: whether that space is the screen's (sRGB) rather than linear; rest: the
// vertex's rest position; scale: a float vertex attribute the band's width is times, as the hull's is
// (outline.js `outlineScale`, a rig's `ow`: where the hull draws no line, neither does this half) }.
export function crayonInside(shader, { vertexTop, vertexAt, fragmentTop, fragmentAt, normal, view, colour, ink = "crayonInk", shown = false, rest = "position", scale, tapered = false }) {
  const lum = (c) => shown ? `dot( pow( max( ${c}, 0.0 ), vec3( 2.2 ) ), vec3( .2126, .7152, .0722 ) )` : `dot( ${c}, vec3( .2126, .7152, .0722 ) )`;
  Object.assign(shader.uniforms, uniforms);
  const after = (text, line, add) => line ? text.split(line).join(`${line}\n${add}`) : `${add}\n${text}`;
  shader.vertexShader = after(after(shader.vertexShader, vertexTop, `${SHIFT}\nvarying float crayonMoved;\nvarying float crayonK;${scale ? `\nattribute float ${scale};` : ""}`),
    vertexAt, `crayonMoved = crayonShift( ${rest} );\ncrayonK = ${scale ?? "1.0"};`);
  shader.fragmentShader = after(shader.fragmentShader, fragmentTop, `${PARS}\nvarying float crayonMoved;\nvarying float crayonK;\n${WAX}`)
    .split(fragmentAt).join(`if ( crayonOn > 0.5 ) {
    // Only where the surface is nearly edge-on (f small): away from a
    // silhouette f / |grad f| is no distance (a crease's fast-turning normal
    // read as "near"), and a thin part (a finger) gets a thin band.
    float crayonZ = dot( normalize( ${normal} ), normalize( ${view} ) );
    float crayonAt = crayonFar( ${normal}, ${view} ); // outside the test below: a derivative under a per-pixel branch is undefined
    float crayonAngle = crayonZ * crayonZ;
    float crayonIn = crayonAngle < ${CRAYON.grazing.toFixed(3)} ? crayonAt : 1e6;
    float crayonReach = max( crayonInner - crayonMoved, 0.0 ) * crayonK * crayonThin( 1.0 / gl_FragCoord.w );
    if ( crayonIn < crayonReach ) {
      vec3 crayonOwn = ${ink};
      float crayonOver = ${lum(colour)} - ${lum("crayonOwn")};
      // A speck (no wax) no lighter than CRAYON.speck over the ink: toward the ink by the rest.
      vec3 crayonGrain = mix( crayonOwn, ${colour}, min( 1.0, ${CRAYON.speck.toFixed(3)} / max( crayonOver, 1e-4 ) ) );
      if ( ${tapered ? "true" : "!isOrthographic"} ) {
        // Retain the paper tooth on pale, tapered locks, but fade the
        // inner half across its last pixel. A binary cutoff along every
        // small crease of the bangs produced a second, broken dark line.
        float wax = crayonPaperCoverage( crayonReach - crayonIn );
        float taper = smoothstep( 0.0, 1.05, crayonReach - crayonIn )
          * ( 1.0 - smoothstep( .007, ${CRAYON.grazing.toFixed(3)}, crayonAngle ) );
        ${colour} = mix( ${colour}, mix( crayonGrain, crayonOwn, smoothstep( .28, .72, wax ) ), taper );
      } else {
        ${colour} = crayonWax( crayonReach - crayonIn ) ? crayonOwn : crayonGrain;
      }
    }
  }
  ${fragmentAt}`);
  if (!shader.fragmentShader.includes("crayonIn <") || !shader.vertexShader.includes("crayonMoved =")) console.error("outline-crayon: skin shader line not found");
}
// The same on a three material (MeshToonMaterial; wrap after niloToon).
export function crayonSkin(material) {
  const prior = material.onBeforeCompile, key = material.customProgramCacheKey.bind(material);
  // The edit below adds lines only: a material that batched before (instance-shader.js) still does.
  const batches = supportsInstanceShader(material);
  material.onBeforeCompile = (shader, renderer) => {
    prior.call(material, shader, renderer);
    crayonInside(shader, { vertexTop: "#include <common>", vertexAt: "#include <begin_vertex>", fragmentTop: "#include <common>",
      fragmentAt: "#include <opaque_fragment>", normal: "normal", view: "vViewPosition", colour: "outgoingLight" });
  };
  material.customProgramCacheKey = () => key() + "-crayonskin";
  if (batches) allowInstanceShader(material);
  return material;
}
