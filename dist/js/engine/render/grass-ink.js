import * as THREE from "three";
import { outlineColor } from "./actors/outline.js";

const VARYING = "varying vec3 vGrassInk;\n";
const VERTEX = `
#include <project_vertex>
vGrassInk = vec3(grassBladeEdges, isOrthographic ? 1.0 : 1.0 - smoothstep(46.0, 66.0, -mvPosition.z));
`;
const FRAGMENT = `
// Two barycentric coordinates measure from the two sides that meet at the tip.
// Cap the pixel-width stroke on narrow blades and fade it as they go subpixel.
vec2 grassPixel = fwidth(vGrassInk.xy);
vec2 grassWidth = min(vec2(0.19), 0.85 * grassPixel);
vec2 grassAA = clamp(0.45 * grassPixel, vec2(0.0001), vec2(0.09));
vec2 grassSides = 1.0 - smoothstep(grassWidth - grassAA, grassWidth + grassAA, vGrassInk.xy);
float grassHeight = 1.0 - vGrassInk.x - vGrassInk.y;
float grassCoverage = 1.0 - smoothstep(0.42, 1.0, max(grassPixel.x, grassPixel.y));
float grassInk = max(grassSides.x, grassSides.y) * smoothstep(0.06, 0.34, grassHeight) * grassCoverage * vGrassInk.z;
gl_FragColor.rgb = mix(gl_FragColor.rgb, grassInkColor, 0.72 * grassInk);
#include <tonemapping_fragment>
`;

// Install on a non-indexed blade geometry ordered root, root, tip per triangle.
// The edge coordinates go through the same projection as the bent blade.
export function applyGrassInk(material, geometry) {
  const edges = new Uint8Array(geometry.attributes.position.count * 2);
  for (let i = 0; i < edges.length; i += 6) {
    edges[i] = 255;
    edges[i + 3] = 255;
  }
  geometry.setAttribute("grassBladeEdges", new THREE.BufferAttribute(edges, 2, true));

  const color = outlineColor(material, geometry);
  const compile = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => `${key}-grass-ink`;
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    shader.uniforms.grassInkColor = { value: color };
    shader.vertexShader = "attribute vec2 grassBladeEdges;\n" + VARYING +
      shader.vertexShader.replace("#include <project_vertex>", VERTEX);
    shader.fragmentShader = "uniform vec3 grassInkColor;\n" + VARYING +
      shader.fragmentShader.replace("#include <tonemapping_fragment>", FRAGMENT);
  };
}
