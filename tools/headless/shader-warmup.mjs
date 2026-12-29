import { openGame } from "./harness.mjs";

// --bloom also exercises the glow/postprocessing programs during real calls.
const light = process.argv.includes("--light");
const game = await openGame(light ? { width: 960, height: 540 } : {});
let failed = false;
try {
  const bloom = process.argv.includes("--bloom");
  if (light) await game.setGraphics({ bloom, fpsCap: 60, resolution: 540, shadowQuality: "low", antialias: false });
  else if (bloom) await game.setGraphics({ bloom });
  await game.send("Page.addScriptToEvaluateOnNewDocument", { source: `
    const push = Array.prototype.push, used = new WeakSet();
    window.__lateShaderFirstUses = new Set();
    window.addEventListener("error", event => console.log("[shader test exception]", event.error?.stack || event.message));
    window.addEventListener("unhandledrejection", event => console.log("[shader test exception]", event.reason?.stack || event.reason));
    // Catch programs when three caches them, before any getUniforms call.
    Array.prototype.push = function (...items) {
      for (const program of items) {
        if (!program?.getUniforms || !program.isReady || !program.cacheKey) continue;
        const getUniforms = program.getUniforms;
        program.getUniforms = function (...args) {
          if (!used.has(program)) {
            used.add(program);
            if (window.__reedlineRaid && !document.querySelector(".raid-preparation"))
              window.__lateShaderFirstUses.add(program);
          }
          return getUniforms.apply(this, args);
        };
      }
      return push.apply(this, items);
    };
    // A checked step: run the action, then for a while (seconds) draw and
    // flag every program new or used for the first time since loading.
    // Programs by object, not key: one released and linked again (a
    // material disposed after each blast) is a new program, a hitch each time.
    window.__makeStep = (renderer, scene, known, failures, keepAlive = () => {}) => {
      const step = async (name, action, seconds = 1) => {
        let value;
        try { value = await action(); } catch (error) { throw new Error(name + ": " + error.message); }
        const until = performance.now() + seconds * 1000;
        do {
          keepAlive();
          await new Promise(resolve => requestAnimationFrame(resolve));
          for (const program of renderer.info.programs) {
            const firstUse = window.__lateShaderFirstUses.delete(program), isNew = !known.has(program);
            if (known.has(program) && !firstUse) continue;
            known.add(program);
            const source = renderer.getContext().getShaderSource(program.vertexShader) || "";
            const paths = [];
            scene().traverse(object => {
              for (const material of [].concat(object.material || [])) {
                if (!renderer.properties.get(material).programs?.has(program.cacheKey)) continue;
                const path = [];
                for (let node = object; node; node = node.parent)
                  path.unshift(node.name || node.type + "[" + (node.parent?.children.indexOf(node) ?? 0) + "]");
                paths.push(path.join("/"));
              }
            });
            failures.push({ step: name, firstUse, isNew, key: program.cacheKey.split(",").slice(-6, -2).join(",") + (program.cacheKey.includes(",uv,") ? " uv" : ""), shaderType: source.match(/#define SHADER_TYPE[^\\n]*/)?.[0] || "unknown", paths });
          }
        } while (performance.now() < until);
        step.count++;
        return value;
      };
      step.count = 0;
      return step;
    };
    // The first combat effects must already have been linked during loading.
    window.__combatSteps = async (step, combat, at) => {
      const blastAt = () => ({ x: at.x, y: at.y + 0.2, z: at.z });
      for (let i = 0; i < 4; i++) await step("fire " + (i + 1), () => combat.active?.runtime.fire());
      await step("explode", () => combat.grenades.explode(blastAt()));
      await step("explode again", () => combat.grenades.explode(blastAt()));
      await step("throw grenade", () => { combat.grenades.hold(); combat.grenades.throw(); combat.grenades.cancel(); }, 4);
      combat.freeFire = true;
      // A call: its beacon thrown, still, its laser, cast and blasts (the fleet's warps and warp-out too).
      for (const [kind, seconds] of [["sionSnipe", 8], ["sionFleet", 16]])
        await step("call " + kind, () => { combat.grenades.hold(kind, "call"); combat.grenades.throw(); }, seconds);
    };
    // Four corners and the middle of the fixed shadow casters (x, z).
    window.shadowSpots = (group) => {
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      group.updateMatrixWorld(true);
      group.traverse(o => {
        if (!o.isMesh) return;
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        const b = o.geometry.boundingBox, e = o.matrixWorld.elements;
        for (const x of [b.min.x, b.max.x]) for (const z of [b.min.z, b.max.z]) {
          const wx = e[0] * x + e[8] * z + e[12], wz = e[2] * x + e[10] * z + e[14];
          x0 = Math.min(x0, wx); x1 = Math.max(x1, wx); z0 = Math.min(z0, wz); z1 = Math.max(z1, wz);
        }
      });
      return [["min-min", x0, z0], ["min-max", x0, z1], ["max-min", x1, z0], ["max-max", x1, z1], ["middle", (x0 + x1) / 2, (z0 + z1) / 2]];
    };
  ` });
  await game.openDeck({ flags: "mainthread&ai-log" });
  await game.equipCalls(["sionFleet"]);
  const { id: map } = await game.deploy();
  const result = await game.evaluate(String.raw`(async () => {
    const r = reedline, health = r.state().player.health, renderer = window.__reedlineRaid.render.renderer;
    const known = new Set(renderer.info.programs), failures = [];
    // Shots and blasts keep landing; top up health so the raid keeps running.
    const step = window.__makeStep(renderer, () => window.__reedlineRaid.render.scene, known, failures, () => r.player.setHealth(health));
    const initial = r.state(), enemy = initial.enemies.find(e => e.alive);
    if (!enemy) throw new Error("no living enemy");
    const p = initial.player;
    const nearby = [];
    for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 8) {
      const x = p.x + Math.cos(angle) * 5, z = p.z + Math.sin(angle) * 5;
      if (r.canStand(x, z)) nearby.push({ x, z });
    }
    if (!nearby.length) throw new Error("no safe nearby enemy position");
    const at = await step("enemy teleport", () => r.enemy.teleport(enemy.id, nearby[0].x, nearby[0].z));
    await step("aimAt", () => r.aimAt(at.x, at.y + 0.9, at.z));
    await step("dissolve enemy", () => r.fx.dissolve("nearestEnemy"));
    await step("dissolve player in", () => r.fx.dissolve("player", { reverse: true }));
    await step("aim at the enemy", () => r.aimAt(at.x, at.y + 0.9, at.z));
    await window.__combatSteps(step, window.__reedlineRaid.combat, at);
    await step("reload", () => r.press("KeyR"));
    await step("enemy kill", () => r.enemy.kill(enemy.id));
    await step("KeyL", () => r.press("KeyL"));
    await step("Tab open", () => r.press("Tab"));
    await step("Tab close", () => r.press("Tab"));
    await step("freezeAll", () => r.enemy.freezeAll([]));
    const spots = [];
    for (let radius = 1; radius <= 6 && spots.length < 3; radius++) {
      for (let angle = 0; angle < Math.PI * 2 && spots.length < 3; angle += Math.PI / 4) {
        const x = at.x + Math.cos(angle) * radius, z = at.z + Math.sin(angle) * radius;
        if (r.canStand(x, z) && initial.exits.every(exit => Math.hypot(x - exit.x, z - exit.z) > 4))
          spots.push({ x, z });
      }
    }
    if (spots.length < 3) throw new Error("no three safe teleport positions");
    for (const [i, spot] of spots.entries())
      await step("player teleport " + (i + 1), () => r.player.teleport(spot.x, spot.z));
    // The cached shadow area follows the player: at each corner of the
    // fixed casters and their middle it re-bakes, linking nothing new.
    for (const [name, x, z] of shadowSpots(window.__reedlineRaid.shadowCache.group))
      await step("shadow area " + name, () => r.player.teleport(x, z));
    return { steps: step.count, failures };
  })()`);
  if (result.failures.length) {
    failed = true;
    console.error(`shader-warmup FAIL ${map}:`, JSON.stringify(result.failures));
  } else {
    console.log(`shader-warmup ok ${map}: ${result.steps} steps, 0 new programs or late first uses`);
  }
  if (game.errors.length) throw new Error(game.errors.join("\n"));
} catch (error) {
  for (const message of game.errors) console.error(message);
  for (const message of game.logs.filter(line => line.startsWith("[shader test exception]"))) console.error(message);
  throw error;
} finally {
  await game.close();
}
process.exitCode = failed ? 1 : 0;
