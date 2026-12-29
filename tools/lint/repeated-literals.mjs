// node tools/lint/repeated-literals.mjs [--all]
// Finds numbers that should be one shared constant (e.g. player max health
// written as 100 in eight files):
//   1. a literal equal to an exported constant, on a line naming the same
//      thing (`health` vs PLAYER_MAX_HEALTH) outside the constant's file;
//   2. the same literal next to the same identifier in two or more files.
// Report only; it exits 1 when (1) finds anything so it can gate commits.
// --all also lists (2) for small literals (0, 1, 2, 0.5, ...).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(process.env.REEDLINE_JS || path.join(path.dirname(fileURLToPath(import.meta.url)), "../../dist/js"));
const SKIP_DIRS = new Set(["vendor", "lab", "dev"]);
const TRIVIAL = new Set(["0", "1", "2", "3", "4", "0.5", "10", "-1"]);
// Words too generic to tie two numbers together.
const GENERIC = new Set(("math min max abs floor ceil round sqrt hypot sin cos atan2 pi exp " +
  "this const let var return if else new for of in while true false null undefined " +
  "length push map filter number string set get has add delete value values key keys " +
  "x y z w h i j k n a b c d e r s t u v dt ctx el event style width height left top " +
  "position rotation scale copy clone math.min math.max fixed tofixed join slice " +
  "export import from function class static async await object array json").split(" "));

const NUM = String.raw`-?\d+(?:\.\d+)?`;
const OPS = ["===", "!==", "==", ">=", "<=", "??", "||", "=", ">", "<", "-", "+", "*", "/"]
  .map((op) => op.replace(/[|?+*/]/g, "\\$&")).join("|");
const files = [];
(function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) { if (!SKIP_DIRS.has(entry.name)) walk(full); }
    else if (entry.name.endsWith(".js")) files.push(full);
  }
})(root);

// camelCase / SNAKE_CASE identifier → lower-case words.
const words = (id) => id.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().split(/[\s_]+/).filter(Boolean);
const stripComment = (line) => line.replace(/\/\/.*$/, "").replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""');

const exported = []; // { name, value, words, file }
const sites = new Map(); // "literal|word" → Map(file → first line no.)
const lines = new Map();
for (const file of files) {
  const rel = path.relative(root, file).replaceAll("\\", "/");
  const text = fs.readFileSync(file, "utf8").split(/\r?\n/);
  lines.set(rel, text);
  text.forEach((raw, i) => {
    const line = stripComment(raw);
    for (const m of line.matchAll(/export const ([A-Z][A-Z0-9_]*) = (-?\d+(?:\.\d+)?)\s*[;,]/g))
      exported.push({ name: m[1], value: m[2], words: new Set(words(m[1])), file: rel });
    if (/^\s*(import|export const [A-Z])/.test(line)) return;
    // The name a number is assigned to, compared with or combined with:
    // `health = 100`, `health >= 100`, `100 - health`, `min(100, health`.
    const pairs = [];
    const add = (id, n) => pairs.push([id.split(".").pop(), String(Number(n))]);
    for (const m of line.matchAll(new RegExp(String.raw`([A-Za-z_$][\w.$]*)\s*(?:${OPS})\s*(${NUM})(?![\w.(])`, "g"))) add(m[1], m[2]);
    for (const m of line.matchAll(new RegExp(String.raw`(?<![\w.$])(${NUM})\s*(?:${OPS})\s*([A-Za-z_$][\w.$]*)(?!\s*\()`, "g"))) add(m[2], m[1]);
    for (const m of line.matchAll(new RegExp(String.raw`Math\.(?:min|max)\((${NUM}),\s*([A-Za-z_$][\w.$]*)`, "g"))) add(m[2], m[1]);
    // A property passed next to a number (`bar(vitals.health, 100)`) and an
    // object key (`health: 100`).
    for (const m of line.matchAll(new RegExp(String.raw`([A-Za-z_$][\w$]*\.[\w.$]+)\s*,\s*(${NUM})(?![\w.(])`, "g"))) add(m[1], m[2]);
    for (const m of line.matchAll(new RegExp(String.raw`(?<![\w.$?])([A-Za-z_$][\w$]*)\s*:\s*(${NUM})(?![\w.(])`, "g"))) add(m[1], m[2]);
    for (const [id, literal] of pairs) {
      const ids = words(id).filter((w) => w.length > 2 && !GENERIC.has(w));
      for (const w of ids) {
        const key = literal + "|" + w;
        if (!sites.has(key)) sites.set(key, new Map());
        const at = sites.get(key);
        if (!at.has(rel)) at.set(rel, i + 1);
      }
    }
  });
}

// 1. Literal that duplicates an exported constant.
let shadowed = 0;
for (const c of exported) {
  const value = String(Number(c.value));
  if (TRIVIAL.has(value)) continue;
  for (const w of c.words) {
    if (w.length <= 2 || GENERIC.has(w)) continue;
    for (const [file, line] of sites.get(value + "|" + w) || []) {
      if (file === c.file) continue;
      const text = lines.get(file)[line - 1];
      if (text.includes(c.name)) continue;
      shadowed++;
      console.log(`constant  ${file}:${line}  ${value} (“${w}”) → use ${c.name} (${c.file})\n          ${text.trim()}`);
    }
  }
}

// 2. Same literal beside the same word in several files.
const all = process.argv.includes("--all");
const groups = [...sites].filter(([key, at]) => at.size >= 2 && (all || !TRIVIAL.has(key.split("|")[0])))
  .sort((a, b) => b[1].size - a[1].size);
for (const [key, at] of groups) {
  const [literal, word] = key.split("|");
  console.log(`repeated  ${literal} beside “${word}” in ${at.size} files: ` +
    [...at].map(([f, l]) => `${f}:${l}`).join(", "));
}
console.log(`\n${shadowed} literal(s) shadow an exported constant, ${groups.length} repeated literal/word pair(s).`);
process.exitCode = shadowed ? 1 : 0;
