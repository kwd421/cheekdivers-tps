// GPU time of each frame's draw, per pass, for the light profiler (the
// hitch record): one timer query per pass segment (the shadow map, each
// render target, the screen), as the full profiler's render probe splits
// them, so a record says which pass held a slow frame. The 7900GRE record
// had one total ("그리기 전체") that rose from 2 to 4-8 ms with the same
// draws, and could not say where. Each pass's draw calls and triangles go
// to frame.passes. Results arrive a few frames late, into the frame that
// drew them. Queries are kept and reused (no GL objects made mid-raid).
// Off while the full profiler (its render probe times passes) or the
// ?ai-log timer owns the query slot: timer queries cannot nest.
const SCREEN = "화면", SHADOW = "그림자";

export function installLightGpuTimer(render, profiler) {
  const renderer = render.renderer, gl = renderer.getContext(), info = renderer.info.render;
  let ext = null;
  try { ext = gl.getExtension("EXT_disjoint_timer_query_webgl2"); } catch { ext = null; }
  if (!ext) return () => {};
  const free = [], pending = [], names = new Map();
  let segment = null, segFrame = null, segPass = SCREEN, depth = 0, shadow = 0, calls = 0, triangles = 0, top = null;
  const active = () => profiler.light && !profiler.enabled && !render.gpuTimer && profiler.current && !gl.isContextLost();
  const targetPass = () => {
    const target = renderer.getRenderTarget();
    if (!target) return SCREEN;
    let name = names.get(target);
    if (!name) names.set(target, name = target.texture?.name || `렌더 타깃 ${target.width}×${target.height}`);
    return name;
  };
  const drawNames = new WeakMap();
  const drawName = (object) => {
    const target = targetPass();
    if (!object) return target;
    let byTarget = drawNames.get(object);
    if (!byTarget) drawNames.set(object, byTarget = new Map());
    let name = byTarget.get(target);
    if (!name) byTarget.set(target, name = `${target} · ${object.name || object.type}`);
    return name;
  };
  const close = () => {
    if (!segment) return;
    gl.endQuery(ext.TIME_ELAPSED_EXT);
    const row = segFrame.passes[segPass] ||= { calls: 0, triangles: 0, programs: 0, cpu: 0 };
    row.calls += info.calls - calls; row.triangles += info.triangles - triangles;
    pending.push(segment, segFrame, segPass);
    segment = null;
  };
  // fresh: a top-level render that resets the renderer's counts as it starts.
  const open = (name, fresh = false) => {
    close();
    segment = free.pop() || gl.createQuery();
    segFrame = profiler.current; segPass = name;
    calls = fresh ? 0 : info.calls; triangles = fresh ? 0 : info.triangles;
    gl.beginQuery(ext.TIME_ELAPSED_EXT, segment);
  };
  const switchTo = (name) => { if (segment && name !== segPass) { branch = null; open(name); } };
  // The wrappers take three's own arguments by name: a rest parameter would
  // make an array on every draw call, always on (several MB a minute).
  // GPU segments only inside three's render calls: CPU gaps between them are not GPU time.
  const render3 = renderer.render;
  renderer.render = function (scene, camera) {
    if (depth === 0 && !active()) return render3.call(this, scene, camera);
    // Each top-level draw its own row: the target, then what is drawn onto it.
    // The main scene is "본 화면 · Scene" with SMAA on (the frame target,
    // engine/core/frame-passes.js), else "화면 · Scene"; "화면 · Mesh" is a
    // full-screen pass onto the canvas.
    if (depth++ === 0) { top = scene; branch = null; open(drawName(top), renderer.info.autoReset); }
    try { return render3.call(this, scene, camera); } finally { if (--depth === 0) { close(); top = null; } }
  };
  // Inside the main scene's draw: a row per scene branch (its top node under
  // the scene: terrain, grass, actors, buildings, water...), so a record says
  // which things on screen took the GPU time, not just "the screen". A new
  // segment only where the branch changes between draws.
  const branches = new WeakMap(), rows = new Map();
  let branch = null;
  const branchOf = (object) => {
    let name = branches.get(object);
    if (name) return name;
    // The top node under the scene, and under an unnamed top (the map's
    // root) the node just below it ("Group › Fixed scenery"), with the
    // material's name: what was drawn (terrain, grass, a building, water).
    let top = object, below = null;
    while (top.parent && !top.parent.isScene) { below = top; top = top.parent; }
    const material = Array.isArray(object.material) ? object.material[0] : object.material;
    name = top.name || `${top.type} › ${below?.name || below?.type || object.type}`;
    if (!top.name && material?.name) name += ` · ${material.name}`;
    branches.set(object, name);
    return name;
  };
  const rowName = (pass, name) => {
    let byPass = rows.get(pass);
    if (!byPass) rows.set(pass, byPass = new Map());
    let row = byPass.get(name);
    if (!row) byPass.set(name, row = `${pass} › ${name}`);
    return row;
  };
  const drawBuffer = renderer.renderBufferDirect;
  renderer.renderBufferDirect = function (camera, scene, geometry, material, object, group) {
    if (segment && !shadow && top === render.scene) {
      const name = branchOf(object);
      if (name !== branch) { branch = name; open(rowName(drawName(top), name)); }
    }
    return drawBuffer.call(this, camera, scene, geometry, material, object, group);
  };
  const shadowMap = renderer.shadowMap, shadowRender = shadowMap.render;
  shadowMap.render = function (lights, scene, camera) {
    if (!segment) return shadowRender.call(this, lights, scene, camera);
    shadow++;
    switchTo(SHADOW);
    try { return shadowRender.call(this, lights, scene, camera); } finally { shadow--; switchTo(drawName(top)); }
  };
  const setTarget = renderer.setRenderTarget;
  renderer.setRenderTarget = function (target, face = 0, level = 0) {
    const value = setTarget.call(this, target, face, level);
    if (segment && !shadow) switchTo(drawName(top));
    return value;
  };
  // Results that are ready, into their frames (called once a frame).
  return () => {
    if (!pending.length) return;
    if (gl.getParameter(ext.GPU_DISJOINT_EXT)) {
      for (let i = 0; i < pending.length; i += 3) free.push(pending[i]);
      pending.length = 0;
      return;
    }
    let done = 0;
    while (done < pending.length && gl.getQueryParameter(pending[done], gl.QUERY_RESULT_AVAILABLE)) {
      const frame = pending[done + 1], name = pending[done + 2];
      frame.gpu[name] = (frame.gpu[name] || 0) + gl.getQueryParameter(pending[done], gl.QUERY_RESULT) / 1e6;
      free.push(pending[done]);
      done += 3;
    }
    if (done) pending.splice(0, done);
  };
}
