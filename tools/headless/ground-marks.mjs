// Ground marks from the third-person camera: scorches, blast light and ship
// shadows 5, 15, 30 and 60 m ahead on a flat deck, a slope and at wall feet
// (or on the map's own ground), the camera tilting 0-40 degrees.
//   node build.mjs --dev-api
//   node tools/headless/ground-marks.mjs --out <folder> [--dist dist] [--seed 1] [--grounds flat,slope,wall,map]
// Per ground and tilt: the share of each mark's points that show (a frame
// with the marks against one without), and a hard edge's blur in pixels; then
// the draw's ms (submit, and with the GPU waited for) and calls with and
// without marks. Pictures at 0, 12, 28 and 40 degrees. A report tool (not in check.mjs).
import fs from "node:fs";
import path from "node:path";
import { openGame } from "./harness.mjs";
const argv = process.argv.slice(2), arg = (n, d) => { const i = argv.indexOf("--" + n); return i >= 0 ? argv[i + 1] : d; };
const out = arg("out", "ground-marks"), grounds = arg("grounds", "flat,slope,wall,map").split(",");
const width = 1920, height = 1200;

async function setUp() {
  const raid = window.__reedlineRaid, { render, combat } = raid, { renderer, scene } = render, gl = renderer.getContext();
  reedline.clock.manual(true); reedline.enemy.freezeAll([]);
  await reedline.step(30);
  // Hold the cloud field at the same instant across different load times.
  reedline.fx.shaderTime(1 - reedline.fx.shaderTime().seconds);
  const view = combat.grenades.view ?? combat.view.grenades, fx = view.fx, shadowOf = combat.supportCalls.view.fleet;
  // The bundle's own three classes, from the objects at hand.
  const base = (o) => Object.getPrototypeOf(o.constructor), Batch = fx.scorch.constructor, Group = fx.group.constructor;
  const Mesh = base(fx.scorch.mesh), BufferGeometry = base(fx.scorch.geometry), BufferAttribute = base(fx.scorch.mesh.instanceMatrix);
  const Basic = fx.scorch.material.constructor, V3 = render.target.constructor, Color = scene.fog.color.constructor;
  const EMBER = new Color(1, 0.55, 0.2), DARK = new Color(0, 0, 0);
  const eye = { x: raid.player.root.position.x, y: raid.player.root.position.y, z: raid.player.root.position.z };
  const size = render.size, DISTANCES = [5, 15, 30, 60];
  // A box w x h x d round its own middle.
  const box = (w, h, d) => {
    const g = new BufferGeometry(), p = [];
    for (const [a, b, c] of [[0, 1, 2], [1, 2, 0], [2, 0, 1]]) for (const s of [-1, 1]) {
      const corner = (u, v) => { const q = [0, 0, 0]; q[a] = s; q[b] = u * s; q[c] = v; return [q[0] * w / 2, q[1] * h / 2, q[2] * d / 2]; };
      p.push(...corner(-1, -1), ...corner(1, -1), ...corner(1, 1), ...corner(-1, -1), ...corner(1, 1), ...corner(-1, 1));
    }
    g.setAttribute("position", new BufferAttribute(new Float32Array(p), 3));
    g.computeVertexNormals();
    return g;
  };
  const solid = (w, h, d, x, y, z, color) => {
    const mesh = new Mesh(box(w, h, d), new Basic({ color })); mesh.position.set(x, y, z); return mesh;
  };
  const stage = new Group(); scene.add(stage);
  const scorch = new Batch(scene, fx.scorch.material.clone(), 16, { order: 0 }), light = new Batch(scene, view.groundGlow.material.clone(), 16, { order: 2 });
  // Keep the same warmed textured program for the sharp-edged control.
  const edge = new Batch(scene, fx.scorch.material.clone(), 16, { order: 0 });
  const white = document.createElement("canvas"); white.width = white.height = 1;
  const ctx = white.getContext("2d"); ctx.fillStyle = "white"; ctx.fillRect(0, 0, 1, 1);
  edge.material.map = new fx.scorch.material.map.constructor(white);
  // World calls project an instanced sheet. Only the warp view has an
  // individual mesh (and a warmMeshes sample) for each ship.
  const fleet = shadowOf.warp ? null : shadowOf.reserveFleet(DISTANCES);
  const sheet = fleet?.sheet, heading = scene.quaternion.clone().identity();
  const ships = sheet ? [] : DISTANCES.map(() => { const m = shadowOf.ship(shadowOf.texture, 0); m.opacity = 0.42;
    const source = shadowOf.warmMeshes()[0], mesh = source.clone(); mesh.material = m; m.fog = false; mesh.frustumCulled = false; scene.add(mesh); return mesh; });
  const geometries = [...shadowOf.geometries.values()];
  let yaw = 0, ground = "flat", at = null, slope = 0, pitchNow = 0;
  const heightOf = (x, z) => ground === "map" ? raid.query.floorHeightAt(x, z) : at.y + Math.tan(slope) * -(z - at.z);
  // The lane runs away from the camera (yaw 0: along -z).
  const place = (what) => {
    for (const b of [scorch, light, edge]) b.clear();
    sheet?.clear();
    for (const s of ships) s.visible = false;
    const list = [];
    DISTANCES.forEach((d, i) => {
      const spot = (side) => { const x = at.x - Math.sin(yaw) * d + Math.cos(yaw) * side, z = at.z - Math.cos(yaw) * d - Math.sin(yaw) * side;
        return new V3(x, heightOf(x, z) + 0.02, z); };
      if (what === "marks") {
        const a = spot(-Math.min(3, d * 0.36)), b = spot(Math.min(3, d * 0.36)), half = d < 10 ? 1.2 : 2.2;
        scorch.stamp(a, half, DARK, 0.85, i); light.stamp(b, half * 1.2, EMBER, 1, 0);
        list.push({ kind: "scorch", d, at: a, r: half * 0.5 }, { kind: "light", d, at: b, r: half * 0.4 });
      } else if (what === "edge") { const a = spot(0), half = Math.max(1.2, d * 0.06); edge.stamp(a, half, DARK, 1, 0); list.push({ kind: "edge", d, at: a, r: half }); }
      else if (what === "ships") {
        const a = spot(0), index = i * 3 + 1;
        if (sheet) {
          const [, u, v, u1, v1, aspect] = fleet.escorts[index % fleet.escorts.length];
          sheet.add(a, heading, new V3(4.5 * aspect, 1, 4.5), DARK, 0.42, u, v, u1, v1);
        } else {
          const s = ships[i]; s.geometry = geometries[index % geometries.length];
          s.visible = true; s.position.copy(a); s.scale.set(9, 1, 9); s.rotation.y = 0; s.updateMatrixWorld(true);
        }
        list.push({ kind: "ship", d, at: a, r: 1 });
      }
    });
    for (const b of [scorch, light, edge]) b.flush();
    sheet?.flush();
    return list;
  };
  const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
  const aim = (pitch) => {
    pitchNow = pitch; render.yaw = yaw; render.elevation = pitch * Math.PI / 180; render.size = size;
    render.target.set(at.x + 0.6, at.y + 1.3, at.z); render.resize();
  };
  const draw = () => { aim(pitchNow); render.render(raid.player.root.position); };
  const read = () => { draw(); gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels); return pixels.slice(); };
  const toPixel = (p) => { const q = p.clone().project(render.camera); return q.z > 1 || Math.abs(q.x) > 0.98 || Math.abs(q.y) > 0.98 ? null
    : [Math.floor((q.x * 0.5 + 0.5) * gl.drawingBufferWidth), Math.floor((q.y * 0.5 + 0.5) * gl.drawingBufferHeight)]; };
  const lum = (px, x, y) => { const i = (y * gl.drawingBufferWidth + x) * 4; return px[i] + px[i + 1] + px[i + 2]; };
  window.groundMarks = {
    stage(kind) {
      stage.clear(); ground = kind; slope = kind === "slope" ? 12 * Math.PI / 180 : 0;
      raid.player.root.visible = false;
      at = kind === "map" ? { x: eye.x, y: raid.query.floorHeightAt(eye.x, eye.z), z: eye.z } : { x: eye.x, y: eye.y + 60, z: eye.z };
      if (kind === "map") { // the openest way from the start
        let best = -1;
        for (let a = 0; a < 24; a++) { const turn = a * Math.PI / 12; let run = 0;
          for (let d = 2; d < 70; d += 2) { const y = raid.query.floorHeightAt(eye.x - Math.sin(turn) * d, eye.z - Math.cos(turn) * d); if (Math.abs(y - at.y) > 0.05 + d * 0.06) break; run = d; }
          if (run > best) best = run, yaw = turn; }
        return { run: best, yaw };
      }
      yaw = 0;
      const deck = solid(90, 0.4, 260, at.x, at.y - 0.2, at.z - 60, 0xb9c0c6);
      if (slope) { deck.position.y = at.y - 0.2 / Math.cos(slope) + Math.tan(slope) * 60; deck.rotation.x = slope; }
      stage.add(deck);
      // Low walls near by, so each foot shows over the one before.
      if (kind === "wall") DISTANCES.forEach((d, i) => { const h = [0.5, 0.6, 0.6, 3][i]; stage.add(solid(d < 10 ? 7 : 12, h, 0.5, at.x, at.y + h / 2, at.z - d - 0.85, 0x8d979f)); });
      stage.traverse(o => { o.updateMatrix(); o.updateMatrixWorld(true); });
      return null;
    },
    show(what, pitch) { pitchNow = pitch; place(what); draw(); },
    // The share of each mark's points that changed the picture.
    visible(pitch) {
      pitchNow = pitch; const rows = [];
      for (const what of ["marks", "ships"]) {
        place("none"); const bare = read(), list = place(what), inked = read();
        for (const m of list) { let seen = 0, all = 0;
          for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
            const x = m.at.x + i * m.r / 2.2, z = m.at.z + j * m.r / 2.2, p = toPixel(new V3(x, heightOf(x, z), z)); if (!p) continue;
            all++; if (Math.abs(lum(bare, ...p) - lum(inked, ...p)) > 6) seen++; }
          rows.push([m.kind, m.d, all ? Math.round(100 * seen / all) : null]); }
      }
      return rows;
    },
    // A hard edge's blur across the view (10-90 % of its step), in pixels.
    blur(pitch) {
      pitchNow = pitch; place("none"); const bare = read(), list = place("edge"), inked = read();
      return list.map(m => { const a = toPixel(new V3(m.at.x - m.r, m.at.y, m.at.z)); if (!a) return [m.d, null];
        const px1 = toPixel(new V3(m.at.x, m.at.y, m.at.z)), reach = Math.max(8, Math.abs((px1?.[0] ?? a[0] + 40) - a[0])), v = [];
        for (let x = Math.max(0, a[0] - Math.min(reach, 60)); x < a[0] + Math.min(reach, 60); x++) v.push(lum(bare, x, a[1]) - lum(inked, x, a[1]));
        const top = Math.max(...v); if (top < 20) return [m.d, null];
        const i10 = v.findIndex(q => q > top * 0.1), i90 = v.findIndex(q => q > top * 0.9); return [m.d, i90 - i10]; });
    },
    cost(what, pitch, frames = 120) {
      pitchNow = pitch; place(what); const submit = [], finish = [], one = new Uint8Array(4);
      for (let i = 0; i < frames + 20; i++) { aim(pitch); const t = performance.now(); render.render(raid.player.root.position); const s = performance.now() - t;
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, one); if (i >= 20) submit.push(s), finish.push(performance.now() - t); }
      const mid = (a) => Number(a.sort((x, y) => x - y)[a.length >> 1].toFixed(2));
      return { submit: mid(submit), finish: mid(finish), calls: renderer.info.render.calls };
    },
    buffer: [gl.drawingBufferWidth, gl.drawingBufferHeight],
  };
  return window.groundMarks.buffer;
}

fs.mkdirSync(out, { recursive: true });
const game = await openGame({ dist: arg("dist", process.env.TPS_DIST || "dist"), width, height }), report = {};
try {
  await game.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false, screenWidth: width, screenHeight: height });
  await game.openDeck({ seed: Number(arg("seed", 1)), flags: "manual-clock&ai-log" });
  await game.deploy();
  await game.sleep(2500);
  report.buffer = await game.evaluate(`(${setUp})()`);
  for (const ground of grounds) {
    const rows = report[ground] = { lane: await game.evaluate(`groundMarks.stage("${ground}")`), visible: {}, blur: {} };
    for (let pitch = 0; pitch <= 40; pitch += 4) {
      rows.visible[pitch] = await game.evaluate(`groundMarks.visible(${pitch})`);
      rows.blur[pitch] = await game.evaluate(`groundMarks.blur(${pitch})`);
    }
    for (const pitch of [0, 12, 28, 40]) for (const what of ["marks", "ships"]) {
      const url = await game.evaluate(`(groundMarks.show("${what}", ${pitch}), window.__reedlineRaid.render.renderer.domElement.toDataURL("image/png"))`);
      fs.writeFileSync(path.join(out, `${ground}-${what}-${pitch}.png`), Buffer.from(url.split(",")[1], "base64"));
    }
    rows.cost = {};
    for (const pitch of [12, 28]) for (const what of ["none", "marks", "ships", "none", "marks", "ships"]) (rows.cost[`${what}@${pitch}`] ??= []).push(await game.evaluate(`groundMarks.cost("${what}", ${pitch})`));
  }
  report.errors = [...game.errors];
} finally { await game.close(); }
fs.writeFileSync(path.join(out, "report.json"), JSON.stringify(report, null, 1));
for (const ground of grounds) {
  const g = report[ground]; if (!g) continue;
  console.log(`== ${ground}`, JSON.stringify(g.lane ?? ""));
  for (const [pitch, rows] of Object.entries(g.visible)) console.log(String(pitch).padStart(3) + "deg  " + ["scorch", "light", "ship"].map(k => k + " " + rows.filter(r => r[0] === k).map(r => `${r[1]}m:${r[2] ?? "-"}`).join(" ")).join("  |  ") + "  |  blur px " + g.blur[pitch].map(r => r[1] ?? "-").join("/"));
  console.log(JSON.stringify(g.cost));
}
console.log("errors", report.errors?.length, report.errors?.slice(0, 3));
