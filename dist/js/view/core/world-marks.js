import { rulesOf } from "../../content/games/rules-of.js";

// Marks standing in the world that are drawn without a depth test: a heavy
// shot's star, a blow's star, the X where an enemy fell, a blast's muffin, a
// pattern's beam. From above nothing but a wall's top stands before them, so
// they are drawn over everything. Where the camera's picture is the sight
// (rules wholeView, third person) she or a wall may stand between, so there
// they take the depth test as any other thing does, drawn `lift` metres (and
// `share` of their own size) nearer than they stand: the body, gun or cloud
// they belong to does not cut them.
export const marksStandInWorld = (raid) => Boolean(raid && rulesOf(raid.ai.map).wholeView);

export function standInWorld(material, lift, share = 0) {
  material.depthTest = true;
  const before = material.onBeforeCompile, key = material.customProgramCacheKey();
  material.onBeforeCompile = function (shader, renderer) {
    before.call(this, shader, renderer);
    Object.assign(shader.uniforms, { markLift: { value: lift }, markShare: { value: share } });
    // As near as just before the camera's own near plane, never through it.
    shader.vertexShader = "uniform float markLift, markShare;\n" + shader.vertexShader.replace(/}\s*$/, `
  float markNear = projectionMatrix[3][2] / (projectionMatrix[2][2] - 1.0);
  float markSize = length(modelMatrix[0].xyz);
  #ifdef USE_INSTANCING
    markSize *= length(instanceMatrix[0].xyz);
  #endif
  vec4 markClip = projectionMatrix * vec4(mvPosition.xy, min(mvPosition.z + markLift + markShare * markSize, -1.01 * markNear), 1.0);
  if (mvPosition.z < -markNear) gl_Position.z = markClip.z / markClip.w * gl_Position.w;
}`);
  };
  material.customProgramCacheKey = () => key + "|world-mark";
  return material;
}

// defineRuntimeObject's `prepared`: the pool's marks at load, before their
// programs are made.
export const preparedInWorld = (lift) => (objects, raid) => {
  if (!marksStandInWorld(raid)) return;
  const done = new Set();
  for (const root of objects) root.traverse((o) => {
    if (!o.material || done.has(o.material)) return;
    done.add(o.material);
    standInWorld(o.material, lift);
  });
};
