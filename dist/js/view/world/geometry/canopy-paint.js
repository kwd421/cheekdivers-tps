// Lighting follows the rooted bough. Only the fine strokes inside its
// silhouette move; the cached sun view uses the unwarped cutout.
import { shaderTime } from "../../../engine/render/shader-basics.js";
import { oakSample, canopyWind, sprayWarp, crownWash, crownLobe } from "./canopy-ink.js";

const OAK_SAMPLE = oakSample("texture2D(map,sprayUv)", "diffuseColor");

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
      ${oak && !far ? `${crownLobe("cardOffset()")}` : ""}
      ${far ? "" : `
      // Slow front in the meadow's wind direction, then a faster flutter
      // per spray. Whole cycles at the shared shader clock's hour wrap.
      vec3 anchor = (modelMatrix * (instanceMatrix * vec4(position,1.))).xyz;
${canopyWind("vBough.w")}`}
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
${sprayWarp(oak)}
      }
      ${oak ? OAK_SAMPLE : "diffuseColor *= texture2D(map,sprayUv);"}
    #endif`);
  shader.fragmentShader = varying + "uniform bool gouache;\n" + shader.fragmentShader.replace("#include <normal_fragment_begin>", `
    #include <normal_fragment_begin>
    #if NUM_DIR_LIGHTS > 0
    if (gouache) {
      vec3 up = viewMatrix[1].xyz;
      vec3 sun = directionalLights[0].direction;
${crownWash(oak, far, "diffuseColor.rgb", "diffuseColor.g")}
    }
    #endif`);
}
