// Normalized deep diff of two trace/smoke JSON files (vec objects->arrays,
// rand caller and game.js locations ignored). --ignore drops diff paths that
// match, e.g. smoke timing: --ignore "WorstMs|worstMs|run\.frames|discToAim".
//   node tools/headless/compare-json.mjs a.json b.json [--ignore <regex>]
import fs from "node:fs";
const [p, q] = process.argv.slice(2);
const at = process.argv.indexOf("--ignore"), ignore = at > 0 ? new RegExp(process.argv[at + 1]) : null;
const norm = v => {
  if (Array.isArray(v)) { if (v[0] === "rand" && v.length > 2) return v.slice(0, 3); return v.map(norm); }
  if (v && typeof v === "object") {
    const k = Object.keys(v);
    if (k.length === 3 && "x" in v && "y" in v && "z" in v) return [v.x, v.y, v.z];
    return Object.fromEntries(k.sort().map(x => [x, norm(v[x])]));
  }
  if (typeof v === "string" && /game\.js(\?v=\w+)?:\d+:\d+/.test(v)) return "loc";
  return v;
};
const a = norm(JSON.parse(fs.readFileSync(p))), b = norm(JSON.parse(fs.readFileSync(q)));
const diffs = [];
const walk = (x, y, path) => {
  if (diffs.length > 12 || ignore?.test(path)) return;
  if (JSON.stringify(x) === JSON.stringify(y)) return;
  if (x && y && typeof x === "object" && typeof y === "object") {
    const keys = new Set([...Object.keys(x), ...Object.keys(y)]);
    for (const k of keys) walk(x[k], y[k], path + "." + k);
    if (Array.isArray(x) && x.length !== y.length) diffs.push(path + " len " + x.length + " vs " + y.length);
    return;
  }
  diffs.push(path + ": " + JSON.stringify(x)?.slice(0, 120) + " | " + JSON.stringify(y)?.slice(0, 120));
};
walk(a, b, "");
console.log(diffs.length ? diffs.join("\n") : "identical");
