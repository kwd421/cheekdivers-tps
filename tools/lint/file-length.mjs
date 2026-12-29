// File length: source files stay at or under 500 lines (design 2026-10-26).
// Split a longer file by what it does (mixin method groups, section
// functions, data tables) unless it is one flow that would be cut; such a
// file goes in ALLOWED with the reason.
//   node tools/lint/file-length.mjs
import fs from "node:fs";
import path from "node:path";

const LIMIT = 500;
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "../..");
// "path relative to the repo": why it stays longer.
const ALLOWED = {};
// Tighter caps. main.js only builds and wires (design 2026-11-03): the
// screens and the frame loop live in game/ modules.
const CAPS = { "dist/js/main.js": 100 };

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : /\.(m?js|css)$/.test(e.name) ? [path.join(dir, e.name)] : []);
}
const files = [...walk(path.join(ROOT, "dist/js")), ...walk(path.join(ROOT, "dist/css")), ...walk(path.join(ROOT, "tools"))]
  .filter((f) => !f.includes(`${path.sep}node_modules${path.sep}`));
let over = 0;
for (const file of files) {
  const rel = path.relative(ROOT, file).split(path.sep).join("/");
  const lines = fs.readFileSync(file, "utf8").split("\n").length - 1;
  if (lines <= (CAPS[rel] ?? LIMIT)) continue;
  if (CAPS[rel]) { over++; console.log(`${rel}  ${lines} lines (cap ${CAPS[rel]}: move the flow to its own module)`); continue; }
  if (ALLOWED[rel]) { console.log(`allowed ${rel} ${lines} (${ALLOWED[rel]})`); continue; }
  over++;
  console.log(`${rel}  ${lines} lines`);
}
console.log(over ? `\n${over} file(s) over ${LIMIT} lines` : `all files at or under ${LIMIT} lines`);
process.exitCode = over ? 1 : 0;
