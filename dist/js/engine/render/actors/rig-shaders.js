// The toon shaders of a rig actor (rig-actor.js): the look of the Uros demo
// (REEDLINE-작업파일/models/uros/hair-new/demo-u2/demo_fs.html), same colours
// and steps, kept as it was drawn there. Differences from the demo, all about
// being a node of the game's scene: normals are turned by the model matrix
// (the actor stands and turns in the world; its light `L`, a world direction,
// is its own one turned with it: rig-actor.js), the vertices are placed by the
// part's `pars` (stand / placed / turned: by its bones, or where they are,
// rig-skinning.js), she stands in the world's shadows but not her own, the face
// takes its light as every face does (face-light.js), and the scene's light
// colour and fog lie over it (rig-look.js).
import * as THREE from "three";
import { LOOK_VERTEX_VARYING, LOOK_FRAGMENT, RIG_LOOK } from "./rig-look.js";
import { FACE_LIT, FACE_OPEN_LIVE, FACE_OPEN_LIVE_FRAGMENT, TO_SUN, faceOpenUniforms } from "./face-light.js";
import { crayonInside } from "./outline-crayon.js";
const PROJECT = "gl_Position=projectionMatrix*mvPosition;";
const SCREEN = "vec4 mvPosition=modelViewMatrix*vec4(p,1.);\n#include <fog_vertex>\n" + PROJECT;
// The sun's shadow map (the first light that has one; a scene without one: all open), read per pixel: `sunOpen()`, 1 in the sun.
// Read past the wearer, as her face is (face-light.js wornOpen): what lies on her own way to the sun (her hair, her
// clothes, what she holds) shades nothing of her; the world's casters do. Her own still cast on the ground.
// The material has `lights: true`, `fog: true` and three's light and fog uniforms (rig-actor.js).
const SUNLIT = "#if defined(USE_SHADOWMAP)&&NUM_DIR_LIGHT_SHADOWS>0\n";
const shadowVertex = (shader) => "\n#include <common>\n#include <shadowmap_pars_vertex>\n" + shader;
// Every surface's fragment begins so: the scene's lights and shadow map, the look (rig-look.js), the sun's reach.
const HEAD_FRAGMENT = "\n#include <common>\n#include <packing>\n#include <lights_pars_begin>\n#include <shadowmap_pars_fragment>\n" + LOOK_FRAGMENT +
  "\n" + FACE_OPEN_LIVE_FRAGMENT + "\nfloat sunOpen(){\n" + SUNLIT +
  "if(receiveShadow)rigSun=mix(1.,wornOpen(W," + TO_SUN + "),directionalLightShadows[0].shadowIntensity);\n#endif\nreturn rigSun;}";
const MAIN_VERTEX = LOOK_VERTEX_VARYING + "varying vec3 N;varying vec2 U;void main(){stand();vec3 at=placed(position,normal),p=at;N=mat3(modelMatrix)*normalize(turned(normal));U=uv;W=(modelMatrix*vec4(p,1.)).xyz;" + SCREEN + "}";
const HAIR_VERTEX = LOOK_VERTEX_VARYING + "attribute vec3 hp,hn;attribute float inn;varying float Q;varying vec3 N,H,M;void main(){stand();vec3 at=placed(position,normal),p=at;Q=inn;N=mat3(modelMatrix)*normalize(turned(normal));H=hp;M=hn;W=(modelMatrix*vec4(p,1.)).xyz;" + SCREEN + "}";
// Light or dark: `d`, one step from the normal and the light, dark in the scene's shade.
const STEP = "float d=smoothstep(.02,.1,dot(n,L)*.5+.28)*sunOpen();";
const FACE_STEP = "float d=mix(.6,1.,faceLit(normalize(F),L,vec3(0.,1.,0.)))*(receiveShadow?O:1.);";
// The face (the rig file's `face`, a mesh's `lit: "face"`; "none": a picture that takes no shade) is lit and shaded by face-light.js: its
// normal is a smooth head's round its middle, and the world's shade on it is one value (`O`), none from her own hair, arms or clothes.
const FACE_VERTEX = "\n#include <common>\n#include <shadowmap_pars_vertex>\n" + FACE_OPEN_LIVE + "\nuniform vec4 faceAt;uniform float faceY;varying vec3 F;varying float O;" +
  MAIN_VERTEX.replace("U=uv;", "U=uv;vec2 f=(position.xz-faceAt.xy)/(faceAt.zw*faceAt.zw);F=mat3(modelMatrix)*vec3(f.x,0.,f.y);O=1.;\n" + SUNLIT +
    "O=mix(1.,faceOpen((modelMatrix*vec4(faceAt.x,faceY,faceAt.y,1.)).xyz," + TO_SUN + "),directionalLightShadows[0].shadowIntensity);\n#endif\n");
const n3 = (c) => c.map(x => x.toFixed(3)).join(",");

// Moved along the eye's own sight line (the picture stays, only what covers what changes) by `metres`, a GLSL length in rig metres.
const alongSight = (shader, metres, head = "") => ({ ...shader, vertexShader: head + shader.vertexShader.replace(PROJECT,
  `mvPosition.xyz*=1.+(${metres})*length(modelMatrix[0].xyz)/length(mvPosition.xyz);${PROJECT}`) });
// Farther: cloth under another layer never shows through it. Its line stays where the cloth lies on the floor.
export const drawnBehind = (shader, metres) => alongSight(shader, metres.toFixed(4));
// A line's own move (outline.js `userData.lineSight`, over the placed vertex `at`): a cloth's under layer is farther
// only above the floor, so its line stays where the cloth lies on the floor.
export const lineBehind = (metres) => `${metres.toFixed(4)}*smoothstep(-.46,-.42,at.y)`;
// Nearer: seen through what is less than `metres` in front of it.
export const drawnThrough = (shader, metres) => alongSight(shader, (-metres).toFixed(4));
// Lift only the near fringe in depth (12 cm in rig space), with the
// front-facing weight shared by brows and lashes. Keep depth testing.
export function fringeMaterial(mat, fringe, opacity) {
  const gm = mat.clone();
  Object.assign(gm.uniforms, mat.uniforms); // clone() copied them: link them again
  gm.uniforms.fringe = fringe;
  gm.fragmentShader = "uniform float fringe;\n" + mat.fragmentShader.replace(/(gl_FragColor=vec4\(.*?),(ac|al|1\.)\)/g, `$1,($2)*fringe*${opacity.toFixed(2)})`); // faint, flat parts too
  Object.assign(gm, { alphaToCoverage: false, transparent: true, depthWrite: false, vertexShader: drawnThrough(mat, .12).vertexShader });
  return gm;
}

// Nearer by the uniform `nearer` (0..1, how far the eye is behind her): long hair over the clothes it lies on.
// over: { by: metres, from, full: heights where it starts and is whole, line: how much less its outline is moved }. By height, not by place along the hair:
// layers at one height move alike, so an inner one never comes out through the outer.
export const overSight = ({ by, from, full }) => `-nearer*${by.toFixed(4)}*(1.-smoothstep(${full.toFixed(3)},${from.toFixed(3)},at.y))`;
export const drawnOver = (shader, over) => alongSight(shader, overSight(over), "uniform float nearer;");
// The surface of a mesh `m` of the rig file (flags tex, alpha, flat, acut, k, part, hp, col, lit) with its `pars` (rig-skinning.js).
// A costume can opt into a second, continuous response to the scene sun.
// The rig's cel step and its shadow test are unchanged. Modulate only the
// painted fabric and warm embroidery, upstream of the shared grade and fog.
// Work in the rig's display colours, as the base layer and crayon ink do.
const BROCADE = `
  #if NUM_DIR_LIGHTS > 0
  if (rigHighlights > 0.) {
    vec3 V = normalize(cameraPosition - W);
    vec3 S = inverseTransformDirection(directionalLights[0].direction, viewMatrix);
    float wrap = smoothstep(-.53, .8, dot(n, S));
    vec3 halfDir = S + V;
    halfDir *= inversesqrt(max(dot(halfDir, halfDir), .001));
    float edge = 1. - clamp(dot(V,n),0.,1.);
    float spec = max(dot(n,halfDir),0.);
    float fold = smoothstep(.56,.99,spec);
    float silk = .42 * fold + .78 * edge*edge;
    // Reddish dye, neutral cloth and brown ink stay matte. Only the
    // warm thread in the texture gets a short, bright highlight.
    float trim = smoothstep(.035,.145,c.g-c.b) * smoothstep(.28,.61,c.g)
      * smoothstep(.018,.118,c.r-c.b);
    float thread = smoothstep(.76,.93,spec) * (.34 + .66 * smoothstep(.89,.995,spec));
    float sun = rigSun * wrap;
    vec3 woven = c * mix(vec3(.80,.86,.97),vec3(1.,.97,.94),sun);
    woven += (.21 * silk * (.3 + .70*sun)) * mix(c,vec3(1.),.43);
    woven += trim * sun * (.55*thread + .18*edge) * vec3(1.,.90,.62);
    if (animeRealism) {
      // Broad sky sheen on fabric, a shorter reflected sun on the thread.
      // The weave follows the sleeve UV and vanishes below two pixels.
      vec2 weave = U * 252.;
      vec2 detail = 1. - smoothstep(vec2(.13),vec2(.5),fwidth(weave));
      float yarn = dot(detail, cos(6.283185 * weave)) * .013;
      vec3 cloth = c * mix(vec3(.83,.90,.99), vec3(1.03,.99,.97), sun);
      cloth *= 1. + yarn + .065 * fold;
      cloth += (.062 * edge * edge + .04 * silk * sun) * mix(c, vec3(1.), .57);
      cloth += trim * sun * (.24*thread + .34*smoothstep(.95,.997,spec)) * vec3(1.,.90,.62);
      woven = cloth;
    }
    c = mix(c, woven, rigHighlights*sceneK);
  }
  #endif
`;

// Broad, broken bands across the existing locks. Evaluate them from the
// deformed normal, not screen space, so they turn with the head.
const PEARL = `
  #if NUM_DIR_LIGHTS > 0
  if (rigHighlights > 0. && Q < .75) {
    vec3 V = normalize(cameraPosition-W);
    vec3 S = inverseTransformDirection(directionalLights[0].direction, viewMatrix);
    float lit = smoothstep(-.44,.66,dot(n,S)) * exposure;
    float rim = 1. - clamp(abs(dot(n,V)),0.,1.);
    float strand = dot(n, V + S*.37) * .052;
    // A second, narrow accent breaks with each lock, anchored to the
    // painted strand coordinates so highlights stay stable as it swings.
    float locks = sin(H.x*82. + H.z*59. + H.y*8.);
    float band = abs(n.y - .29 + .083*V.y - strand + locks*.047);
    float shine = (1.-smoothstep(.023,.139,band)) * (.42+.58*lit);
    vec3 pearl = c * mix(vec3(.88,.895,.92),vec3(.99,.974,.96),lit);
    float fleck = smoothstep(.18,.56,locks) * (1.-smoothstep(.012,.042,abs(band-.10)));
    pearl += (.123*shine + .093*fleck)*vec3(.97,.981,1.)*smoothstep(.1,.22,H.y);
    pearl += (.24*rim*rim*lit) * vec3(1.,.992,.95);
    if (animeRealism) {
      // Anchor the comb and the overlap shadow to the locks, including
      // the long skirt of hair below the nape. The sheen follows the eye.
      float crown = smoothstep(-.18, .39, H.y);
      float under = 1. - smoothstep(.02,.39,abs(H.y+.19+.046*locks));
      float sky = smoothstep(-.32,.68,n.y);
      float comb = smoothstep(.51,.99,locks)*(.4+.6*sky);
      float ribbon = abs(H.y-.18-.065*V.y+.058*H.x*H.x+.013*locks+.08*strand);
      float silk = (1.-smoothstep(.013,.061,ribbon))*(.35+.65*comb);
      vec3 shade = mix(vec3(.91,.925,.96),vec3(.993,1.002,1.033),sky);
      vec3 day = mix(vec3(.885,.921,.997),vec3(1.026,1.009,.99),crown);
      pearl = c * mix(shade, day, lit) * (1.-.066*under-.028*comb);
      pearl += (.105*shine+.068*fleck)*crown + silk*vec3(.115,.119,.107);
      pearl += (.178 * rim * rim) * (.39 + .61 * lit) * vec3(1.,.974,.926);
    }
    c = mix(c, pearl, sceneK*rigHighlights);
  }
  #endif
`;

export function layeredSurface(m, shade) {
  const shader = surfaceShader(m, shade);
  return m.underWhole ? drawnBehind(shader, m.under) : m.over ? drawnOver(shader, m.over) : shader;
}

// Palette rigs and skinned GLBs share the same surface, grade, shadows and
// crayon line. Only their vertex placement and the source of their UVs vary.
export function rigMaterial(m, texture, shared, lineLook, shade) {
  const lined = !m.open && !m.alpha && !m.flat && !m.two;
  const mat = new THREE.ShaderMaterial({ ...layeredSurface(m, shade), lights: true, fog: true,
    side: m.tex ? THREE.DoubleSide : THREE.FrontSide, alphaToCoverage: Boolean(m.acut),
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.lights), ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      receiveShadow: { value: true }, ...faceOpenUniforms, ...RIG_LOOK.uniforms, t: { value: texture }, ...shared } });
  if (!m.tex || m.flat || m.alpha || m.lit) mat.uniforms.rigHighlights = { value: 0 };
  mat.userData.rigLine = lined;
  mat.userData.rigSurface = true;
  if (lined && lineLook) mat.userData.lineLook = lineLook;
  if (lined && lineLook === "crayon") crayonInside(mat, { vertexTop: "", vertexAt: "void main(){", fragmentTop: "",
    tapered: Boolean(m.hp),
    fragmentAt: "gl_FragColor=vec4(lookC(c,n),", normal: "N", view: "(cameraPosition-W)", colour: "c",
    ink: "linearToOutputTexel(vec4(crayonInk,1.)).rgb", shown: true, scale: m.hp || m.ow ? "outlineScale" : undefined });
  if (m.alpha) { mat.transparent = true; mat.depthWrite = false; mat.side = THREE.FrontSide; }
  if (m.two || m.flat) mat.side = THREE.DoubleSide;
  return mat;
}

// The same three.js palette used by the shadow and outline passes. Keep
// the morphed point and its frame in mesh space until the common vertex.
const SKIN = `
#include <morphtarget_pars_vertex>
#include <skinning_pars_vertex>
#ifdef REED_RIG
  attribute vec4 reedInstanceLook;
  varying vec4 flashAt;
#endif
#ifdef REED_EYES
  attribute vec2 reedEyes;
  varying vec2 dizzy;
#endif
mat4 rigWorld;
vec3 rigPoint,rigNormal;
void stand(){
  rigWorld=modelMatrix;
  #ifdef REED_RIG
    rigWorld*=instanceMatrix;
    flashAt=reedInstanceLook;
  #endif
  #ifdef REED_EYES
    dizzy=reedEyes;
  #endif
  #include <morphinstance_vertex>
  #include <skinbase_vertex>
  #include <beginnormal_vertex>
  #include <morphnormal_vertex>
  #include <skinnormal_vertex>
  #include <begin_vertex>
  #include <morphtarget_vertex>
  #include <skinning_vertex>
  rigPoint=transformed;rigNormal=objectNormal;
}
vec3 placed(vec3 p,vec3 n){return rigPoint;}
vec3 turned(vec3 n){return rigNormal;}
`;
export function skinnedRigMaterial(source, face, light) {
  const spec = source.userData.rigSurface;
  if (!spec) throw new Error(`${source.name}: missing rig surface`);
  const map = source.map;
  if (map) { map.colorSpace = THREE.NoColorSpace; map.userData.shared = true; }
  const m = { ...spec, pars: SKIN, gltf: true, tex: !!map, alpha: source.transparent,
    opacity: source.opacity, col: source.color.clone().convertLinearToSRGB().toArray() };
  return rigMaterial(m, map, { L: { value: new THREE.Vector3(...light).normalize() },
    faceAt: { value: new THREE.Vector4(...face.at, ...face.r) }, faceY: { value: face.y },
    flashAt: { value: new THREE.Vector4(0,0,0,0) }, dizzy: { value: new THREE.Vector2() } }, "crayon");
}

// The pupil stays inside its painted iris. The spiral narrows towards its
// centre. The ink and white are sampled from R41's lip and teeth swatches.
const DIZZY = `
  if(dizzy.x > 0.) {
    vec2 q=rigIris;
    float r=length(q), aa=max(fwidth(r),.003);
    float twist=atan(q.y,q.x+.00001)-r*14.2+dizzy.y;
    float stroke=smoothstep(-.25-aa,.32+aa,cos(twist));
    vec3 ink=mix(vec3(64.,21.,32.),vec3(255.,246.,230.),stroke*smoothstep(.03,.14,r))/255.;
    float mask=(1.-smoothstep(.79-aa,.89+aa,r))*dizzy.x*(1.-smoothstep(.18,.44,aa));
    c=mix(c,ink,mask);
  }
`;

export function surfaceShader(m, shade) {
  const X = Boolean(m.tex), face = m.lit === "face";
  if (m.hp) return { vertexShader: m.pars + shadowVertex(HAIR_VERTEX), fragmentShader: HEAD_FRAGMENT + hairFragment(m).replace(/gl_FragColor=vec4\(c,/g, "gl_FragColor=vec4(lookC(c,n),") };
  let f = HEAD_FRAGMENT + (face ? "\n" + FACE_LIT + "\nvarying vec3 F;varying float O;" : "") + "uniform sampler2D t;uniform vec3 L;varying vec3 N;varying vec2 U;void main(){vec3 n=normalize(N);";
  if (X) {
    f += "if(!gl_FrontFacing)n=-n;vec3 c=texture2D(t,U).rgb;";
    if (!(m.alpha || m.flat)) f += m.k === "hair" ? "if(!gl_FrontFacing)c*=vec3(.8,.8,.84);" : "if(!gl_FrontFacing)c*=vec3(.62,.55,.55);";
  } else f += "vec3 c=vec3(" + n3(m.col ?? [1, .962, .953]) + ");";
  // Tiny painted catchlights. UV coordinates follow the eyelids, even in
  // the faint layer through the fringe. No extra mesh or transparent pass.
  if (m.glints && X) for (const spot of m.glints) f += `{
    vec3 mark = vec3(${n3(spot)});
    float d = length(U - mark.xy);
    float feather = max(.001, .64 * fwidth(d));
    float lit = (1. - smoothstep(mark.z - feather, mark.z + feather, d))
      * min(1., mark.z / feather);
    c = mix(c,vec3(1.,.998,.967),lit);
  }`;
  if (m.iris || m.gaze) f = `
    #ifdef REED_EYES
      varying vec2 dizzy;
    #else
      uniform vec2 dizzy;
    #endif
    varying vec2 rigIris;
  ` + f + DIZZY;
  // Keep warm creases and liner in the same atlas untouched.
  if (m.closedInk && m.blink) f = "uniform float squeeze;\n" + f +
    `c=mix(c,vec3(${n3(m.closedInk)}),smoothstep(.57,.97,squeeze)*(1.-smoothstep(.045,.14,c.r-c.b)));`;
  if (m.acut) f += "float ac=texture2D(t,U).a;ac=clamp((ac-.5)/max(fwidth(ac),.001)+.5,0.,1.);if(ac<.02)discard;";
  if (m.flat && !m.alpha) f += m.acut ? "gl_FragColor=vec4(lookHaze(lookLit(c,n)*lookTint),ac);return;" : "gl_FragColor=vec4(lookHaze(lookLit(c,n)*lookTint),1.);return;"; // flat parts (eye pieces) sit in the light and the air too
  f += m.alpha ? `float al=texture2D(t,U).a*${(m.opacity ?? 1).toFixed(4)};if(al<.02)discard;` : "float al=1.;";
  f += m.lit === "none" ? "float d=1.;" : face ? FACE_STEP : STEP;
  if (m.k === "hair") f += "float d2=smoothstep(.30,.62,dot(n,L)*.5+.5)*d;c*=vec3(.955,.965,.98)*mix(vec3(.80,.81,.86),vec3(1.),d)*mix(vec3(.90,.915,.94),vec3(1.),d2);";
  else if (face) f += "c*=mix(vec3(.94,.87,.85),vec3(1.),d);";
  else if (m.k !== "shade") f += "c*=mix(vec3(.86,.77,.78),vec3(1.),d);";
  if (m.brocade && X && !m.flat && !m.alpha && !m.lit) f += BROCADE;
  let vertex = face ? FACE_VERTEX : shadowVertex(MAIN_VERTEX);
  if (shade) {
    // The relative position interpolates over even a broad, sparsely
    // tessellated sleeve. No screen-space lookup or extra shadow draw.
    vertex = "uniform vec3 rigShadeAt;varying vec3 shadeDelta;\n" +
      vertex.replace("U=uv;", `U=uv;shadeDelta=(at-rigShadeAt)/vec3(${n3(shade.radius)});`);
    f = "varying vec3 shadeDelta;\n" + f + `
      float occluded = 1.-smoothstep(.24,1.34,dot(shadeDelta,shadeDelta));
      c *= mix(vec3(1.),vec3(${n3(shade.tint)}),sceneK*occluded);`;
  }
  if (m.blink) vertex = "attribute vec3 lidDelta;uniform float blink,wink;\n" +
    vertex.replace("placed(position,normal)", "placed(position+max(blink,wink*sign(position.x))*lidDelta,normal)");
  // The pair shares a material and mirrored UVs. Keep the whites, lashes
  // and their opening fixed. Alpha and both catchlights follow the iris.
  if (m.gaze) vertex = "uniform vec2 gaze;\n" +
    vertex.replace("U=uv;", "U=uv-gaze*vec2(sign(position.x),1.);");
  if (m.iris || m.gaze) vertex = (m.iris ? "attribute vec2 _iris;" : "") + "varying vec2 rigIris;\n" +
    vertex.replace("W=(modelMatrix", "rigIris=" + (m.iris ? "_iris" : "(U-vec2(.494,.516))/vec2(.143,.101)") + ";W=(modelMatrix");
  if (m.gltf) {
    // The lead light is model-local on a rig. Derive it per draw here so
    // pooled copies can share materials. Retain the projected LOD hooks.
    vertex = "uniform vec3 L;varying vec3 localLight;\n" + vertex
      .replace("U=uv;", "U=uv;localLight=normalize(mat3(modelMatrix)*L);")
      .replace(SCREEN, "vec3 transformed=p;\n#include <project_vertex>\n#include <fog_vertex>\n");
    // The same transform for normals, the local key, world position
    // and face shadow sampling. The projection chunk handles placement.
    vertex = vertex.replaceAll("modelMatrix", "rigWorld");
    f = f.replace("uniform vec3 L;", "varying vec3 localLight;")
      .replace("void main(){", "void main(){vec3 L=localLight;\n#include <alphatest_fragment>\n");
  }
  return { vertexShader: m.pars + vertex, fragmentShader: (f + "gl_FragColor=vec4(c,al);}").replace(/gl_FragColor=vec4\(c,/g, "gl_FragColor=vec4(lookC(c,n),") };
}
function hairFragment(m) {
  let f = "uniform sampler2D t;uniform vec3 L;varying float Q;varying vec3 N,H,M;void main(){vec3 n=normalize(N),d=H-vec3(0.,.08,.03);vec2 q=vec2(atan(d.x,d.z)/6.2831853+.5,atan(d.y,length(d.xz))/3.14159265+.5);vec3 c=texture2D(t,q).rgb;";
  if (m.part === "K") f += "float in_=smoothstep(.0,.25,M.z)*smoothstep(-.10,-.14,H.y)*smoothstep(.375,.365,abs(H.x));float s=sin(H.x*31.+1.3)+.6*sin(H.x*73.);vec3 ic=vec3(.81,.776,.776);ic=mix(ic,vec3(.82,.84,.855),smoothstep(.9,.95,s));ic=mix(ic,vec3(.775,.745,.745),smoothstep(-.9,-.95,s));vec3 base=vec3(.957,.969,.973);c=mix(c,base,smoothstep(.12,.0,H.y));float th=atan(H.x,-H.z-.05),w=th*9.+.8*sin(H.y*2.2+th*2.);float g=smoothstep(.45,.75,sin(w))*.6+smoothstep(.55,.85,sin(w*2.3+1.7))*.4;g*=smoothstep(.30,-.05,H.y)*smoothstep(.15,-.15,M.z);c=mix(c,vec3(.885,.905,.92),g*.75);c=mix(c,ic,in_);";
  else if (m.part === "FI") f += "c=vec3(.80,.79,.80);";
  return f + "if(Q>.75)c=vec3(.80,.79,.80);float exposure=sunOpen();float l=min(dot(n,L)*.5+.5,exposure);float a=smoothstep(.30,.42,l),b=smoothstep(.05,.14,l);c*=mix(vec3(.915,.93,.945),vec3(1.),a)*mix(vec3(.90,.89,.90),vec3(1.),b);" + PEARL + "gl_FragColor=vec4(c,1.);}";
}
