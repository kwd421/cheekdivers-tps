// Each file is parsed by esbuild (one file, every import external): imports come
// from its metafile, and browser globals are esbuild `define` replacements, which
// touch only free identifier references (not strings, object keys, member names
// or shadowing locals). Not understood: globalThis[...], code built in strings
// (eval, new Function), conditional import semantics. Dynamic import and require
// are rejected rather than pretending their graph is known; source text that
// spells esbuild's "var __require =" helper is conservatively reported as one.
// Only relative .js imports are followed; other specifiers and non-JS files fail.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { buildSync } from "esbuild";

const GLOBALS = ["GameInput", "window", "document", "localStorage", "sessionStorage", "location", "navigator",
  "requestAnimationFrame", "history"];
// Random per run, so no source text or local name can spell the marker.
const MARK = `__boundary_${crypto.randomBytes(8).toString("hex")}_`;
const define = Object.fromEntries(GLOBALS.flatMap(name =>
  [[name, MARK + name], [`globalThis.${name}`, MARK + name]]));
// Same source, same answer: fixtures reuse many identical files.
const parsed = new Map();

function analyze(source, sourcefile) {
  if (parsed.has(source)) return parsed.get(source);
  const result = buildSync({
    stdin: { contents: source, loader: "js", sourcefile }, bundle: true, external: ["*"],
    write: false, metafile: true, format: "esm", platform: "neutral", treeShaking: false,
    supported: { "dynamic-import": false }, define, logLevel: "silent",
  });
  const output = result.outputFiles[0].text;
  const members = output.replace(/\["(root|position|rotation|quaternion|getWorldPosition)"\]/g, ".$1");
  const imports = Object.values(result.metafile.inputs)[0]?.imports || [];
  const info = {
    specifiers: imports.filter(entry => entry.kind === "import-statement").map(entry => entry.path),
    // Unsupported dynamic import becomes esbuild's __require helper, literal or not.
    dynamic: imports.some(entry => entry.kind !== "import-statement") || output.includes("var __require ="),
    global: output.includes(MARK),
    actorTransform: /\broot\s*(?:\?\.|\.)\s*(?:position|rotation|quaternion)\b|\bgetWorldPosition\s*\(/.test(members),
  };
  parsed.set(source, info);
  return info;
}

export function scan(base, { roots, allowed = {}, importAllowed = {}, layerAllowed = {},
  forbiddenFiles = [], knownCycles = [],
  read = relative => fs.readFileSync(path.join(base, relative), "utf8") }) {
  const graph = new Map(), usedExceptions = new Set(), usedImports = new Set();
  const violations = [], blocked = new Set(forbiddenFiles), layered = new Set();
  function visit(relative) {
    if (graph.has(relative)) return;
    const edges = new Set();
    graph.set(relative, edges);
    const restricted = relative === "main.js" || /^(game|core|world|audio|fx|dev|lab|platform|actors|rules\/(game|actors|editor|platform|settings|world)|view\/(game|actors|audio|core|world)|ui\/(game|story|core|audio)|tools\/(game|world|lab|dev|editor)|content\/(actors|maps|settings|world|story|game)|engine\/(core|game|world|input|render|audio|platform))\//.test(relative);
    if (restricted || blocked.has(relative)) {
      if (Object.hasOwn(layerAllowed, relative)) layered.add(relative);
      else violations.push(`${relative}: reverse dependency`);
    }
    const info = analyze(read(relative), relative);
    if (relative.startsWith("rules/") && info.actorTransform) violations.push(`${relative}: actor Three transform`);
    if (info.dynamic) violations.push(`${relative}: dynamic import`);
    if (info.global) {
      if (Object.hasOwn(allowed, relative)) usedExceptions.add(relative);
      else violations.push(`${relative}: browser global`);
    }
    for (const specifier of info.specifiers) {
      if (/^(?:three(?:\/|$)|jolt-physics(?:\/|$))/.test(specifier)) {
        if (importAllowed[relative]?.includes(specifier)) usedImports.add(`${relative}:${specifier}`);
        else violations.push(`${relative}: forbidden import ${specifier}`);
      } else if (!specifier.startsWith(".")) {
        violations.push(`${relative}: unfollowed import ${specifier}`);
      } else if (!specifier.endsWith(".js")) {
        violations.push(`${relative}: non-JS import ${specifier}`);
      } else {
        const dependency = path.posix.normalize(path.posix.join(path.posix.dirname(relative), specifier));
        edges.add(dependency);
        visit(dependency);
      }
    }
  }
  for (const root of roots) visit(root);
  for (const relative of Object.keys(allowed)) {
    if (!graph.has(relative)) violations.push(`${relative}: unreachable exception`);
    else if (!usedExceptions.has(relative)) violations.push(`${relative}: unused exception`);
  }
  for (const [relative, specifiers] of Object.entries(importAllowed)) {
    for (const specifier of specifiers) {
      if (!graph.has(relative)) violations.push(`${relative}: unreachable import exception ${specifier}`);
      else if (!usedImports.has(`${relative}:${specifier}`))
        violations.push(`${relative}: unused import exception ${specifier}`);
    }
  }
  for (const relative of Object.keys(layerAllowed)) {
    if (!graph.has(relative)) violations.push(`${relative}: unreachable layer exception`);
    else if (!layered.has(relative)) violations.push(`${relative}: unused layer exception`);
  }
  const cycles = strongComponents(graph).map(files => ({
    files: files.sort(),
    edges: files.flatMap(from => [...graph.get(from)].filter(to => files.includes(to))
      .map(to => `${from} -> ${to}`)).sort(),
  }));
  const signature = cycle => JSON.stringify({ files: [...cycle.files].sort(), edges: [...cycle.edges].sort() });
  const actual = new Set(cycles.map(signature)), known = new Set(knownCycles.map(signature));
  for (const cycle of cycles) {
    if (!known.has(signature(cycle))) violations.push(`new or changed cycle: ${signature(cycle)}`);
  }
  for (const cycle of knownCycles) {
    if (!actual.has(signature(cycle))) violations.push(`stale known cycle: ${signature(cycle)}`);
  }
  return { graph, cycles, violations, usedExceptions };
}

// A folder's layer (the longest matching folder), unless the file is listed.
export function folderLayer(folders, relative) {
  let best = null;
  for (const folder of Object.keys(folders))
    if (relative.startsWith(folder) && (!best || folder.length > best.length)) best = folder;
  return best ? folders[best] : undefined;
}
export function scanLedger(base, { files, ledger, folders = {},
  read = relative => fs.readFileSync(path.join(base, relative), "utf8") }) {
  const graph = new Map(), violations = [], actual = new Set(files);
  const layers = new Set(["엔진 중립 기반", "게임", "구현 어댑터", "실행 조립·도구", "미정"]);
  const layerOf = relative => ledger[relative]?.layer ?? folderLayer(folders, relative);
  for (const relative of files) {
    if (!layerOf(relative)) violations.push(`${relative}: missing ledger entry`);
    const edges = new Set();
    graph.set(relative, edges);
    const info = analyze(read(relative), relative);
    if (relative.startsWith("rules/") && info.actorTransform) violations.push(`${relative}: actor Three transform`);
    for (const specifier of info.specifiers) {
      if (!specifier.startsWith(".") || !specifier.endsWith(".js")) continue;
      edges.add(path.posix.normalize(path.posix.join(path.posix.dirname(relative), specifier)));
    }
  }
  for (const [relative, entry] of Object.entries(ledger)) {
    if (!actual.has(relative)) violations.push(`${relative}: stale ledger entry`);
    if (!layers.has(entry?.layer)) violations.push(`${relative}: invalid ledger layer`);
    if (entry?.layer === "미정" && !entry.card?.trim())
      violations.push(`${relative}: missing ledger card`);
    if (entry?.layer && entry.layer === folderLayer(folders, relative))
      violations.push(`${relative}: ledger entry repeats its folder layer`);
  }
  for (const from of files) {
    if (layerOf(from) !== "엔진 중립 기반") continue;
    const visited = new Set([from]);
    function visit(current, route) {
      for (const to of graph.get(current) || []) {
        if (visited.has(to)) continue;
        visited.add(to);
        const next = [...route, to];
        if (layerOf(to) === "게임")
          violations.push(`${from} -> ${to}: neutral-to-game import path: ${next.join(" -> ")}`);
        visit(to, next);
      }
    }
    visit(from, [from]);
  }
  return { graph, violations };
}

// The engine stands without the game: every engine/ file imports only engine/
// files (and packages). No exception list; a dynamic import is not followed,
// so it is rejected too.
export function scanEngine(base, { files,
  read = relative => fs.readFileSync(path.join(base, relative), "utf8") }) {
  const violations = [];
  for (const relative of files) {
    if (!relative.startsWith("engine/")) continue;
    const info = analyze(read(relative), relative);
    if (info.dynamic) violations.push(`${relative}: engine dynamic import`);
    for (const specifier of info.specifiers) {
      if (!specifier.startsWith(".")) continue;
      const dependency = path.posix.normalize(path.posix.join(path.posix.dirname(relative), specifier));
      if (!dependency.startsWith("engine/")) violations.push(`${relative} -> ${dependency}: engine imports outside engine/`);
    }
  }
  return { violations };
}

// Tarjan SCC: include singleton self-edges, ignore acyclic singleton vertices.
function strongComponents(graph) {
  let next = 0;
  const indices = new Map(), low = new Map(), stack = [], active = new Set(), cycles = [];
  function connect(node) {
    indices.set(node, next); low.set(node, next++); stack.push(node); active.add(node);
    for (const to of graph.get(node)) {
      if (!indices.has(to)) { connect(to); low.set(node, Math.min(low.get(node), low.get(to))); }
      else if (active.has(to)) low.set(node, Math.min(low.get(node), indices.get(to)));
    }
    if (low.get(node) !== indices.get(node)) return;
    const files = [];
    let member;
    do { member = stack.pop(); active.delete(member); files.push(member); } while (member !== node);
    if (files.length > 1 || graph.get(node).has(node)) cycles.push(files);
  }
  for (const node of graph.keys()) if (!indices.has(node)) connect(node);
  return cycles;
}

// W4c applies to every rule file, including files outside the pure-rule graph.
export function inputBoundary(source, file) {
  const info = analyze(source, file);
  return info.global || info.specifiers.some(s => /(?:engine\/input|view\/game\/input)\.?(?:\/|\.js)/.test(s));
}
