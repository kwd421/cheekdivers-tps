import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { openGame } from "./harness.mjs";

// Run once per development build, then run 'diff' and 'sweep'.
const modes = ["default", "furthest", "closest"];
const [variant, directory] = process.argv.slice(2);
if (!directory) throw new Error("Usage: node tools/headless/enemy-lod.mjs <before|after|diff|sweep> <output-directory>");
const output = (mode, variant) => path.join(directory, `${mode}-${variant}.png`);
async function capture(variant) {
  const game = await openGame({ width: 1920, height: 1080 });
  try {
    await game.send("Emulation.setDeviceMetricsOverride", {width:1920,height:1080,deviceScaleFactor:1,mobile:false});
    await game.setGraphics({resolution:"native", antialias:false, shadowQuality:variant === "sweep" ? "low" : "off",
      ambient:false, bloom:false, grass:0.5, fpsCap:240 });
    await game.openDeck({ flags: "manual-clock&ai-log" });
    await game.deploy();
    await game.evaluate(`(async () => {
      while (document.querySelector(".iris-wipe")) await new Promise(requestAnimationFrame);
    })()`);
    await game.evaluate(`((async () => {
      const t = __reedlineRaid, r = t.render, models = new Set(["Allet", "Layze", "Taida"]);
      const picked = t.ai.enemies.filter(e => e.root.children.some(n => models.has(n.name))).slice(0, 30);
      if (picked.length !== 30) throw new Error("Expected 30 elf enemies, got " + picked.length);
      const named = picked.map(e => [e, e.root.children.find(n => models.has(n.name))]);
      reedline.enemy.freezeAll();
      const p = reedline.player.teleport(-30, 60);
      reedline.aimAt(p.x + 5, 0.5, p.z);
      const draw = r.render.bind(r);
      r.render = () => {};
      const draws = {};
      for (const [e, visual] of named) visual.traverse(o => {
        if (!o.isMesh) return;
        const hook = o.onBeforeRender;
        o.onBeforeRender = function (...args) {
          hook.apply(this, args);
          const geo = args[3], group = args[5];
          const count = (group?.count ?? geo.index?.count ?? geo.attributes.position.count) / 3;
          const stats = draws[visual.name] ??= { body: 0, outline: 0, enemies: new Set() };
          stats[o.userData.outline ? "outline" : "body"] += count;
          stats.enemies.add(e.id);
        };
      });
      const place = (e, x, z) => {
        reedline.enemy.teleport(e.id, x, z);
        reedline.enemy.face(e.id, p.x, p.z);
        e.root.position.copy(e.position);
        e.root.visible = true;
        e.model.setVisualActive(true);
      };
      let poseTime = 100000;
      Object.defineProperty(performance, "now", {value: () => poseTime, configurable: true});
      const pose = () => {
        for (const [e] of named)
          e.model.setPose("walk", 0.8, {time:poseTime / 1000, walking:true, alert:true, stride:0.22});
      };
      await reedline.step(90);

      window.captureElves = async (mode) => {
        for (const e of t.ai.enemies) e.root.visible = false;
        const close = mode === "closest";
        const direction = close ? -1 : mode === "furthest" ? 1 : 0;
        if (direction) r.renderer.domElement.dispatchEvent(new WheelEvent("wheel", {deltaY: direction * 5000}));
        if (direction) await reedline.step(120);
        for (let i = 0; i < named.length; i++) {
          const [e] = named[i], a = i / named.length * 2 * Math.PI, d = 3.8 + (i % 3) * 2.3;
          place(e, p.x + Math.cos(a) * d * 1.35, p.z + Math.sin(a) * d * 0.9);
        }
        t.player.root.visible = !close;
        for (const e of t.ai.enemies) e.root.visible = !close && picked.includes(e);
        if (!close) r.target.set(p.x + Math.sin(r.yaw) * .93, p.y, p.z + Math.cos(r.yaw) * .93);
        if (close) {
          const displayed = [...models].map(name => named.find(([, visual]) => visual.name === name)[0]);
          const c = Math.cos(r.yaw), s = Math.sin(r.yaw);
          displayed.forEach((e,i) => {
            const side = (i - 1) * 1.05;
            place(e, p.x + c * side, p.z - s * side);
            reedline.enemy.face(e.id, p.x + s * 4, p.z + c * 4);
          });
          r.target.set(p.x, p.y + .78, p.z);
        }
        poseTime += 1000;
        pose();
        poseTime += 400;
        pose();
        for (const name of Object.keys(draws)) delete draws[name];
        draw();
        return {png:r.renderer.domElement.toDataURL("image/png").split(",")[1], size:r.size, zoom:r.camera.zoom,
          calls:r.renderer.info.render.calls, triangles:r.renderer.info.render.triangles, elves:
          Object.fromEntries(Object.entries(draws).map(([name, {body, outline, enemies}]) =>
            [name, {body, outline, enemies:enemies.size}]))};
      };
      window.sweepElfZoom = async () => {
        const wheel = deltaY => r.renderer.domElement.dispatchEvent(new WheelEvent("wheel", {deltaY}));
        const levels = named.map(([, visual]) => {
          let lod;
          visual.traverse(object => { if (object.isProjectedLod) lod = object; });
          if (!lod) throw new Error(visual.name + " has no projected LOD");
          return lod;
        });
        const alletIndex = named.findIndex(([, visual]) => visual.name === "Allet");
        const allet = named[alletIndex][0];
        place(allet, p.x + Math.cos(r.yaw) * 1.6, p.z - Math.sin(r.yaw) * 1.6);
        const source = r.renderer.domElement;
        const crop = document.createElement("canvas");
        crop.width = 320;
        crop.height = 280;
        const ctx = crop.getContext("2d");
        const sample = () => {
          const center = allet.root.position.clone();
          center.y += 0.8;
          center.project(r.camera);
          const x = Math.round((center.x + 1) * source.width / 2 - crop.width / 2);
          const y = Math.round((1 - center.y) * source.height / 2 - crop.height / 2);
          ctx.clearRect(0, 0, crop.width, crop.height);
          ctx.drawImage(source, -x, -y);
          return crop.toDataURL("image/png").split(",")[1];
        };
        const visibleModes = new Set();
        const samples = [];
        // Test the wheel in both directions at gameplay speed with dynamic shadows.
        draw();
        const lodPrograms = () => r.renderer.info.programs.filter(p => p.cacheKey.includes("-model-lod:"));
        const known = new Set(lodPrograms().map(program => program.id));
        for (const delta of [-5000, 5000]) {
          let lastAlletMode;
          // Frame 0 draws before the wheel turns.
          for (let frame = 0; frame <= 120; frame++) {
            if (frame === 1) wheel(delta);
            if (frame) await reedline.step(1);
            for (const [enemy] of named) enemy.root.visible = true;
            draw();
            for (const [index, lod] of levels.entries()) {
              // The drawn levels: one, or the two a fade band joins ("lod0+1").
              const shown = lod.levels.flatMap(({object}, level) => object.visible ? [level] : []);
              if (!shown.length || shown.length > 2 || shown[1] - shown[0] > 1)
                throw new Error("Drawn LODs " + shown.join(","));
              const mode = "lod" + shown.join("+");
              visibleModes.add(mode);
              if (index !== alletIndex) continue;
              if (mode !== lastAlletMode || shown.length > 1) samples.push({ direction: delta < 0 ? "in" : "out",
                frame, mode, size: r.size, png: sample() });
              lastAlletMode = mode;
            }
          }
        }
        return {modes:[...visibleModes].sort(), newPrograms:lodPrograms().filter(p => !known.has(p.id)).map(p => p.cacheKey), samples};
      };
    })())`);
    if (variant === "sweep") {
      await game.evaluate('captureElves("default")');
      const { samples, ...sweep } = await game.evaluate("sweepElfZoom()");
      fs.mkdirSync(directory, { recursive: true });
      for (const { direction, frame, mode, png } of samples)
        fs.writeFileSync(output(`sweep-${direction}-${String(frame).padStart(3, "0")}`, mode), Buffer.from(png, "base64"));
      console.log("wheel sweep", JSON.stringify({ ...sweep, samples: samples.map(({ png, ...frame }) => frame) }));
      // Both levels and the fade band, in order each way, with no program made.
      const order = ["lod1", "lod0+1", "lod0"];
      assert.deepEqual(sweep.modes, [...order].sort());
      assert.deepEqual(sweep.newPrograms, []);
      // Allet's modes run one way from end to end.
      for (const direction of ["in", "out"]) {
        const steps = samples.filter(frame => frame.direction === direction).map(frame => order.indexOf(frame.mode));
        const ends = direction === "in" ? [0, order.length - 1] : [order.length - 1, 0];
        assert.deepEqual([steps[0], steps.at(-1)], ends, direction);
        assert.ok(steps.every((step, i) => !i || (direction === "in" ? step >= steps[i - 1] : step <= steps[i - 1])), direction);
      }
    } else {
      fs.mkdirSync(path.dirname(output("default", variant)), { recursive: true });
      for (const mode of modes) {
        const { png, ...stats } = await game.evaluate(`captureElves(${JSON.stringify(mode)})`);
        console.log(mode, JSON.stringify(stats));
        fs.writeFileSync(output(mode, variant), Buffer.from(png, "base64"));
      }
    }
    if (game.errors.length) throw new Error(game.errors.join("\n"));
  } finally {
    await game.close();
  }
}

async function diff(mode) {
  const [before, after] = await Promise.all(["before", "after"].map(variant => loadImage(output(mode, variant))));
  const { width, height } = before;
  assert.equal(after.width, width);
  assert.equal(after.height, height);
  const canvas = createCanvas(width, height), ctx = canvas.getContext("2d");
  const pixels = img => {
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, width, height).data;
  };
  const a = pixels(before), b = pixels(after), result = ctx.createImageData(width, height);
  let changed = 0, above16 = 0, sum = 0;
  for (let pixel = 0; pixel < a.length; pixel += 4) {
    let peak = 0;
    for (let channel = pixel; channel < pixel + 3; channel++) {
      const delta = Math.abs(a[channel] - b[channel]);
      peak = Math.max(peak, delta);
      sum += delta;
      result.data[channel] = Math.min(255, delta * 4);
    }
    if (peak > 0) changed++;
    if (peak > 16) above16++;
    result.data[pixel + 3] = 255;
  }
  ctx.putImageData(result, 0, 0);
  fs.writeFileSync(output(mode, "diff"), canvas.toBuffer("image/png"));
  console.log(mode, { width, height, changed, above16, meanRgb: sum / (width * height * 3) });
}

if (variant === "diff") for (const mode of modes) await diff(mode);
else if (["before", "after", "sweep"].includes(variant)) await capture(variant);
else throw new Error("Pass before, after, diff, or sweep");
