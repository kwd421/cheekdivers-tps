import * as THREE from "three";
import { random } from "../../engine/lib/math/scalar.js";
import { canvasTexture } from "../../engine/world/materials.js";
import { cloudField } from "../../engine/render/cloud-field.js";
import { SPRAY_PAINT, FLOWER_PAINT } from "./gouache.js";
import { animeRealism, gouache } from "../../engine/core/scene-look.js";

// R is the sun-facing fold, G the petals, B the pollen. The two daisy
// heads and the four crossed sprays share a single cutout and mip chain.
let meadow;
function meadowSheet() {
  if (meadow || !globalThis.document) return meadow;
  const rng = random(8317);
  meadow = canvasTexture(768, 128, g => {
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
  });
  meadow.colorSpace = THREE.NoColorSpace;
  meadow.anisotropy = 1;
  meadow.userData.shared = true;
  return meadow;
}

// Eight rooted sprays in the same 16 triangles. LOD drops whole sprays.
export function meadowBlades(material) {
  const prior = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + "-meadow";
  material.onBeforeCompile = shader => {
    prior(shader);
    Object.assign(shader.uniforms, { animeRealism, gouache, meadowNoise: { value: cloudField().texture } });
    shader.uniforms.meadowSheet = { value: meadowSheet() };
    const varying = "varying vec3 vSpray; uniform bool gouache;\n";
    shader.vertexShader = SPRAY_PAINT + "\n" + varying + "attribute vec4 grassSpray; uniform bool animeRealism;\n" +
      shader.vertexShader.replace("#include <begin_vertex>", `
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
            float cover = gouache ? .53 * smoothstep(.39,1.23,abs(band)) : .35 * smoothstep(.72,1.34,abs(band));
            float flower = turf ? 0. : step(1. - cover, seed);
            float tile = 2. * flower + step(.5, fract(seed * 7.13));
            float tint = tile < 2.5 ? 2. : band > 0. ? 1. : 3.;
            if (gouache && flower > .5) tint = petalFamily(band, curl, fract(seed * 7.13));
            vSpray = vec3((tile + .5 + sign(grassSpray.w) * .494) / 6., tip, tint);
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
            if (gouache && turf) fan *= .92 + .59 * fract(seed * 8.36);
            transformed.xz = anchor + grassSpray.xz * (spread * fan * (1. - .21 * low));
            transformed.xz += tip * (1. - .57 * low) * (.092 * wind + (vec2(seed, fract(seed*13.7)) - .5) * .33);
            float size = mix(.68 + .46 * seed + .10 * curl - edge * (.23 - .12 * flower), .26 + .23 * seed, low);
            // The turf roots already follow the checked terrain tangent.
            // A deeper skirt cut the whole shaded heel off the short blades.
            transformed.y = grassSpray.y * (tip > .5 ? size : 1.);
            if (gouache && turf) transformed.y *= .84 + .64 * fract(seed * 3.7) + .22 * curl;
            if (turf) transformed = mix(transformed, vec3(grassBladeRoot.x, 0., grassBladeRoot.y), smoothstep(11., 19., dist));
            if (gouache) {
              vec2 station = (modelMatrix * (instanceMatrix * vec4(grassFoot.x,0.,grassFoot.y,1.))).xz;
              vColor.rgb = sprayPaint(station, tip, seed, grassWind.z, low);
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
              transformed.xz = grassBladeRoot / .52 + vec2(-dir.y,dir.x) * petal.x
                - dir * petal.y * (.69 + .26 * seed);
              transformed.y = grassSpray.z + petal.y * (.66 - .34 * seed - .19 * grassWind.z)
                + dot(uv,uv) * grassSpray.w * .20;
              vSpray = vec3((4.5 + step(.5,seed) + .49 * uv.x) / 6., .5 + .49 * uv.y,
                4. + .61 + .16 * seed + .18 * grassWind.z + dot(uv,vec2(.09,.13)));
              vColor.rgb = vec3(.58,.54,.45);
              if (gouache) vSpray.z = petalFamily(band, curl, seed);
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
      #endif`);
    shader.fragmentShader = FLOWER_PAINT + "\n" + varying + "uniform sampler2D meadowSheet;\n" + shader.fragmentShader.replace("#include <color_fragment>", `
      #include <color_fragment>
      if ((animeRealism || gouache) && vSpray.z > .5) {
        vec4 ink = texture2D(meadowSheet, vSpray.xy);
        if (ink.a < .38) discard;
        if (gouache) {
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
      `);
  };
}
