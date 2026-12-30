// Lighting follows the rooted bough. Only the fine strokes inside its
// silhouette move; the cached sun view uses the unwarped cutout.
import { shaderTime, SHADER_TIME_PERIOD } from "../../../engine/render/shader-basics.js";

const frequency = cycles => (cycles * 2 * Math.PI / SHADER_TIME_PERIOD).toFixed(9);

// The painted leaves follow a ring around each stem. Close the repeated
// pinhole at the centre in both passes, keeping the outer gaps for sky.
const OAK_SAMPLE = `
      vec4 sprig = texture2D(map,sprayUv);
      if (gouache) {
        vec2 core = fract(sprayUv * 2.) - .5;
        float body = 1. - smoothstep(.008,.025,dot(core,core));
        sprig = mix(sprig, vec4(.721,.762,.676,1.), body * (1. - sprig.a));
      }
      diffuseColor *= sprig;`;

export function paintCanopy(shader, oak, far, depth) {
  if (depth) {
    if (oak && !far) shader.fragmentShader = "uniform bool gouache;\n" + shader.fragmentShader
      .replace("#include <map_fragment>", `
        #ifdef USE_MAP
          vec2 sprayUv = vMapUv;
          ${OAK_SAMPLE}
        #endif`);
    return;
  }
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
      ${oak ? OAK_SAMPLE : "diffuseColor *= texture2D(map,sprayUv);"}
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
      vec3 bands = smoothstep(vec3(.247,.518,.834)-soft,vec3(.247,.518,.834)+soft,vec3(wash));
      vec3 low = vec3(.022,.063,.091), mid = vec3(.047,.151,.096);
      vec3 high = vec3(.133,.305,.059), tip = vec3(.38,.541,.102);
      vec3 pigment = mix(mix(mix(low,mid,bands.x), high,bands.y), tip,bands.z);
      ${oak ? "" : "pigment = pigment * vec3(.65,.86,1.14) + vec3(.014,.019,.016);"}
      float warm = vCrown.y;
      pigment *= vec3(1.+.39*warm, 1.+.09*warm, 1.-.30*warm);
      diffuseColor.rgb = pigment * (.844 + .19 * leaf + .105 * outer);
    }
    #endif`);
}
