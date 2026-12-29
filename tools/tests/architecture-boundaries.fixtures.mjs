import assert from "node:assert/strict";
import fs from "node:fs";

// Fixture files live in memory (scan's read option), as do the mutated scanners. No product modules execute and no browser globals are installed.
export async function fixtures(scan, config, quiet = false) {
  let count = 0;
  const adapter = "actors/fixture-adapter.js";
  const roots = [...config.roots, adapter];
  const layerAllowed = { ...config.layerAllowed, [adapter]: "Fixture-only model adapter" };
  const base = new Map(config.roots.map(root => [root, ""]));
  base.set(adapter, "");
  base.set("engine/physics.js", 'import "jolt-physics/wasm-compat";');
  function check(label, changes = {}, expected = [], override = {}) {
    count++;
    const files = new Map([...base, ...Object.entries(changes)]);
    const read = relative => {
      if (!files.has(relative)) throw new Error(`${label}: missing fixture file ${relative}`);
      return files.get(relative);
    };
    // Most ROOTS are intentionally blank: layer fixtures isolate one target.
    const settings = { ...config, forbiddenFiles: config.forbiddenFiles,
      roots: roots.filter(root => !config.forbiddenFiles.includes(root) && !root.startsWith("engine/core/")),
      // Product exceptions reached only through real imports are absent from blank fixtures.
      read, ...override,
      layerAllowed: { ...Object.fromEntries(Object.entries(layerAllowed)
        .filter(([relative]) => roots.includes(relative) && !relative.startsWith("engine/core/"))),
        ...override.layerAllowed } };
    const result = scan("", settings);
    if (!expected.length) assert.deepEqual(result.violations, [], label);
    for (const message of expected)
      assert(result.violations.some(item => item.includes(message)), `${label}: missing ${message}`);
    return result;
  }
  const root = "rules/simulation/character-motion.js", helper = "rules/lib/helper.js";
  const indirect = target => ({ [root]: 'import "../lib/helper.js";',
    [helper]: `export * from "../../${target}";`, [target]: "" });
  const a = "rules/lib/a.js", b = "rules/lib/b.js", c = "rules/lib/c.js";
  const two = { [root]: 'import "../lib/a.js";', [a]: 'import "./b.js";', [b]: 'import "./a.js";' };
  const cycle = { files: [a, b], edges: [`${a} -> ${b}`, `${b} -> ${a}`],
    reason: "Fixture-only legacy cycle", removal: "E8 fixture" };
  check("Jolt and numeric adapters allowed");
  for (const expression of ["actor.root.position.x", "actor.root?.rotation.y", "actor.root.rotation.y = 1", "actor.root.quaternion", "actor.root.getWorldPosition(out)", 'actor["root"]["position"]'])
    check("actor transform " + expression, { [root]: `export function read(actor, out) { return ${expression}; }` }, [`${root}: actor Three transform`]);
  check("numeric actor position", { [root]: "export const at = actor => actor.motion.transform.position;" });
  check("global name as string data", { [root]: `export const timing = "window", key = 'history';` });
  check("global after string", { [root]: 'const a = "x"; window.alert(a);' }, [`${root}: browser global`]);
  check("global after quote in regex", { [root]: "const re = /'/; window.alert('x');" },
    [`${root}: browser global`]);
  check("global inside template", { [root]: 'const t = `"${window.location}"`;' }, [`${root}: browser global`]);
  // Strings are data: code inside them (eval) is a documented blind spot.
  check("global inside longer string", { [root]: 'const s = "window.x";' });
  check("global after URL string", { [root]: 'const u = "https://example.com"; window.alert(1);' },
    [`${root}: browser global`]);
  check("global between comment-like strings", { [root]: 'const a = "/*"; window.alert(1); const b = "*/";' },
    [`${root}: browser global`]);
  check("global in ternary", { [root]: "const x = true ? window : null;" }, [`${root}: browser global`]);
  check("spaced qualified global", { [root]: "globalThis .window.alert(1);" }, [`${root}: browser global`]);
  check("global after division", { [root]: "let count = 1; const r = count++ / window.innerWidth;" },
    [`${root}: browser global`]);
  check("global after statement regex", { [root]: "const ok = 1, v = ''; if (ok) /'/.test(v); window.alert('x');" },
    [`${root}: browser global`]);
  check("shadowed global name", { [root]: "const location = 1; export const at = location;" });
  check("import after import string", { [root]: 'const label = "import"; import "three";' },
    [`${root}: forbidden import three`]);
  check("import inside strings", { [root]: "const a = \"import 'three'\", b = `\nimport x from \"three\";\n`;" });
  check("global marker spelled in source", { [root]: 'export const t = "__BOUNDARY_GLOBAL_window", __boundary_x = 1;' });
  check("root-absolute import", { [root]: 'import "/dist/js/engine/input/input.js";' }, [`${root}: unfollowed import /dist/js/engine/input/input.js`]);
  check("bare package import", { [root]: 'import "lodash";' }, [`${root}: unfollowed import lodash`]);
  check("JSON and CSS imports", { [root]: 'import data from "../lib/d.json" with { type: "json" }; import "../lib/s.css";' },
    [`${root}: non-JS import ../lib/d.json`, `${root}: non-JS import ../lib/s.css`]);
  check("non-literal dynamic import", { [root]: 'const p = "../lib/helper.js"; import(p);' },
    [`${root}: dynamic import`]);
  check("global names as key, comment and regex", { [root]:
    "const o = { window: 1, history: 2 }; // window.alert(1)\n/* document */ const r = /window/g;" });
  check("unused layer exception", { [root]: 'import "../lib/plain.js";', "rules/lib/plain.js": "" },
    ["lib/plain.js: unused layer exception"], { layerAllowed: { "engine/platform/memory-storage.js": "",
      [adapter]: "", "rules/lib/plain.js": "fixture" } });
  check("allowed forbidden file", { [root]: 'import "../../view/combat/aim-rig-view.js";', "view/combat/aim-rig-view.js": "" },
    [], { layerAllowed: { "engine/platform/memory-storage.js": "", [adapter]: "",
      "view/combat/aim-rig-view.js": "fixture" } });
  check("transitive browser", { [root]: 'export * from "../lib/helper.js";', [helper]: "window;" },
    [`${helper}: browser global`]);
  for (const code of ["globalThis.document;", "globalThis?.localStorage;", "navigator;"])
    check("qualified/bare browser", { [root]: code }, [`${root}: browser global`]);
  check("dynamic import", { [root]: 'import("../lib/helper.js");' }, [`${root}: dynamic import`]);
  check("transitive three", { [root]: 'import "../lib/helper.js";', [helper]: 'import "three";' },
    [`${helper}: forbidden import three`]);
  check("contract Jolt forbidden", { "engine/contracts/physics.js": 'import "jolt-physics/wasm-compat";' },
    ["engine/contracts/physics.js: forbidden import jolt-physics/wasm-compat"]);
  check("physics three forbidden", { "engine/physics.js": 'import "three";' },
    ["engine/physics.js: forbidden import three", "unused import exception"]);
  check("other physics forbidden", { "engine/physics.js": 'import "jolt-physics/other";' },
    ["forbidden import jolt-physics/other", "unused import exception"]);
  check("browser exception used", { [root]: "window;" }, [], { allowed: { [root]: "Fixture only" } });
  check("unused browser exception", {}, ["unused exception"], { allowed: { [root]: "Fixture only" } });
  check("unreachable browser exception", {}, ["unreachable exception"], { allowed: { "lib/gone.js": "Fixture only" } });
  check("unreachable import exception", {}, ["unreachable import exception"],
    { importAllowed: { ...config.importAllowed, "lib/gone.js": ["three"] } });
  check("unreachable layer exception", {}, ["unreachable layer exception"],
    { layerAllowed: { ...layerAllowed, "actors/gone.js": "Fixture only" } });
  for (const target of ["main.js", ...["game", "core", "world", "audio", "fx", "dev", "lab"]
    .map(dir => `${dir}/x.js`), "actors/y.js", "engine/platform/browser-storage.js", "rules/platform/pack-choice.js",
    ...config.forbiddenFiles])
    check(`reverse ${target}`, indirect(target), [`${target}: reverse dependency`]);
  for (const target of Object.keys(layerAllowed))
    check(`adapter ${target}`, indirect(target), [], { layerAllowed: { "engine/platform/memory-storage.js": "",
      [adapter]: "", [target]: layerAllowed[target] } });
  check("layer allowance does not permit browser access", { "engine/platform/memory-storage.js": "window;" },
    ["engine/platform/memory-storage.js: browser global"]);
  check("layer allowance does not permit Three", { [adapter]: 'import "three";' },
    [`${adapter}: forbidden import three`]);
  check("new two-cycle", two, ["new or changed cycle:"]);
  check("self import", { [root]: 'import "./character-motion.js";' }, ["new or changed cycle:"]);
  check("known two-cycle exact", two, [], { knownCycles: [cycle] });
  check("known self-cycle", { [root]: 'import "./character-motion.js";' }, [],
    { knownCycles: [{ files: [root], edges: [`${root} -> ${root}`], reason: "Fixture", removal: "E8" }] });
  check("expanded cycle", { ...two, [b]: 'import "./a.js"; import "./c.js";', [c]: 'import "./a.js";' },
    ["new or changed cycle:", "stale known cycle:"], { knownCycles: [cycle] });
  check("same members added edge", { ...two, [a]: 'import "./b.js"; import "./a.js";' },
    ["new or changed cycle:", "stale known cycle:"], { knownCycles: [cycle] });
  const three = { ...two, [b]: 'import "./c.js";', [c]: 'import "./a.js";' };
  const triangle = { files: [a, b, c], edges: [`${a} -> ${b}`, `${b} -> ${c}`, `${c} -> ${a}`],
    reason: "Fixture triangle", removal: "E8 fixture" };
  check("known triangle", three, [], { knownCycles: [triangle] });
  check("same members nonself chord", { ...three, [a]: 'import "./b.js"; import "./c.js";' },
    ["new or changed cycle:", "stale known cycle:"], { knownCycles: [triangle] });
  check("disappeared cycle", { ...two, [b]: "" }, ["stale known cycle:"], { knownCycles: [cycle] });
  check("acyclic diamond", { ...two, [a]: 'import "./b.js"; import "./c.js";',
    [b]: 'import "./c.js";', [c]: "" });
  if (!quiet) console.log("architecture-boundaries fixtures ok", count, "cases");
}

export function ledgerFixtures(scanLedger) {
  const neutral = "lib/neutral.js", game = "game/rules.js", bridge = "adapters/bridge.js";
  const ledger = {
    [neutral]: { layer: "엔진 중립 기반", card: null },
    [game]: { layer: "게임", card: null },
    [bridge]: { layer: "구현 어댑터", card: null },
  };
  const cases = [
    ["actor root outside ROOTS", { "rules/unlisted.js": "export const at = actor => actor.root.position;" },
      { "rules/unlisted.js": { layer: "게임", card: null } }, "rules/unlisted.js: actor Three transform"],
    ["unregistered file outside ROOTS", { "dev/unregistered.js": "" }, {},
      "dev/unregistered.js: missing ledger entry"],
    ["direct neutral-to-game import", { [neutral]: 'import "../game/rules.js";', [game]: "" },
      ledger, `${neutral} -> ${game}: neutral-to-game import path: ${neutral} -> ${game}`],
    ["indirect neutral-to-game re-export", {
      [neutral]: 'import "../adapters/bridge.js";',
      [bridge]: 'export * from "../game/rules.js";', [game]: "",
    }, ledger, `${neutral} -> ${game}: neutral-to-game import path: ${neutral} -> ${bridge} -> ${game}`],
  ];
  for (const [label, source, entries, expected] of cases) {
    const files = new Map(Object.entries(source));
    const result = scanLedger("", { files: [...files.keys()].sort(),
      ledger: Object.fromEntries([...files.keys()].filter(file => Object.hasOwn(entries, file))
        .map(file => [file, entries[file]])), read: relative => files.get(relative) });
    assert.deepEqual(result.violations, [expected], label);
  }
  console.log("architecture-boundaries ledger fixtures ok", cases.length, "cases");
}

export function engineFixtures(scanEngine) {
  const file = "engine/world/fixture.js";
  const cases = [
    ["engine to engine", 'import "../lib/a.js"; import "../../engine/core/b.js";', []],
    ["engine package", 'import * as THREE from "three";', []],
    ...["rules/simulation/x.js", "view/game/x.js", "content/pack.js", "ui/core/x.js", "tools/lab/x.js",
      "game/x.js", "main.js"].map(target => [`engine to ${target}`, `import "../../${target}";`,
      [`${file} -> ${target}: engine imports outside engine/`]]),
    ["engine re-export", 'export { a } from "../../rules/simulation/x.js";',
      [`${file} -> rules/simulation/x.js: engine imports outside engine/`]],
    ["engine dynamic import", 'export const load = () => import("./a.js");', [`${file}: engine dynamic import`]],
    ["engine computed import", "export const load = name => import(name);", [`${file}: engine dynamic import`]],
  ];
  for (const [label, source, expected] of cases) {
    const files = { [file]: source, "rules/simulation/x.js": 'import "../../engine/world/fixture.js";' };
    const result = scanEngine("", { files: Object.keys(files), read: relative => files[relative] });
    assert.deepEqual(result.violations, expected, label);
  }
  console.log("architecture-boundaries engine fixtures ok", cases.length, "cases");
}

export async function mutations(config) {
  const source = fs.readFileSync(new URL("./architecture-boundaries.rules.mjs", import.meta.url), "utf8")
    .replace('from "esbuild"', `from ${JSON.stringify(import.meta.resolve("esbuild"))}`);
  const changes = [
    ["reverse layers", 'const restricted = relative === "main.js" || /^(game|core|world|audio|fx|dev|lab|platform|actors|rules\\/(game|actors|editor|platform|settings|world)|view\\/(game|actors|audio|core|world)|ui\\/(game|story|core|audio)|tools\\/(game|world|lab|dev|editor)|content\\/(actors|maps|settings|world|story|game)|engine\\/(core|game|world|input|render|audio|platform))\\//.test(relative);',
      "const restricted = false;"],
    ["assembly files", "blocked.has(relative)", "false"],
    ["dynamic import", 'violations.push(`${relative}: dynamic import`);', "{}"],
    ["browser globals", 'else violations.push(`${relative}: browser global`);', "else {}"],
    ["forbidden packages", 'else violations.push(`${relative}: forbidden import ${specifier}`);', "else {}"],
    ["relative traversal", "visit(dependency);", "graph.set(dependency, new Set());"],
    ["unused browser exception", 'violations.push(`${relative}: unused exception`);', "{}"],
    ["unreachable browser exception", 'violations.push(`${relative}: unreachable exception`);', "{}"],
    ["unused import exception", 'violations.push(`${relative}: unused import exception ${specifier}`);', "{}"],
    ["unreachable import exception", 'violations.push(`${relative}: unreachable import exception ${specifier}`);', "{}"],
    ["unreachable layer exception", 'violations.push(`${relative}: unreachable layer exception`);', "{}"],
    ["unused layer exception", 'violations.push(`${relative}: unused layer exception`);', "{}"],
    ["qualified globals", "[`globalThis.${name}`, MARK + name]", ""],
    ["unfollowed imports", 'violations.push(`${relative}: unfollowed import ${specifier}`);', "{}"],
    ["non-JS imports", 'violations.push(`${relative}: non-JS import ${specifier}`);', "{}"],
    ["non-literal dynamic import", ' || output.includes("var __require =")', ""],    ["new/changed cycle", 'violations.push(`new or changed cycle: ${signature(cycle)}`);', "{}"],
    ["stale cycle", 'violations.push(`stale known cycle: ${signature(cycle)}`);', "{}"],
    ["self-cycle detection", "files.length > 1 || graph.get(node).has(node)", "files.length > 1"],
    ["cycle edge identity", "edges: [...cycle.edges].sort()", "edges: []"],
  ];
  for (const [label, before, after] of changes) {
    assert.equal(source.split(before).length, 2, `mutation target unique: ${label}`);
    const mutated = source.replace(before, after);
    const { scan } = await import(`data:text/javascript;base64,${Buffer.from(mutated).toString("base64")}`);
    await assert.rejects(() => fixtures(scan, config, true), { name: "AssertionError" },
      `fixtures must reject disabled rule: ${label}`);
  }
  console.log("architecture-boundaries in-memory mutations killed", changes.length);
}
