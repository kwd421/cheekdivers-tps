import { glslValue, SHADER_TIME_PERIOD } from "../../../engine/render/shader-basics.js";
import { WOODLAND } from "../../../content/look/paint.js";

const frequency = cycles => (cycles * 2 * Math.PI / SHADER_TIME_PERIOD).toFixed(9);

// The painted leaves follow a ring around each stem. Close the repeated
// pinhole at the centre in both passes, keeping the outer gaps for sky.
export function oakSample(textureRead, color) {
  return `
      vec4 sprig = ${textureRead};
      if (gouache) {
        vec2 core = fract(sprayUv * 2.) - .5;
        float body = 1. - smoothstep(.008,.025,dot(core,core));
        sprig = mix(sprig, ${glslValue(WOODLAND.sprig)}, body * (1. - sprig.a));
      }
      ${color} *= sprig;`;
}

export function crownLobe(offset) {
  return `// Each cluster has its own sunlit shoulder, centred on the fork.
      vec3 lobe = vec3(0.,5.38,0.) + 2.15 * (position - crownFork.xyz) + ${offset};
      at = mix(at, lobe, .61);`;
}

export function canopyWind(target) {
  return `      float phase = dot(anchor.xz,vec2(.32,.21)) - foliageTime * ${frequency(WOODLAND.gustCycles)};
      float gust = sin(phase);
      float twist = sin(phase * 2. + dot(position,vec3(1.3,2.4,3.7)) - foliageTime * ${frequency(WOODLAND.flutterCycles)});
      ${target} = (${glslValue(WOODLAND.gust)} * gust + ${glslValue(WOODLAND.flutter)} * twist) * (1. - smoothstep(21.,46.,length(anchor-cameraPosition)));`;
}

export function sprayWarp(oak) {
  return `        vec2 local = ${oak ? "fract(vMapUv * 2.)" : "vMapUv"};
        // Zero shift on each tile edge, including internal atlas seams.
        vec2 edge = 4. * local * (1. - local);
        sprayUv.x += vBough.w * edge.x * edge.y * ${oak ? "(local.y - .35)" : "local.y"};`;
}

// up, sun, normal and the bough's radial vector share one orthonormal frame.
export function crownWash(oak, far, color, green) {
  return `      float height = dot(up, vBough.xyz);
      vec3 mass = vBough.xyz + up * .53;
      float outer = dot(mass, sun) * inversesqrt(.92 + dot(mass,mass));
      float leaf = smoothstep(${oak ? ".085,.785" : ".041,.518"}, ${green});
      float facing = dot(normal,sun);
      float wash = .422 + .22 * outer + .147 * facing + .064 * height + .34 * (leaf - .55);
      ${oak && !far ? `#ifdef USE_MAP
        // Shade a whole spray as a rounded mass. Radius follows the
        // curling leaves even when a card is planted upside down.
        vec2 lobe = fract(sprayUv * 2.) - .5;
        wash += .072 - .166 * smoothstep(.02,.189,dot(lobe,lobe));
      #endif` : ""}
      ${oak ? "" : "wash += .092 - .205 * min(0.,facing);"}
      ${far ? "wash += .036 - .05 * vCardTop.z;" : ""}
      // Three broken edges in the four pigments. Widen the transitions
      // when a clump is small enough to crawl on a subpixel pan.
      float soft = .021 + min(.083, .55 * fwidth(wash));
      vec3 bands = smoothstep(${glslValue(WOODLAND.bands)}-soft,${glslValue(WOODLAND.bands)}+soft,vec3(wash));
      vec3 low = ${glslValue(WOODLAND.low)}, mid = ${glslValue(WOODLAND.mid)};
      vec3 high = ${glslValue(WOODLAND.high)}, tip = ${glslValue(WOODLAND.tip)};
      vec3 pigment = mix(mix(mix(low,mid,bands.x), high,bands.y), tip,bands.z);
      ${oak ? "" : `pigment = pigment * ${glslValue(WOODLAND.pine)} + ${glslValue(WOODLAND.pineFill)};`}
      float warm = vCrown.y;
      pigment *= vec3(1.+.39*warm, 1.+.09*warm, 1.-.30*warm);
      ${color} = pigment * (.844 + .19 * leaf + .105 * outer);`;
}
