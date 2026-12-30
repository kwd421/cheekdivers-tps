// Lighting follows the rooted bough. Only the fine strokes inside its
// silhouette move; the cached sun view uses the unwarped cutout.
import { shaderTime, SHADER_TIME_PERIOD } from "../../../engine/render/shader-basics.js";

const frequency = cycles => (cycles * 2 * Math.PI / SHADER_TIME_PERIOD).toFixed(9);

export function paintCanopy(shader, oak, far) {
  const varying = "varying vec4 vBough;\n";
  if (!far) shader.uniforms.foliageTime = shaderTime;
  shader.vertexShader = varying + (far ? "" : "uniform float foliageTime;\n") + shader.vertexShader
    .replace("#include <project_vertex>", `
    vBough = vec4(0.);
    #ifdef USE_INSTANCING
    if (gouache) {
      vec3 at = transformed;
      ${oak && !far ? `// Each cluster has its own sunlit shoulder, centred on the fork.
      vec3 lobe = vec3(0.,5.38,0.) + 2.15 * (position - crownFork.xyz) + cardOffset();
      at = mix(at, lobe, .61);` : ""}
      ${far ? "" : `
      // Slow front in the meadow's wind direction, then a faster flutter
      // per spray. Whole cycles at the shared shader clock's hour wrap.
      vec3 anchor = (modelMatrix * (instanceMatrix * vec4(position,1.))).xyz;
      float phase = dot(anchor.xz,vec2(.32,.21)) - foliageTime * ${frequency(842)};
      float gust = sin(phase);
      float twist = sin(phase * 2. + dot(position,vec3(1.3,2.4,3.7)) - foliageTime * ${frequency(740)});
      vBough.w = (.054 * gust + .023 * twist) * (1. - smoothstep(21.,46.,length(anchor-cameraPosition)));`}
      // Shade the volume between neighbouring sprays together, even
      // when a card turns face-on or a needle is seen from below.
      vBough.xyz = vec3(at.x, at.y - ${oak ? "5.38" : "5.8"}, at.z);
      vBough.xyz = mat3(modelViewMatrix) * (mat3(instanceMatrix) * vBough.xyz) / max(.001,length(instanceMatrix[0].xyz));
    }
    #endif
    #include <project_vertex>`);
  if (!far) shader.fragmentShader = shader.fragmentShader.replace("#include <map_fragment>", `
    #ifdef USE_MAP
      vec2 sprayUv = vMapUv;
      if (gouache) {
        vec2 local = ${oak ? "fract(vMapUv * 2.)" : "vMapUv"};
        // Zero shift on each tile edge, including internal atlas seams.
        vec2 edge = 4. * local * (1. - local);
        sprayUv.x += vBough.w * edge.x * edge.y * ${oak ? "(local.y - .35)" : "local.y"};
      }
      diffuseColor *= texture2D(map,sprayUv);
    #endif`);
  shader.fragmentShader = varying + "uniform bool gouache;\n" + shader.fragmentShader.replace("#include <normal_fragment_begin>", `
    #include <normal_fragment_begin>
    #if NUM_DIR_LIGHTS > 0
    if (gouache) {
      vec3 up = viewMatrix[1].xyz;
      vec3 sun = directionalLights[0].direction;
      float height = dot(up, vBough.xyz);
      vec3 mass = vBough.xyz + up * .53;
      float outer = dot(mass, sun) * inversesqrt(.92 + dot(mass,mass));
      float leaf = smoothstep(${oak ? ".085,.785" : ".041,.518"}, diffuseColor.g);
      float facing = dot(normal,sun);
      float wash = .385 + .223 * outer + .184 * facing + .058 * height + .315 * (leaf - .55);
      ${oak ? "" : "wash += .092 - .205 * min(0.,facing);"}
      ${far ? "wash += .036 - .05 * vCardTop.z;" : ""}
      // Three broken edges in the four pigments. Widen the transitions
      // when a clump is small enough to crawl on a subpixel pan.
      float soft = .032 + min(.095, .6 * fwidth(wash));
      vec3 bands = smoothstep(vec3(.18,.52,.863)-soft,vec3(.18,.52,.863)+soft,vec3(wash));
      vec3 low = vec3(.023,.089,.064), mid = vec3(.037,.147,.074);
      vec3 high = vec3(.075,.224,.065), tip = vec3(.206,.378,.082);
      vec3 pigment = mix(mix(mix(low,mid,bands.x), high,bands.y), tip,bands.z);
      ${oak ? "" : "pigment = pigment * vec3(.70,.87,1.04) + vec3(.012,.019,.016);"}
      float warm = vCrown.y;
      pigment *= vec3(1.+.27*warm, 1.+.063*warm, 1.-.19*warm);
      diffuseColor.rgb = pigment * (.76 + .385 * leaf + .093 * outer);
    }
    #endif`);
}
