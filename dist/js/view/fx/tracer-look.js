import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { canvasTexture } from "../../engine/world/materials.js";
import { allowInstanceShader } from "../../engine/render/instance-shader.js";

// How a game's drawn bullet is made easier to see (its ballistics `tracer`,
// rules/combat/ballistics.js), for view/combat/tracer-effects.js. A game
// without one keeps the plain streak: drawnLength long, drawnRadius wide, its
// candy's colour (user 2026-11-02: a streak, no glow).
//   seconds, maxLength: drawn as long as the way it flew this frame (never
//     under speed x `seconds`; at least drawnLength, at
//     most maxLength m), so that the streaks of one frame and the next join
//     (a round at 900 m/s moves 15 m a frame at 60 fps, 30 m at 30 fps; a
//     1.6 m dash was seen two or three times over 40 m). `seconds` keeps the
//     streak as long at a higher frame rate. maxLength: the longest drawn
//     (a frame's time is capped too, engine/core/sim-clock.js); streaks
//     under it join.
//     Its last frame is drawn too, up to where it stopped (tracer-effects.js
//     `held`): at 900 m/s a target 15 m off is reached in the first frame it
//     moves, and the round was never seen.
//   pixels: never narrower on the screen than this, px of the frame drawn
//     into (drawn only: the bullet still hits as hitRadius). Widened per
//     vertex by its own depth, so a streak flying away keeps the width all
//     along, and the taper stays.
//   white: share of white mixed into its colour; head: share of white at its
//     nose, fading out toward the middle.
//   glow: a soft halo round it, this many times its width (0 or none: no
//     halo), glowAlpha its opacity at the core's edge. One mesh: the halo is
//     the outer part of the same streak, drawn wider (no draw added).
//   fade: duration of the last streak's afterglow, seconds.
//   shells: preload shaped rounds. The ordinary tracer remains unchanged.

// Length of the drawn streak of a projectile (its speed, m/s: the event's;
// none, as the sky shot's round: drawnLength); moved: m it flew this frame.
export function tracerLength(size, projectile, moved = 0) {
  const look = size.tracer, speed = projectile.speed;
  const length = look?.seconds && speed > 0
    ? Math.min(look.maxLength ?? Infinity, Math.max(size.drawnLength, Math.max(speed * look.seconds, moved)))
    : size.drawnLength;
  return Math.min(length, projectile.travelled);
}
// The halo's width over the core's (1: no halo).
export const tracerSpread = size => Math.max(1, size.tracer?.glow || 1);
const shaded = look => Boolean(look && (look.pixels || look.white || look.head || look.glow > 1));

const VERTEX_HEAD = /* glsl */ `
uniform float tracerPixel;
uniform float tracerSpread;
varying float vTracerAlong;
varying float vTracerFacing;
`;
const VERTEX_WIDEN = /* glsl */ `
#include <begin_vertex>
vTracerAlong = position.y + 0.5;
{
  float depth = -(modelViewMatrix * vec4(0.0, position.y, 0.0, 1.0)).z;
  float core = length(modelMatrix[0].xyz) / tracerSpread;
  float perPixel = tracerPixel * max(.01, depth) / (projectionMatrix[1][1] * core);
  // A close pass by the lens must not turn into a full-screen bloom.
  float width = max(1.0, perPixel);
  if (tracerSpread > 1.0 && tracerPixel > 0.0) width = min(width, 3.0 * perPixel);
  transformed.xz *= width;
}
`;
// How far across the streak a point is seen (cos of its angle round the
// axis, from the eye's side): 1 on the axis, 0 at the outline.
const VERTEX_FACING = /* glsl */ `
#include <project_vertex>
{
  vec3 axis = normalize((modelViewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  vec3 eye = normalize(-mvPosition.xyz), across = normalMatrix * normal;
  eye -= dot(eye, axis) * axis; across -= dot(across, axis) * axis;
  vTracerFacing = dot(eye, eye) < 1e-8 || dot(across, across) < 1e-8
    ? 1.0 : abs(dot(normalize(eye), normalize(across)));
}
`;
const FRAGMENT_HEAD = /* glsl */ `
uniform float tracerSpread;
uniform float tracerWhite;
uniform float tracerHead;
uniform float tracerGlowAlpha;
uniform float tracerPitch;
varying float vTracerAlong;
varying float vTracerFacing;
`;
const FRAGMENT_COLOR = /* glsl */ `
#include <color_fragment>
{
  float across = sqrt(max(0.0, 1.0 - vTracerFacing * vTracerFacing)) * tracerSpread;
  float white = clamp(tracerWhite + tracerHead * smoothstep(0.55, 0.95, vTracerAlong), 0.0, 1.0);
  // Keep the halo behind the actual pitched sweet at the leading end.
  across /= 1.0 + tracerPitch * .86 * smoothstep(.80, .90, vTracerAlong);
  vec3 core = mix(diffuseColor.rgb, vec3(1.0), white);
  if (tracerSpread > 1.0) {
    float edge = smoothstep(0.85, 1.05, across), halo = 1.0 - smoothstep(1.0, tracerSpread, across);
    float heat = smoothstep(0.18, 0.88, vTracerAlong);
    vec3 rim = mix(diffuseColor.rgb, core, 0.14 * heat);
    diffuseColor.rgb = mix(core * (1.35 + heat * 2.4), rim * 2.35, edge);
    diffuseColor.a *= mix(1.0, tracerGlowAlpha * halo * halo, edge)
      * smoothstep(0.0, mix(.43, .09, tracerPitch), vTracerAlong) * (0.67 + 0.33 * heat);
  } else diffuseColor.rgb = core;
}
`;

// The materials of one game's tracers: their shared uniforms and the frame
// size they widen by (set as each is drawn).
export class TracerLook {
  constructor(size) {
    const look = size.tracer;
    this.shaded = shaded(look);
    this.spread = tracerSpread(size);
    this.pixels = look?.pixels ?? 0;
    this.holds = Boolean(look?.seconds);
    this.uniforms = {
      tracerPixel: { value: 0 }, tracerPitch: { value: 0 }, tracerSpread: { value: this.spread },
      tracerWhite: { value: look?.white ?? 0 }, tracerHead: { value: look?.head ?? 0 },
      tracerGlowAlpha: { value: look?.glowAlpha ?? 0.35 },
    };
  }
  // A unit streak along +y, nose (+y) round and full width, tail `tail` wide.
  geometry(tail) {
    return new THREE.LatheGeometry([new THREE.Vector2(0, -0.5), new THREE.Vector2(tail, -0.5),
      ...Array.from({ length: 7 }, (_, i) => {
        const a = (i / 6) * Math.PI / 2;
        return new THREE.Vector2(Math.cos(a), 0.44 + 0.06 * Math.sin(a));
      })], this.spread > 1 ? 16 : 10);
  }
  material(color) {
    const material = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 1, depthWrite: false });
    if (!this.shaded) return material;
    const { uniforms } = this;
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = VERTEX_HEAD + shader.vertexShader
        .replace("#include <begin_vertex>", VERTEX_WIDEN).replace("#include <project_vertex>", VERTEX_FACING);
      shader.fragmentShader = FRAGMENT_HEAD + shader.fragmentShader.replace("#include <color_fragment>", FRAGMENT_COLOR);
    };
    material.customProgramCacheKey = () => "tracer-look";
    return material;
  }
  // The mesh's hook: px of the frame it is drawn into, for its width.
  watch(mesh) {
    if (!this.shaded) return;
    const pixel = this.uniforms.tracerPixel, pixels = this.pixels;
    mesh.onBeforeRender = renderer => {
      const target = renderer.getRenderTarget();
      const profile = mesh.userData?.streak;
      this.uniforms.tracerPitch.value = profile?.pitch ?? 0;
      pixel.value = (profile?.pixels ?? pixels) / (target ? target.height : renderer.getContext().drawingBufferHeight);
    };
  }
}

// Shaped rounds run down the same +Y axis as a streak. The rear is at
// zero and the tip is at length. Build in +Z so the face can use XY.
function turned(rings, sides) {
  return new THREE.LatheGeometry(rings.map(([r,z]) => new THREE.Vector2(r,z)),sides).rotateX(Math.PI/2);
}

// Worn-down wax and plain paper. Brown swatches from Basic Pastel in
// https://www.prydwen.gg/trickcal/guides/game-modes .
function stubCrayon() {
  const length = .43;
  const geometry = turned([[0,0],[.115,0],[.128,.016],[.128,.293],[.115,.312],
    [.095,.312],[.095,.389],[.069,.424],[.044,length],[0,length]],10);
  const { position, uv } = geometry.attributes;
  for (let i=0; i<position.count; i++) uv.setY(i,position.getZ(i)/length);
  const map = canvasTexture(64,128,(ctx,w) => {
    const band = (y,h,color) => { ctx.fillStyle=color; ctx.fillRect(0,y,w,h); };
    band(0,9,"#e5c398");
    band(9,24,"#ba955f");
    band(33,5,"#614117");
    band(38,9,"#a37a46");
    band(47,4,"#614117");
    band(51,55,"#ddc693");
    band(106,4,"#614117");
    band(110,8,"#ad7e51");
    band(118,10,"#5f4515");
  });
  return { geometry, map, length, flameRadius:.102 };
}

// Redraw the uploaded shell's face on the curved nose. Its cheeks project
// beyond the casing. The other strips paint the cheeks and riveted band.
function shellPaint(ctx) {
  const ink = "#60222a";
  ctx.fillStyle = "#cfc2c2";
  ctx.fillRect(0,0,256,256);
  ctx.lineWidth=7; ctx.strokeStyle=ink; ctx.lineJoin="round"; ctx.lineCap="round";
  ctx.fillStyle="#f4f085";
  ctx.fillRect(0,0,256,34); ctx.strokeRect(-8,-10,272,44);
  ctx.fillStyle="#ffffff";
  ctx.beginPath(); ctx.ellipse(169,47,40,12,.31,0,Math.PI*2); ctx.fill();
  ctx.save();
  ctx.translate(76,69); ctx.rotate(.35);
  ctx.fillStyle="#96f2f9"; ctx.strokeStyle="#71aac7"; ctx.lineWidth=5;
  ctx.beginPath(); ctx.roundRect(-28,-18,56,36,6); ctx.fill(); ctx.stroke();
  ctx.fillStyle=ink;
  for (const x of [-12,12]) ctx.fillRect(x-3,-7,6,10);
  ctx.fillRect(-5,4,10,5);
  ctx.restore();
  ctx.fillStyle="#ffffff";
  for (const s of [-1,1]) {
    ctx.beginPath(); ctx.moveTo(128+s*18,132); ctx.lineTo(128+s*92,107);
    ctx.bezierCurveTo(128+s*91,161,128+s*41,174,128+s*18,132);
    ctx.fill(); ctx.stroke();
  }
  ctx.beginPath(); ctx.moveTo(101,172);
  ctx.quadraticCurveTo(112,187,128,174); ctx.quadraticCurveTo(142,187,155,172);
  ctx.stroke();
  ctx.fillStyle="#ffadad"; ctx.fillRect(256,0,64,256);
  ctx.fillStyle="#de5f6f";
  for (const [x,y] of [[279,93],[293,113],[286,157]]) {
    ctx.beginPath(); ctx.ellipse(x,y,2.5,10,0,0,Math.PI*2); ctx.fill();
  }
  ctx.fillStyle=ink; ctx.fillRect(320,0,64,256);
  ctx.fillStyle="#857f7f"; ctx.fillRect(331,0,42,256);
  ctx.fillStyle="#f4f085"; ctx.fillRect(325,0,4,256); ctx.fillRect(375,0,4,256);
  for (let y=16; y<256; y+=32) {
    ctx.fillStyle=ink; ctx.fillRect(346,y-5,12,10);
    ctx.fillStyle="#cfc2c2"; ctx.fillRect(349,y-3,6,6);
  }
}

function cannaShell() {
  const length = .42, map = canvasTexture(384,256,shellPaint);
  const dome = turned([[0,0],[.091,.009],[.145,.037],[.177,.085],[.186,.146],
    [.186,.199],[.184,.26],[.173,.324],[.138,.38],[.072,.412],[0,length]],18);
  const { position, uv } = dome.attributes;
  for (let i=0; i<position.count; i++) {
    const back = position.getZ(i)<.2;
    uv.setXY(i,back ? (128-position.getX(i)*641)/384 : .33,back ? .5+position.getY(i)*2.5 : .65);
  }
  const band = turned([[.181,.189],[.194,.195],[.194,.296],[.172,.307]],16);
  const belt = band.attributes;
  for (let i=0; i<belt.position.count; i++)
    belt.uv.setXY(i,(322+(belt.position.getZ(i)-.189)*503)/384,belt.uv.getX(i));
  const pieces=[dome,band];
  for (const s of [-1,1]) {
    const cheek = new THREE.SphereGeometry(1,10,6), { position, uv } = cheek.attributes;
    for (let i=0; i<position.count; i++)
      uv.setXY(i,(288+position.getX(i)*s*29)/384,.5+position.getY(i)*.48);
    pieces.push(cheek.scale(.084,.063,.079).translate(.143*s,-.078,.082));
  }
  // Turn the painted cap and cheeks together. The nose leads in +Z,
  // with the bandage still on the viewer's left from the target.
  const geometry=mergeGeometries(pieces).rotateY(Math.PI).translate(0,0,length);
  for (const piece of pieces) piece.dispose();
  return { geometry, map, length, flameRadius:.133 };
}

// A short central tongue and four smaller tips around its flared base.
// Negative U marks the flame, V runs from its orange rim to a lemon core.
// Merge it into the round so the same instance draws both in one pass.
function rocketFlame(radius) {
  const flame = turned([[0,-2.12],[.43,-1.41],[.61,-.96],[.88,-.84],[1,-.52],[.53,.07],[0,.28]],12);
  const { position, uv } = flame.attributes;
  for (let i=0; i<position.count; i++) {
    const tongue = Math.max(0,Math.cos(uv.getX(i)*Math.PI*8));
    if (uv.getY(i)===.5) position.setZ(i,-.84-.65*tongue);
    const r2 = position.getX(i)**2 + position.getY(i)**2;
    uv.setXY(i,-1,1-.85*r2*r2);
  }
  return flame.scale(radius,radius,radius);
}

export function shellLooks(burn) {
  const looks = { stubCrayon:stubCrayon(), cannaShell:cannaShell() };
  for (const shape of Object.values(looks)) {
    const pieces = [shape.geometry,rocketFlame(shape.flameRadius)];
    shape.geometry = mergeGeometries(pieces).rotateX(-Math.PI/2);
    for (const piece of pieces) piece.dispose();
    shape.body = new THREE.MeshLambertMaterial({ map:shape.map });
    shape.body.onBeforeCompile = shader => {
      shader.uniforms.shellBurn = burn;
      shader.vertexShader = "uniform float shellBurn;\n" + shader.vertexShader.replace("#include <begin_vertex>", `
        #include <begin_vertex>
        if (uv.x < 0.) transformed.y *= shellBurn;
      `);
      shader.fragmentShader = shader.fragmentShader.replace("#include <opaque_fragment>", `
        if (vMapUv.x < 0.) outgoingLight = mix(vec3(1.,.22,.015),vec3(1.,.95,.31),vMapUv.y);
        #include <opaque_fragment>
      `);
    };
    shape.body.customProgramCacheKey = () => "rocket-flame";
    allowInstanceShader(shape.body);
  }
  return looks;
}
