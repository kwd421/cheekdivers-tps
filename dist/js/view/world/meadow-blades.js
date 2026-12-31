import * as THREE from "three";
import { random } from "../../engine/lib/math/scalar.js";
import { canvasTexture } from "../../engine/world/materials.js";
import { cloudField } from "../../engine/render/cloud-field.js";
import { SPRAY_PAINT, FLOWER_PAINT, MEADOW_LIGHT } from "./gouache.js";
import { animeRealism, gouache, PAINT_STYLE } from "../../engine/core/scene-look.js";

// Match the turn between planted leaves when rebuilding their arch in GLSL.
export const SPROUT_TURN = 2.4;

// One cutout for both styles. R is the fold, G the petals, B the pollen.
// The first six tiles hold the original fans and daisy heads. The next
// six are swept grass, small wildflowers, and pale seeds in the grass.
// The last pair holds overlapping rounded leaves at the feet of trees.
const tiles = 14;
let meadow;
function meadowSheet() {
  if (meadow || !globalThis.document) return meadow;
  const rng = random(8317);
  meadow = canvasTexture(128 * tiles, 128, g => {
    g.scale(128, 128);
    function flower(x, y, r, tilt, count) {
      g.save(); g.translate(x, y); g.scale(r, r * tilt);
      for (let j = 0; j < count; j++) {
        g.rotate(Math.PI * 2 / count);
        const length = .32 + .1 * rng(), width = (1.68 + .46 * rng()) / count;
        const fold = g.createLinearGradient(-width,0,width,0);
        fold.addColorStop(0,"#81ff00"); fold.addColorStop(.56,j % 3 ? "#ffff00" : "#bcff00"); fold.addColorStop(1,"#caff00");
        g.fillStyle = fold;
        g.beginPath(); g.ellipse(0, -.53, width, length, .16 * rng() - .08, 0, Math.PI*2); g.fill();
      }
      const pollen = g.createRadialGradient(-.09,-.1,0, 0,0,.35);
      pollen.addColorStop(0,"#ffff9c"); pollen.addColorStop(.72,"#ffffff"); pollen.addColorStop(1,"#92ffff");
      g.fillStyle = pollen; g.beginPath(); g.arc(0, 0, .35, 0, Math.PI*2); g.fill();
      g.restore();
    }
    for (let tile = 0; tile < 4; tile++) {
      const flowers = tile >= 2, lean = tile % 2 ? -.16 : .18;
      // Several thin blades fan out from each heel, leaving windows between roots.
      for (let i = 0; i < 26; i++) {
        const x = .13 + .74 * ((Math.floor(i/3) * .618 + .19) % 1) + .06 * (rng() - .5);
        const h = (.42 + .55 * rng()) * (flowers ? .8 : 1) * (i < 18 ? 1 : .62);
        const w = .012 + .018 * rng(), arc = lean * h + .55 * (rng() - .5);
        const tip = Math.min(.985, Math.max(.015, x + arc)), bend = x - arc * (i % 3 ? .15 : .39);
        const light = 70 + Math.round(104 * rng());
        for (const side of [-1,1]) {
          g.fillStyle = `rgb(${light + (side > 0 ? 56 : 0)},0,0)`;
          g.beginPath(); g.moveTo(x, 1);
          g.quadraticCurveTo(bend, 1 - h * .58, tip, 1 - h);
          g.quadraticCurveTo(bend + side*w, 1 - h * .58, x + side*w*.83, 1);
          g.fill();
        }
      }
      if (flowers) for (let k = 0; k < (tile === 2 ? 2 : 3); k++) {
        const x = .19 + k * (tile === 2 ? .41 : .25) + rng() * .13, y = .096 + rng() * .24;
        g.strokeStyle = "#a10000"; g.lineWidth = .019;
        g.beginPath(); g.moveTo(.37 + .23*k, 1);
        g.quadraticCurveTo(x - lean, .43, x, y); g.stroke();
        flower(x, y, (tile === 2 ? .08 : .041) + .02*rng(), .59 + .31*rng(), tile === 2 ? 11 : 6);
      }
      g.translate(1, 0);
    }
    flower(.5, .5, .49, 1, 14);
    flower(1.5, .5, .49, 1, 17);
    g.translate(2,0);
    for (let i = 0; i < 6; ++i) {
      sweptGrass(g, i, rng, flower);
      g.translate(1,0);
    }
    for (let i = 0; i < 2; ++i) {
      shrubLeaves(g, rng);
      g.translate(1,0);
    }
  });
  meadow.colorSpace = THREE.NoColorSpace;
  meadow.anisotropy = 1;
  meadow.userData.shared = true;
  return meadow;
}

function shrubLeaves(g, rng) {
  // Preserve the dark edges between overlapping sprays at close range.
  g.save();
  g.lineWidth = .012;
  g.strokeStyle = "#180000";
  for (let j = 0; j < 8; j++) {
    const angle = j * SPROUT_TURN, d = j === 7 ? 0 : .22 + .037 * rng();
    const x = .5 + d * Math.cos(angle), y = .5 + d * Math.sin(angle);
    const scale = .165 + .054 * rng(), lobes = 7 + j % 3;
    const tint = Math.round(62 + 153 * rng() + j * 4);
    g.fillStyle = "rgb(" + tint + ",0,0)";
    g.beginPath();
    for (let k = 0; k < lobes * 2; k++) {
      const a = angle + Math.PI * k / lobes, r = scale * (k % 2 ? .84 : 1.02);
      g.lineTo(x + r * Math.cos(a), y + r * Math.sin(a));
    }
    g.closePath(); g.stroke(); g.fill();
  }
  g.restore();
}

function sweptGrass(g, tile, rng, flower) {
  // A low skirt and overlapping clumps that break into single points.
  // Lean neighbouring leaves together, leaving notches between clumps.
  const lean = tile % 2 ? -.114 : .124;
  const dotted = tile >= 4, blooming = !dotted && tile >= 2;
  const tip = (x, h) => Math.min(.982, Math.max(.018, x + h * lean));
  for (let group = 0; group < 6; group++) {
    const root = .12 + .151 * group, reach = (.63 + .31 * rng()) * (blooming ? .8 : 1);
    const bend = lean * (.34 + .82 * rng());
    for (let i = 0; i < 5; ++i) {
      const x = root + .182 * (rng() - .5);
      const h = reach * (i < 2 ? .95 + .082 * rng() : .38 + .57 * rng());
      const w = .026 + .017 * rng(), shoulder = x + .27 * bend * h;
      const end = tip(x + (x - root) * .4 + .073 * (rng() - .5), h);
      const ink = Math.round(73 + 114 * rng());
      g.fillStyle = "rgb(" + ink + ",0,0)";
      g.beginPath();
      const heel = 1. - (i > 1 ? .06 : .14) * rng();
      g.moveTo(Math.max(.013,x-.22*w), heel);
      g.quadraticCurveTo(shoulder - w,1 - h * .66,end,1 - h);
      g.quadraticCurveTo(shoulder + .89 * w,1 - h * .55,Math.min(.987,x+.22*w),heel);
      g.fill();
    }
  }
  const n = blooming ? (tile === 2 ? 3 : 4) : dotted ? (tile === 4 ? 1 : 3) : 0;
  for (let i = 0; i < n; ++i) {
    const x = .16 + .64 * (i + rng() * .6) / n;
    const y = .075 + .32 * rng(), end = tip(x, 1 - y);
    g.strokeStyle = "#a50000"; g.lineWidth = .011;
    g.beginPath(); g.moveTo(x,1); g.quadraticCurveTo(x,.53,end,y); g.stroke();
    const r = dotted ? .014 + .012 * rng() : .029 + .032 * rng();
    flower(end,y,r,.66+.31*rng(),dotted ? 5 : 8);
  }
}

// Eight rooted sprays in the same 16 triangles. LOD drops whole sprays.
export function meadowBlades(material) {
  material.userData.fieldStyle = true;
  const prior = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + "-meadow";
  material.onBeforeCompile = shader => {
    prior(shader);
    Object.assign(shader.uniforms, { animeRealism, gouache, meadowNoise: { value: cloudField().texture } });
    shader.uniforms.meadowSheet = { value: meadowSheet() };
    const varying = "varying vec3 vSpray; uniform bool gouache;\n";
    shader.vertexShader = SPRAY_PAINT + "\n" + varying + "attribute vec4 grassSpray; uniform bool animeRealism;\n" +
      shader.vertexShader.replace("#include <defaultnormal_vertex>", `
      #include <defaultnormal_vertex>
      #ifdef USE_INSTANCING
        // The placement tilts both root axes with the hill. The cross
        // product gives the same uphill light to its blades and soil.
        if (gouache) transformedNormal = normalMatrix * cross(instanceMatrix[2].xyz,instanceMatrix[0].xyz);
      #endif`).replace("#include <begin_vertex>", `
      #include <begin_vertex>
      vSpray = vec3(0.);
      #if defined(USE_INSTANCING_COLOR) && defined(USE_COLOR)
        if (animeRealism || gouache) {
          vec3 patchAt = (modelMatrix * instanceMatrix[3]).xyz;
          float seed = fract(dot(grassBladeRoot, vec2(2.73,1.96)) + instanceMatrix[0].x + .47 * floor(abs(grassSpray.w)));
          // Long drifts of colour with open stretches of meadow between them.
          float curl = sin(dot(patchAt.xz,vec2(-.16,.27)));
          float band = sin(dot(patchAt.xz,vec2(.38,.14)) + 1.07 * curl) + .67 * curl;
          grassWind = grassFront(patchAt.xz, curl, seed, abs(grassSpray.w) < 1. ? .39 : 0.);
          float dist = length(patchAt - cameraPosition);
          if (abs(grassSpray.w) >= 1.) {
            float tip = step(0., grassSpray.y);
            // Keep the surviving fans broad as smaller tufts drop out.
            // grass-bend folds the whole fan out over the last 28 m.
            float spread = 1. - .18 * smoothstep(12., 30., dist);
            bool turf = abs(grassSpray.w) > 2.5;
            float cover = gouache ? .39 * smoothstep(.64,1.32,abs(band)) : .35 * smoothstep(.72,1.34,abs(band));
            float flower = turf ? 0. : step(1. - cover, seed);
            float tile = 2. * flower + step(.5, fract(seed * 7.13));
            float tint = tile < 2.5 ? 2. : band > 0. ? 1. : 3.;
            if (gouache && flower > .5) tint = petalFamily(band, curl, fract(seed * 7.13));
            if (gouache) {
              float dotted = (1. - flower) * step(.85,fract(14.34 * seed + .43 * curl));
              tile += 6. + 4. * dotted;
            }
            vSpray = vec3((tile + .5 + sign(grassSpray.w) * .494) / ${tiles}., tip, tint);
            // Move some of the outer leaves to the fringe as short turf.
            // Keep their roots closer on slopes where the ground falls away.
            float edge = step(1.5, abs(grassSpray.w));
            vec2 slope = vec2(instanceMatrix[0].y,instanceMatrix[2].y);
            float low = edge * (1. - flower) * smoothstep(.19,.58,fract(seed * 13.7))
              * saturate(1.35 - 25. * dot(slope,slope));
            vec2 anchor = mix(grassBladeRoot * (1.14 + edge * .91),
              normalize(grassBladeRoot) * (.92 + .14 * seed), low);
            if (turf) {
              anchor = grassBladeRoot;
              low = 1.;
            }
            grassFoot = anchor;
            vec2 drift = vec2(.74,.46) + vec2(-.36,.57) * band;
            vec2 wind = vec2(dot(instanceMatrix[0].xz,drift),dot(instanceMatrix[2].xz,drift));
            float fan = mix(.47 + .22 * seed, 1., tip);
            if (gouache) {
              if (turf) fan = mix(.81,1.,tip) * (1.34 + .28 * fract(seed * 8.36));
              else fan *= 1.075;
            }
            transformed.xz = anchor + grassSpray.xz * (spread * fan * (1. - .21 * low));
            transformed.xz += tip * (1. - .57 * low) * (.092 * wind + (vec2(seed, fract(seed*13.7)) - .5) * .33);
            float size = mix(.68 + .46 * seed + .10 * curl - edge * (.23 - .12 * flower), .26 + .23 * seed, low);
            // The turf roots already follow the checked terrain tangent.
            // A deeper skirt cut the whole shaded heel off the short blades.
            transformed.y = grassSpray.y * (tip > .5 ? size : 1.);
            if (gouache && turf && tip > .5) {
              transformed.y = grassSpray.y * (.744 + .173 * seed + .078 * curl);
            }
            if (turf) {
              float fade = gouache ? smoothstep(17., 30., dist) : smoothstep(11., 19., dist);
              transformed = mix(transformed, vec3(grassBladeRoot.x, 0., grassBladeRoot.y), fade);
            }
            if (gouache) {
              vec2 station = (modelMatrix * (instanceMatrix * vec4(grassFoot.x,0.,grassFoot.y,1.))).xz;
              vColor.rgb = sprayPaint(station, tip, seed, grassWind.z, low);
              // A few of the short sprays lift one drifting seed instead.
              // Its four corners share a single swaying anchor and LOD.
              if (turf && seed < .024) {
                float phase = seed * 261. + .83 * grassTime;
                float fade = smoothstep(2.,4.,dist) * (1. - smoothstep(14.,23.,dist));
                vSpray = vec3(sign(grassSpray.w),2. * tip - 1.,-fade * (.7 + .3 * sin(phase)));
                transformed = vec3(grassFoot.x, .55 + seed * 24. + .24 * sin(phase), grassFoot.y);
                transformed.xz += vec2(.42,.26) * sin(.65 * phase + curl);
              }
            } else {
              float warm = saturate((instanceColor.r - .57) * .44);
              vec3 shade = mix(vec3(.021,.096,.044), vec3(.088,.161,.055), warm);
              vec3 leaf = mix(vec3(.223,.447,.098), vec3(.521,.575,.128), warm);
              float light = clamp(.99 + .105 * curl + .18 * dot(grassBladeRoot,wind), .76, 1.22);
              vColor.rgb = mix(.72 * shade, leaf * light * (.95 + .35 * grassWind.z), tip) * (.79 + .45 * seed - .09 * edge);
            }
          } else {
            bool stalk = dot(grassBladeRoot, grassBladeRoot) > .00001;
            if (grassSpray.w < 0.) {
              transformed = grassSpray.xyz;
              vColor.rgb = mix(vec3(.03,.09,.026),vec3(.19,.33,.051),step(0.,transformed.y));
            } else if (grassSpray.w > 0.) {
              // A tilted rim above the seed head, with its centre exactly at
              // the tip of the stem, even when the plant bends underfoot.
              vec2 dir = normalize(grassBladeRoot);
              vec2 uv = grassSpray.xy, petal = uv * grassSpray.w * (.5 + .15 * seed);
              if (gouache) petal *= .72;
              transformed.xz = grassBladeRoot / .52 + vec2(-dir.y,dir.x) * petal.x
                - dir * petal.y * (.69 + .26 * seed);
              transformed.y = grassSpray.z + petal.y * (.66 - .34 * seed - .19 * grassWind.z)
                + dot(uv,uv) * grassSpray.w * .20;
              vSpray = vec3((4.5 + step(.5,seed) + .49 * uv.x) / ${tiles}., .5 + .49 * uv.y,
                4. + .61 + .16 * seed + .18 * grassWind.z + dot(uv,vec2(.09,.13)));
              vColor.rgb = vec3(.58,.54,.45);
              if (gouache) vSpray.z = petalFamily(band, curl, seed);
            } else if (gouache && grassSpray.z > .5) {
              // Fan the five lower clusters around the original plant.
              // The smaller pair overlaps them to close the top.
              float upper = step(6.,grassSpray.z);
              float angle = ${SPROUT_TURN} * (grassSpray.z - 1.);
              vec2 dir = vec2(cos(angle),sin(angle)), uv = grassSpray.xy;
              float arch = 1. - .5 * dot(uv,uv);
              transformed.xz = (dir * (.343 - .389 * uv.y) + vec2(-dir.y,dir.x) * (.435 * uv.x)) * (1. - .39 * upper);
              transformed.y = .254 + .172 * uv.y + .161 * arch + .129 * upper;
              float tile = 12.5 + mod(grassSpray.z,2.);
              vSpray = vec3((tile + .492 * uv.x) / ${tiles}.,.5 + .492 * uv.y,5.);
              vColor.rgb = vec3(transformed.y,seed,upper);
            } else {
              float tip = saturate(.09 + 1.55 * position.y);
              vColor.rgb = mix(vec3(.021,.096,.044), vec3(.19,.38,.069), tip) * (.48 + color.g);
            }
            if (stalk) {
              transformed.xz *= 1.21 + .24 * seed;
              transformed.y *= 1.17 + .28 * seed;
            } else {
              transformed.xz *= .84 + .29 * seed;
              transformed.y *= .67 + .32 * seed;
            }
          }
        }
      #endif`).replace("#include <project_vertex>", `
      #include <project_vertex>
      if (vSpray.z < 0.) {
        mvPosition.xy += vSpray.xy * (-.023 * vSpray.z);
        gl_Position = projectionMatrix * mvPosition;
      }`).replace("#include <shadowmap_vertex>", `
      #include <shadowmap_vertex>
      #if defined(USE_INSTANCING) && defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
        // Sample nearer the heel of the blade. A shadow now follows a
        // full tuft up into the sun instead of slicing across the tips.
        if (gouache && vSpray.z > .5 && abs(grassSpray.w) >= 1.) {
          // The bottom corners start below the soil. Pull them up too
          // so interpolation cannot put a dark seam across every root.
          float lift = transformed.y * instanceMatrix[1].y;
          vDirectionalShadowCoord[0] -= directionalShadowMatrix[0][1] * (.78 * lift - .025);
        }
      #endif`);
    shader.fragmentShader = FLOWER_PAINT + PAINT_STYLE + "varying vec3 vSpray; uniform sampler2D meadowSheet;\n" + shader.fragmentShader.replace("#include <color_fragment>", `
      #include <color_fragment>
      if ((animeRealism || gouache) && vSpray.z > .5) {
        vec4 ink = texture2D(meadowSheet, vSpray.xy);
        if (ink.a < .38) discard;
        if (gouache && vSpray.z > 4.5) {
          float wash = diffuseColor.r + .22 * diffuseColor.b + .17 * diffuseColor.g + .36 * ink.r;
          vec3 dark = mix(vec3(.021,.064,.066),vec3(.057,.134,.061),smoothstep(.31,.54,wash));
          vec3 light = mix(vec3(.147,.249,.051),vec3(.304,.392,.105),smoothstep(.78,1.1,wash));
          diffuseColor.rgb = mix(dark,light,smoothstep(.573,.639,wash)) * (.63 + .46 * ink.r);
        } else if (gouache) {
          diffuseColor.rgb = flowerPaint(diffuseColor.rgb, ink.rgb, vSpray.z);
        } else {
          diffuseColor.rgb *= .54 + .87 * ink.r;
          vec3 petal = vSpray.z < 1.5 ? vec3(.52,.36,.94) : vec3(.96,.94,.86);
          if (vSpray.z > 3.5) petal *= (vSpray.z - 4.) * (gl_FrontFacing ? 1. : .62);
          else if (vSpray.z > 2.5) petal = vec3(.98,.68,.08);
          petal = mix(petal, vec3(.98,.49,.025), ink.b) * (.48 + .57 * ink.r);
          diffuseColor.rgb = mix(diffuseColor.rgb, petal, ink.g);
        }
      }`).replace("#include <lights_fragment_end>", `
      #include <lights_fragment_end>
      // Scattered skylight between the leaves softens the shadow edge.
      if (animeRealism) reflectedLight.indirectDiffuse += max(vec3(0.),
        reflectedLight.indirectDiffuse * vec3(.73,.52,.24) - .19 * reflectedLight.directDiffuse);
      `).replace("#include <opaque_fragment>", MEADOW_LIGHT + `
      #if NUM_DIR_LIGHTS > 0
        if (vSpray.z < 0.) {
          float r2 = dot(vSpray.xy,vSpray.xy);
          if (r2 > 1.) discard;
          vec3 glow = vec3(1.,.958,.724) * (.58 - .38 * vSpray.z - .24 * r2);
          outgoingLight = glow * (.07 + .93 * smoothstep(.64,2.38,directionalLights[0].color.r));
        }
      #endif
      #include <opaque_fragment>`);
  };
}
