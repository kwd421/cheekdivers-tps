import * as THREE from "three";
import { SPROUT_TURN, drawSprays, SPRAY_SIZE, SPRAY_TILES as tiles } from "./meadow-sheet.js";
import { canvasTexture } from "../../engine/world/materials.js";
import { cloudField } from "../../engine/render/cloud-field.js";
import { SPRAY_PAINT, FLOWER_PAINT, sprayLeaf, SPRAY_SWEEP, SPRAY_TILE } from "./gouache.js";
import { MEADOW_LIGHT } from "./field-surfaces.js";
import { animeRealism, gouache, PAINT_STYLE, REALISM_STYLE } from "../../engine/core/scene-look.js";

let meadow;
function meadowSheet() {
  if (meadow || !globalThis.document) return meadow;
  meadow = canvasTexture(SPRAY_SIZE * tiles, SPRAY_SIZE, drawSprays);
  meadow.colorSpace = THREE.NoColorSpace;
  meadow.anisotropy = 1;
  meadow.userData.shared = true;
  return meadow;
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
    const varying = "varying vec3 vSpray;\n";
    shader.vertexShader = SPRAY_PAINT + "\n" + varying + PAINT_STYLE + REALISM_STYLE + "attribute vec4 grassSpray;\n" +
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
          float dist = length(patchAt - cameraPosition);
          // Cells overlap the whole fade band. Reject fully folded fans
          // before sampling the wind, pigment or live trample trail.
          if (dist >= 72. || (abs(grassSpray.w) > 2.5 && dist >= 30.)) {
            gl_Position = vec4(2., 2., 2., 1.);
            return;
          }
          float seed = fract(dot(grassBladeRoot, vec2(2.73,1.96)) + instanceMatrix[0].x + .47 * floor(abs(grassSpray.w)));
${SPRAY_SWEEP}
          grassWind = grassFront(patchAt.xz, curl, seed, abs(grassSpray.w) < 1. ? .39 : 0.);
          if (abs(grassSpray.w) >= 1.) {
            float tip = step(0., grassSpray.y);
            // Keep the surviving fans broad as smaller tufts drop out.
            // grass-bend folds the whole fan out over the last 28 m.
            float spread = 1. - .18 * smoothstep(12., 30., dist);
            bool turf = abs(grassSpray.w) > 2.5;
${SPRAY_TILE}
            // Reverse the sweep and change the reach per fan. The full
            // quad shares one seed, even when the roots bend or flatten.
            float tilt = fract(9.57 * seed) - .5;
            float hand = sign(grassSpray.w);
            if (gouache && tilt < 0.) hand = -hand;
            vSpray = vec3((tile + .5 + hand * .494) / ${tiles}., tip, tint);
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
              if (turf) fan = mix(.76,1.,tip) * (1.3 + .53 * fract(seed * 8.36));
              else fan *= 1.07 + .38 * tilt;
            }
            transformed.xz = anchor + grassSpray.xz * (spread * fan * (1. - .21 * low));
            transformed.xz += tip * (1. - .57 * low) * (.092 * wind + (vec2(seed, fract(seed*13.7)) - .5) * .33);
            float size = mix(.68 + .46 * seed + .10 * curl - edge * (.23 - .12 * flower), .26 + .23 * seed, low);
            // The turf roots already follow the checked terrain tangent.
            // A deeper skirt cut the whole shaded heel off the short blades.
            transformed.y = grassSpray.y * (tip > .5 ? size : 1.);
            if (gouache && turf && tip > .5) {
              // Let the outer leaves lie across the ground. The taller
              // inner tier rises through them along the same gust.
              float skirt = smoothstep(.43,.88,fract(seed * 4.58) + .28 * band);
              transformed.y = grassSpray.y * (.835 + .18 * seed + .108 * curl - .36 * skirt);
              transformed.xz += (.12 + .19 * skirt) * (anchor + .43 * wind);
            }
            if (gouache) {
              float reach = fract(seed * 17.11);
              transformed.y *= 1. + tip * (reach * .43 - .21 + .155 * tilt * hand);
              // Vary the shared heel instead of a straight slice.
              transformed.y -= (1. - tip) * (.003 + tilt * hand * .034);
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
${sprayLeaf("diffuseColor")}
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
