import { COATINGS } from "./garrison-paint.js";
import { YARD, metalPlates, BASE_WEAR, FOLDED_FACE, PLANT_WEAR } from "./factory-weather.js";
import * as THREE from "three";
import { canvasTexture } from "../../../engine/world/materials.js";
import { cloudField } from "../../../engine/render/cloud-field.js";
import { allowInstanceShader } from "../../../engine/render/instance-shader.js";
import { niloToon } from "../../../engine/render/actors/nilo-toon.js";
import { SURFACE_REFLECTION } from "../../../engine/render/actors/toon-metal.js";

export const INSET = "#25303f", RIM = "#444657", EDGE = "#d4d9e1", SIGNAL = "#e5bd6d", PAD = "#9dddcc";
export const RADIO = "#beddfe", BLUE = "#4687aa", STEEL = "#617489", RED = "#c7717a", FRAME = "#884643";
export const DEEP = "#73373d", IVORY = "#e9d7b4", BASE = "#bab5ac", CAP = "#cfcbc6";
export const GLASS = "#6287bf", LAMP = "#54e7ee", WARN = "#f6e28e", COIL = "#256b95";
export const JACKET = "#3e7a9d", RIB = "#1a5177", MAST = "#4f7a8c", LID = "#b8d8e0", TIP = "#bd5f4f", TAG = "#dca800";

// One opaque material per spatial batch. UV.x 0..4 stores a finish code
// with height in UV.y (relative to the pane for glass). UV.x 6..7
// addresses the four printed faces.
export const PLATE = {
  bark: [80,0], end: [81,0], board: [82,0], fabric: [83,0], tarp: [83,1],
  cladding: [84,0], iron: [85,0], wiredGlass: [86,0],
  scope: [6, .5], dial: [6.5, .5], louvre: [6, 0], level: [6.5, 0],
};

// paintedParts maps a face to tile + .015 + .47 * uv. Reserve the higher
// tiles for facade dimensions instead of adding attributes to the batch.
// Their integer address carries the finish (eighths) and building height
// (cm). Only the extrusions are unique here. Never edit shared box UVs.
export function facade(part, height, opening) {
  const { geometry } = part, post = geometry.type === "BoxGeometry";
  if (opening && opening[1] <= opening[0]) return part;
  part.userData.print = [(post ? 48 : 8) + 8 * finishOf(part.material.color), Math.round(100 * height)];
  if (!post) {
    const { normal, position, uv } = geometry.attributes, mid = geometry.parameters.options.depth * .5;
    for (let i = 0; i < uv.count; i++) {
      const x = Math.abs(normal.getZ(i)) > .9 ? position.getX(i) * Math.sign(normal.getZ(i))
        : -position.getZ(i) * Math.sign(normal.getX(i));
      const y = position.getY(i);
      // Frame-to-frame glass height, independent of the hidden overlap.
      const t = opening ? (part.position.y+y-opening[0]) / (opening[1]-opening[0]) - .5 : y-mid;
      uv.setXY(i, .5 + THREE.MathUtils.clamp(x/32,-.5,.5), .5 + THREE.MathUtils.clamp(t/32,-.5,.5));
    }
  }
  return part;
}

// Draw once at first compilation. Leave a quiet border in each quadrant
// so the next tile doesn't show up as the panel recedes through its mips.
function instrumentSheet(c) {
  const tau = Math.PI * 2;
  function rect(x, y, w, h, color) {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  }
  function line(color, width, x, y, ...rest) {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    c.moveTo(x, y);
    for (let i = 0; i < rest.length; i += 2) c.lineTo(rest[i], rest[i+1]);
    c.stroke();
  }
  function arc(x, y, r, color, width = 0, start = 0, end = tau) {
    c.beginPath();
    c.arc(x, y, r, start, end);
    if (width) {
      c.lineWidth = width;
      c.strokeStyle = color;
      c.stroke();
    } else {
      c.fillStyle = color;
      c.fill();
    }
  }
  // Recessed amber keys, cyan scan, orbit and two channel waveforms.
  // No text and no glyphs requiring a particular font on the host.
  rect(0, 0, 256, 256, INSET);
  for (let i = 16; i < 248; i += 16) {
    rect(12, i, 232, 1, COIL);
    rect(i, 12, 1, 232, COIL);
  }
  rect(13, 14, 230, 20, COIL);
  for (let i = 0; i < 3; i++) rect(19 + i*8, 18, 5, 12, LAMP);
  rect(47, 20, 58, 7, RADIO);
  rect(186, 20, 50, 7, LAMP);
  c.save();
  c.translate(80, 124);
  c.scale(.63, 1);
  for (const r of [25, 55, 80]) arc(0, 0, r, BLUE, 2);
  arc(0, 0, 75, LAMP, 6, .39, 2.6);
  arc(0, 0, 75, RADIO, 5, 3.36, 5.6);
  arc(0, 0, 47, PAD, 4, 3.16, 6.27);
  line(LAMP, 4, -18, 29, 41, -45);
  arc(41, -45, 7, WARN);
  arc(-18, 29, 5, LAMP);
  c.restore();
  for (const y of [65, 144]) {
    rect(143, y-12, 90, 53, COIL);
    line(y < 100 ? LAMP : PAD, 5, 144, y+29, 154, y+29, 158, y+19, 166, y+33,
      177, y-4, 185, y+23, 195, y+17, 207, y+22, 218, y+7, 232, y+12);
  }
  for (let i = 0; i < 25; i++) rect(20 + i*9, 218, 6, 13, i < 17 ? LAMP : i < 20 ? SIGNAL : COIL);
  // Round pressure gauge. Dark outer shadow and coloured safety bands.
  c.save();
  c.translate(384, 128);
  rect(-128, -128, 256, 256, INSET);
  arc(0, 0, 112, STEEL);
  arc(0, 0, 102, IVORY);
  arc(0, 0, 87, BLUE, 15, 2.21, 4.7);
  arc(0, 0, 87, SIGNAL, 15, 4.7, 5.65);
  arc(0, 0, 87, RED, 15, 5.65, 7.21);
  for (let i = 0; i <= 20; i++) {
    const a = 2.21 + i * .25, x = Math.cos(a), y = Math.sin(a);
    const r = i%4 ? 71 : 59;
    line(INSET, i%4 ? 2 : 6, x*r, y*r, x*83, y*83);
  }
  line(DEEP, 11, -19, 23, 53, -65);
  arc(0, 0, 14, INSET);
  arc(-3, -4, 5, EDGE);
  rect(-17, 58, 34, 8, STEEL);
  c.restore();
  // Ventilation grilles repeat only on the working faces of the housing.
  c.save();
  c.translate(0, 256);
  rect(0, 0, 256, 256, RIM);
  rect(15, 15, 226, 226, STEEL);
  rect(19, 19, 218, 216, INSET);
  for (let i = 0; i < 8; i++) {
    const y = 24 + i*26;
    rect(27, y, 202, 13, RIM);
    rect(27, y+7, 202, 7, STEEL);
    rect(27, y+13, 202, 2, EDGE);
  }
  for (const x of [24,232]) for (const y of [24,232]) arc(x, y, 5, EDGE);
  c.translate(256, 0);
  rect(0, 0, 256, 256, INSET);
  rect(51, 14, 75, 227, STEEL);
  rect(60, 20, 55, 214, COIL);
  rect(60, 79, 55, 155, LAMP);
  rect(72, 22, 9, 208, RADIO);
  rect(60, 79, 55, 8, WARN);
  for (let i = 0; i <= 12; i++) rect(141, 23 + i*17, i%3 ? 37 : 69, 4, EDGE);
  c.restore();
}

export { YARD } from "./factory-weather.js";
const finishes = new Map([
  ...COATINGS,
  [[FRAME, DEEP], .875],
  // Painted drive wheels, fascia and valance. Preserve the red of the
  // moving controls rather than applying the cast concrete finish.
  [["#eb233f","#6e171a","#d04e46","#187861","#008868","#76dbaf","#eb5542","#cf5734"],1],
  [["#ffb632","#b63628","#825a37","#543e2a","#af8a62","#8f6042","#67513b","#997b50","#564837"],.625],
  [[YARD.FLAX, YARD.OLIVE, YARD.CANVAS, YARD.PLUM, YARD.CREAM], .625],
  [[INSET, RIM, BLUE, COIL, JACKET, RIB, MAST, TIP, TAG, YARD.PINE, YARD.JADE, YARD.CLAY], 1], [[RED], 1.125],
  [[EDGE, STEEL, RADIO, LID, SIGNAL], 1.25],
  [[GLASS], 2], [[LAMP, PAD], 3], [[WARN], 4],
].flatMap(([swatches, id]) => swatches.map(hex => [parseInt(hex.slice(1), 16), id])));
export function finishOf(color) { return finishes.get(color.getHex()) ?? .25; }

const hardware = [];
let instruments;
export function factoryFinish(instanced = false) {
  if (hardware[+instanced]) return hardware[+instanced];
  const m = new THREE.MeshToonMaterial({ vertexColors: true, map: cloudField().texture });
  m.userData.shared = true;
  m.onBeforeCompile = shader => {
    if (!instruments) {
      instruments = canvasTexture(512, 512, instrumentSheet);
      instruments.userData.shared = true;
    }
    shader.uniforms.plantSheet = { value: instruments };
    const {surface,grain,siding}=metalPlates();
    shader.uniforms.plantSiding = { value:siding };
    shader.uniforms.plantSurface = { value:surface };
    shader.uniforms.plantGrain = { value:grain };
    const varyings = "varying vec4 vPlant;\nvarying vec4 vBay;\n";
    shader.vertexShader = varyings + "uniform bool animeRealism;\n" + shader.vertexShader.replace("#include <begin_vertex>", `
      #include <begin_vertex>
      vBay = vec4(0.);
      ${FOLDED_FACE} if (uv.x >= 8.) {
        bool post = uv.x >= 48.;
        float coat = (floor(uv.x) - (post ? 48. : 8.)) * .125;
        vec2 local = (fract(uv)-.25) / .47;
        bool side = max(abs(normal.x),abs(normal.z)) > .96;
        float height = saturate(position.y * 100. / max(1.,floor(uv.y)));
        vMapUv = vec2(!post && side && coat == .25 ? 0. : coat, coat > 1.5 && coat < 2.5 ? step(0.,local.y) : height);
        if (animeRealism && side) {
          // Signed distance from centre and half extents, in metres.
          // Posts use fractional face coordinates, even at tapered ends.
          if (post) vBay = vec4(local, -1., .5);
          else vBay = vec4(local, abs(local)) * 32.;
        }
      } else if (animeRealism && uv.x > 6. && uv.x < 6.5 && uv.y < .5) {
        vec2 edge = abs(uv - vec2(6.25,.25));
        float inset = .235 - max(edge.x,edge.y);
        float rise = smoothstep(.0,.016,inset) - .84 * smoothstep(.034,.047,inset);
        transformed += normal * (.062 * rise);
        vBay.z = -2.;
      }
      vec4 plant = vec4(transformed, 1.0);
      #ifdef USE_BATCHING
        plant = batchingMatrix * plant;
      #endif
      #ifdef USE_INSTANCING
        plant = instanceMatrix * plant;
      #endif
      vec3 site = (modelMatrix * plant).xyz;
      vPlant = vec4(site, position.y);
    `);
    shader.fragmentShader = varyings + "uniform sampler2D plantSheet, plantSurface, plantGrain, plantSiding;\n" + shader.fragmentShader
      .replace("#include <map_fragment>", "")
      .replace("#include <normal_fragment_begin>", `
        #include <normal_fragment_begin>
        bool structural = abs(vMapUv.x - .875) < .01;
        bool accent = abs(vMapUv.x - 1.125) < .01;
        float finish = structural || accent ? 1. : abs(vMapUv.x-.625)<.01 ? .625 : vMapUv.x;
        float u = dot(vPlant.xz, vec2(.83,.92));
        bool paneSurface = animeRealism && finish > 1.5 && finish < 2.5;
        vec2 sampleAt = vec2(u, vPlant.y + .24 * vPlant.z) * vec2(.53,.29);
        // The cast face sheds water vertically, even on a rotated wall.
        if (animeRealism && finish < .5 && vBay.z > 0.)
          sampleAt = vec2(.59*vBay.x + .13*u, .133*vPlant.y);
        vec3 outside = vec3(0.);
        vec4 patina;
        if (paneSurface) {
          // Slightly raked glazing. Intersect the reflected ray with the
          // same moving cloud deck as the sky. No capture or probe.
          vec3 paneNormal = normalize(normal + .058 * viewMatrix[1].xyz);
          outside = inverseTransformDirection(reflect(-normalize(vViewPosition),paneNormal),viewMatrix);
        }
        if (paneSurface && cloudShadowShape.x > .5) {
          float lift = cloudRise(outside.y) + .105 * (1.-smoothstep(.04,.65,outside.y));
          vec2 at = vPlant.xz + outside.xz * (cloudSkyLayer.x-vPlant.y)/max(.12,lift);
          #if NUM_DIR_LIGHTS > 0
            vec3 sun = directionalLights[0].direction * mat3(viewMatrix);
            if (cloudSkyLayer.w > 0.) at -= sun.xz * cloudSkyLayer.x / max(sun.y,.18);
          #endif
          patina = vec4(cloudDensity(at));
        } else patina = texture2D(map, sampleAt);
        float weather = 0.;
        bool vent = vBay.z < -1.5 && vBay.z > -2.5;
        if (finish > 5.) {
          diffuseColor.rgb = texture2D(plantSheet, vMapUv - vec2(6.,0.)).rgb;
          if (vent) {
            // The folded rim actually turns away from the light. Shade
            // the blade returns on the existing atlas, behind the rim.
            normal = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
            vec2 edge = abs(vMapUv - vec2(6.25,.25));
            float gap = .235 - max(edge.x,edge.y);
            float row = ((.5-vMapUv.y)*512.-24.)/26.;
            float blade = 1.-smoothstep(.38,.75,fract(row));
            blade = mix(blade,.5,smoothstep(.16,.47,fwidth(row)));
            float field = smoothstep(.038,.061,gap);
            if (animeRealism) normal = normalize(normal + viewMatrix[1].xyz * (.65 * field * (blade-.5)));
            diffuseColor.rgb *= mix(1.43, .43+1.38*blade, field);
            toonAo = .19+.81*smoothstep(.032,.11,abs(gap-.045)+.032);
          }
        ${BASE_WEAR}
        // R/G carry broad weathering, B/A are two independent micro-slopes.
        if (finish < 1.5 || (animeRealism && (finish < 2.5 || vent))) {
          vec3 n = inverseTransformDirection(normal, viewMatrix);
          vec3 tangent = normalize(cross(abs(n.y) < .95 ? vec3(0.,1.,0.) : vec3(0.,0.,1.), n));
          vec3 bitangent = cross(n, tangent);
          vec2 slope = patina.ba - .5;
          // Silver Palace tram, copper paint #fe8445.
          vec3 copper = vec3(.9911,.2307,.0595);
          if (!animeRealism) slope=vec2(0.);
          else if (finish < .5) {
            float lightness = toonLuma(diffuseColor.rgb);
            // Pale caps already carry the batch's sky-facing colour lift.
            float cap = smoothstep(.62,.96,n.y);
            slope *= .116 + .064*cap;
            toonR = .79 + .12*patina.x + .06*cap;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.855,.7991,.7379)*lightness*1.19, .64);
            diffuseColor.rgb /= 1. + cap*lightness*(1.15 + .55*(patina.x-.5));
          } else if (finish == .625) {
            toonR = .91;
            slope *= .076;
          } else if (finish < 1.5 || vent) {
            // Endfield gate steel #404852. A satin coat on the posts;
            // keep the narrow, polished reflections for bare fittings.
            float steel = structural ? .31 : vent ? .46 : (finish-1.)*4.;
            if (structural) diffuseColor.rgb = mix(vec3(.0513,.0648,.0844), diffuseColor.rgb, .09);
            else if (accent) diffuseColor.rgb = copper * (.57+.86*toonLuma(diffuseColor.rgb));
            else if (steel > .5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.1356,.2016,.2159), .19);
            toonM = mix(.07,.73,steel);
            toonR = clamp(.41-.18*steel + .23*weather + .08*patina.x, .21, .82);
            slope *= vec2(.012,.023);
          } else {
            slope = vec2(0.);
            toonR = .12;
            diffuseColor.rgb *= .08;
          }
          if (animeRealism && finish < 1.5) {
            // Contact and dust follow the same broken edge in local metres.
            float rise = max(vPlant.w,.916*smoothstep(.11,.66,vMapUv.y)) + .19*(patina.x-.5);
            float foot = 1.-smoothstep(.08,.83,rise);
            toonAo *= .14+.86*smoothstep(.01,.41,rise);
            diffuseColor.rgb *= 1.-foot*vec3(.42,.39,.32);
            if (vBay.z > 0.) {
              vec2 gap = vBay.zw - abs(vBay.xy);
              vec2 side = sign(vBay.xy);
              float ceiling = vBay.w - vBay.y;
              float base = vBay.w + vBay.y;
              float reach = min(.73,.81*vBay.w);
              float shade = smoothstep(.0,reach,ceiling) * smoothstep(.0,.21,gap.x);
              shade *= .58+.42*smoothstep(.0,.17,base);
              if (finish < .5) {
                // Streaks collect under the eaves and around the plinth.
                // Keep the middle dry, with the same grain as the mould.
                float runoff = smoothstep(.42,.81,patina.x + .14*patina.y);
                float wash = 1.-smoothstep(.10,1.18,min(ceiling,1.4*base));
                diffuseColor.rgb *= 1. + .22*(patina.x-.5) - .41*runoff*wash;
                toonR -= .21*runoff*wash;
              }
              toonAo *= .21+.79*shade;
              diffuseColor.rgb *= .71+.34*shade;
              vec2 edge = 1.-smoothstep(vec2(.0),vec2(.046),gap);
              slope += .76*edge*side;
              if (vBay.w > .35 && vBay.z > .38) {
                // Recessed cast field with clipped shoulders, paired
                // tie sockets and a bevel around the load-bearing border.
                float border = min(min(gap.x,gap.y), .707*(gap.x+gap.y)-.128);
                float aa = min(.07,fwidth(border));
                float groove = border-.133;
                float lip = 1.-smoothstep(.013,.038+aa,abs(groove));
                float bevel = 1.-smoothstep(.01,.05+aa,abs(groove-.047));
                vec2 across = gap.x < gap.y ? vec2(side.x,0.) : vec2(0.,side.y);
                slope += across * (.83*lip*sign(groove)-.64*bevel);
                float socket = length(gap - vec2(.228,.243));
                float seat = 1.-smoothstep(.036,.051+aa,socket);
                float hole = 1.-smoothstep(.021,.032+aa,socket);
                float fade = 1.-smoothstep(.022,.066,aa);
                float cavity = max(lip*.91, seat*fade);
                toonAo *= 1.-cavity;
                diffuseColor.rgb *= (1.-.57*cavity-.31*hole*fade) * (1.-.21*smoothstep(.01,.095,groove));
                diffuseColor.rgb += fade*(.17*(seat-hole)+.077*bevel);
                if (vBay.z > 1.64 && vBay.w > .5) {
                  // Split the wide service panel between the two vents.
                  float joint = (1.-smoothstep(.009,.023+aa,abs(vBay.x)))*smoothstep(.13,.17,gap.y);
                  toonAo *= 1.-.69*joint;
                  slope.x -= .58*joint*side.x;
                }
              } else {
                // Foundation courses and the folded fascia above each window.
                float rail = 1.-smoothstep(.018,.042,abs(base-.072));
                toonAo *= 1.-.81*rail;
                diffuseColor.rgb *= 1.+.38*edge.y-.43*rail;
                if (vBay.w > .16 && vPlant.w > 1.73) {
                  // Recessed twin work lights on the long enamel fascia.
                  float x = vBay.z > 1.47 ? gap.x-.77 : vBay.x;
                  vec2 p = abs(vec2(x,vBay.y));
                  float bezel = max(p.y-.087,p.x+.61*p.y-.396);
                  float lens = 1.-smoothstep(-.052,-.029,bezel);
                  float rib = (1.-smoothstep(.004,.015+fwidth(x),abs(p.x-.12)))*(1.-smoothstep(.012,.04,fwidth(x)));
                  diffuseColor.rgb = mix(vec3(.0242,.0319,.0452), copper*(.71+.37*shade),smoothstep(.0,.024,bezel));
                  slope.y -= .63*sign(vBay.y)*(1.-smoothstep(.0,.026,abs(bezel)));
                  totalEmissiveRadiance += vec3(.62,.82,1.) * lens*(1.-.84*rib)*(.71+.82*(1.-smoothstep(.0,.035,p.y)));
                  toonM = .16;
                  toonR = .29;
                }
              }
            } else if (vBay.z < -.5 && vBay.z > -1.5) {
              float x = abs(vBay.x);
              float edge = smoothstep(.319,.49,x);
              float slot = 1.-smoothstep(.013,.052,abs(x-.26));
              slope.x += .94*edge*sign(vBay.x);
              toonAo *= 1.-.92*slot;
              diffuseColor.rgb *= .83+.89*edge-.39*slot;
              toonR -= .13*edge;
              if (structural) {
                float cuff = abs(vPlant.w-1.16);
                float seam = 1.-smoothstep(.006,.019+fwidth(cuff),abs(cuff-.131));
                diffuseColor.rgb = mix(copper*(.78+.47*edge-.29*slot), diffuseColor.rgb, smoothstep(.119,.144,cuff));
                toonAo *= 1.-.72*seam;
                slope.y += sign(vPlant.w-1.16)*.58*seam;
              }
            }
          }
          ${PLANT_WEAR}
          normal = transformDirection(n + tangent*slope.x + bitangent*slope.y, viewMatrix);
          if (animeRealism) {
            toonF0 = mix(vec3(.04), diffuseColor.rgb, toonM);
            diffuseColor.rgb *= 1. - .96*toonM;
          }
        }
      `)
      .replace("#include <lights_fragment_end>", `
        #include <lights_fragment_end>
        if (animeRealism && (finish < 2.5 || vent)) {
          ${SURFACE_REFLECTION}
          reflectedLight.indirectSpecular *= .18+.82*toonAo;
        }
      `)
      .replace("#include <opaque_fragment>", `
        // Recessed glazing. A dark sill, ceiling lights behind the glass
        // and a sky reflection at different depths in the same draw.
        vec3 eye = geometryViewDir;
        float glancing = 1. - clamp(dot(eye,normal),0.,1.);
        float fresnel = glancing*glancing*glancing;
        if (finish > 5.) {
          if (finish < 6.5 && vMapUv.y > .5) {
            outgoingLight = diffuseColor.rgb * 1.48 + vec3(.008,.046,.068);
          } else if (finish > 6.5) {
            outgoingLight += .23*diffuseColor.rgb + .13*fresnel;
          }
        } else if (paneSurface) {
          float h = vBay.z > 0. ? saturate(vBay.y+.5) : vMapUv.y;
          float span = vBay.z > 0. ? vBay.x : u;
          // Intersect the sight line with the room and the shallower frame.
          float inset = .72/max(.26,1.-glancing);
          float depth = h - inset*dot(eye,viewMatrix[1].xyz);
          float inside = span - inset*dot(eye,cross(viewMatrix[1].xyz,normal));
          float bay = abs(fract(.71*inside+.5)-.5);
          float lamp = (1.-smoothstep(.012,.034,abs(depth-.85)))*(1.-smoothstep(.26,.31,bay));
          float shade = 1.-smoothstep(.62,1.,h);
          vec2 face = vec2(span,h-.5);
          vec2 reveal = max(abs(face),abs(mix(face,vec2(inside,depth-.5),.14)));
          float trim = smoothstep(.016,.089,.5-reveal.y);
          if (vBay.z > 0.) trim *= smoothstep(.015,.142,vBay.z-reveal.x);
          float ridge = .134 + .054*outside.x + .056*(patina.y-.5);
          float aa = min(.04,fwidth(outside.y))+.006;
          float openSky = smoothstep(ridge-aa,ridge+aa,outside.y + .16*(h-.52));
          // Distant shade and stone in the Wuthering Waves valley.
          vec3 woods = mix(vec3(.0152,.0467,.0953), vec3(.0529,.0887,.1119),h)*(.52+patina.y);
          vec3 clear = mix(vec3(.39,.66,.79), vec3(.054,.197,.338),smoothstep(.05,.56,outside.y));
          #ifdef USE_FOG
            if (fogSky.x > .5) clear = reedlineSky(outside) * vec3(.45,.59,.79);
          #endif
          float cloud = smoothstep(-.036,.063,patina.x-cloudShadowShape.z);
          if (cloudShadowShape.x > .5) clear = mix(clear, vec3(.83,.92,1.)*(.78+.46*patina.x), cloud);
          vec3 glass = mix(woods,clear,openSky);
          float nearPane = 1.-smoothstep(17.,38.,vViewPosition.z);
          float beam = smoothstep(.35,.46,bay)*(1.-smoothstep(.08,.38,fwidth(inside)));
          vec3 room = vec3(.0513,.0648,.0844)*(1.-.93*beam);
          room *= .29+.87*smoothstep(.14,.66,depth);
          float row = depth*6.;
          float shadeBlade = 1.-smoothstep(.048,.13+fwidth(row),abs(fract(row)-.5));
          float blinds = smoothstep(.43,.55,depth)*(1.-smoothstep(.03,.29,fwidth(row)))*nearPane;
          room += vec3(.1356,.2016,.2159)*shadeBlade*blinds*(1.-beam);
          room += vec3(.83,.72,.54)*lamp*nearPane;
          float coat = .29 + .56*fresnel - blinds*shadeBlade*.11;
          vec3 pane = mix(room,glass,coat) + outgoingLight * (.28+.22*fresnel);
          if (finish>2.1) pane = pane*vec3(.9,.64,.89)+diffuseColor.rgb*(.15+.29*lamp);
          outgoingLight = pane*(.14+.86*trim)*(.31+.69*shade);
        } else if (finish > 1.5 && finish < 2.5) {
          vec3 reflected = inverseTransformDirection(reflect(-eye,normal),viewMatrix);
          float h = vMapUv.y;
          float nearPane = 1.-smoothstep(16.,46.,vViewPosition.z);
          float depth = h + .46*reflected.y;
          float bay = abs(fract(.67*u + .43*(reflected.x+reflected.z))-.5);
          float beam = 1. - smoothstep(.41,.46,bay);
          float ceiling = 1. - smoothstep(.018,.066,abs(depth-.78));
          vec3 room = diffuseColor.rgb * (.18 + .5*(1.-h)) * (1.-.44*nearPane*(1.-beam));
          room += vec3(.64,.86,1.) * ceiling * (1.-smoothstep(.23,.32,bay))*nearPane;
          // Clear or smoked glazing, with the same exterior reflection.
          float sky = smoothstep(-.11,.34,reflected.y + .49*(h-.5) + .16*(patina.x-.5));
          float glint = abs(fract(.31*u - .22*h + .32*(reflected.x-reflected.z))-.5);
          float gleam = 1.-smoothstep(.02,.105,glint);
          vec3 pane = room + .77*mix(vec3(.021,.227,.184),vec3(.266,.839,.896),sky);
          if (finish>2.1) pane = pane*vec3(.69,.306,.483)+diffuseColor.rgb*(.18+.33*ceiling);
          pane += (.09+.29*sky)*gleam*nearPane + .24*fresnel;
          pane *= .47 + .53*smoothstep(.06,.28,min(h,1.-h));
          outgoingLight = mix(outgoingLight,pane,.55+.3*toonKeyU);
        } else if (finish > 2.5 && finish < 3.5) {
          outgoingLight += diffuseColor.rgb * .94;
          if (vBay.z < -.5) {
            float gap = abs(fract(4.*vBay.x)-.5);
            float lens = (1.-smoothstep(.39,.456,gap))*(1.-smoothstep(.21,.34,abs(vBay.y)));
            outgoingLight = mix(vec3(.0242,.0319,.0452),outgoingLight*(.74+1.15*lens),lens);
          }
        } else if (!animeRealism && finish > .75 && finish < 1.5) {
          // Steel fittings have a tighter, brighter glint than enamel.
          // Reflect the active sun and use the surface's own shade ramp.
          float steel = 4.*(finish-1.);
          vec3 ray = reflect(-eye,normal);
          float horizon = dot(ray,viewMatrix[1].xyz) + .085*(patina.y-.5);
          float band = smoothstep(-.11,.25-.16*steel,horizon);
          float coat = .012 + (.085+.15*steel)*band + .2*fresnel;
          #if NUM_DIR_LIGHTS > 0
            float sun = dot(ray,directionalLights[0].direction);
            coat += (.33+.37*steel)*smoothstep(.80+.12*steel,.986,sun);
          #endif
          coat *= (.39+.61*toonKeyU) * (1.-.58*weather);
          outgoingLight += coat * mix(diffuseColor.rgb,vec3(.66,.83,1.),.55-.24*steel);
        }
        if (abs(vBay.z+.375)<.01) {
          float dirt = smoothstep(.29,.73,patina.g+.17*weather);
          outgoingLight *= .69-.19*dirt;
          outgoingLight += vec3(.056,.045,.035)*dirt;
        }
        #include <opaque_fragment>
      `);
  };
  m.customProgramCacheKey = () => "field-factory-instruments";
  allowInstanceShader(m);
  return hardware[+instanced] = niloToon(m);
}
