import { creationSeal } from "../../engine/render/creation-seal.js";

// Development builds: a shader program linked after a raid or shelter left its
// preparation shield is a mid-play stall the warmup missed. Each one is a
// console.error, which fails every headless scenario (tools/headless/harness.mjs).
// Armed when the shield goes, disarmed when one comes up, the context is lost
// or a map loads without one (main.js loadMap). Callers gate creation for tree shaking.
export function createLateShaderGuard(render) {
  if (!globalThis.__REEDLINE_DEV_API__) return {};
  const renderer = render.renderer;
  let baseline = null, count = 0;
  function pathsFor(program) {
    const paths = [];
    render.scene.traverse(object => {
      if (paths.length >= 3 || !object.material) return;
      const materials = Array.isArray(object.material) ? object.material : [object.material];
      const uses = materials.some(material => {
        if (!renderer.properties.has(material)) return false;
        const programs = renderer.properties.get(material).programs;
        return programs && [...programs.values()].includes(program);
      });
      if (!uses) return;
      const parts = [];
      for (let node = object; node && parts.length < 6; node = node.parent)
        parts.push(node.name || node.type);
      paths.push(parts.reverse().join("/"));
    });
    return paths;
  }
  function shaderName(program) {
    const gl = renderer.getContext();
    for (const shader of [program.vertexShader, program.fragmentShader]) {
      if (!shader) continue;
      const source = gl.getShaderSource(shader) || "";
      const match = source.match(/^\s*#define\s+SHADER_(?:TYPE|NAME)\s+([^\r\n]+)/m);
      if (match) return match[1].trim();
    }
    return "";
  }
  const guard = {
    arm() {
      const programs = renderer.info.programs || [];
      baseline = new Set(programs.map(program => program.cacheKey));
      count = programs.length;
    },
    disarm() { baseline = null; },
    check() {
      if (!baseline) return;
      const programs = renderer.info.programs || [];
      if (programs.length === count) return;
      count = programs.length;
      for (const program of programs) {
        if (baseline.has(program.cacheKey)) continue;
        baseline.add(program.cacheKey);
        // Linked for an option the player turned on (creation-seal.js allow).
        if (creationSeal.allowedPrograms.has(program)) continue;
        console.error("[REEDLINE LATE SHADER] " + JSON.stringify({
          cacheKey: program.cacheKey.slice(0, 120),
          shader: shaderName(program),
          paths: pathsFor(program),
        }));
      }
    },
  };
  let shielded = false;
  new MutationObserver(() => {
    // The screen is up until it lifts (raid-preparation.js hide): its first
    // draw (the map photo, the river's passes) is still under the black iris.
    const now = Boolean(document.querySelector(".raid-preparation:not(.lifted)"));
    if (now === shielded) return;
    shielded = now;
    if (now) guard.disarm(); else guard.arm();
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  renderer.domElement.addEventListener("webglcontextlost", () => guard.disarm());
  const draw = render.render.bind(render);
  render.render = (...args) => {
    const result = draw(...args);
    guard.check();
    return result;
  };
  return guard;
}
