// Unused imports: names a module imports but never uses (left behind when
// code moves). A spread (...name) counts as a use; comments and strings do
// not. --fix drops them (a partly used import is rewritten on one line).
//   node tools/lint/unused-imports.mjs [--fix] [files...]
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { strip } from "./free-names.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "../../dist/js");

export function unusedImports(source) {
  const imports = [];
  const re = /^import\s+([\s\S]*?)\s+from\s+("[^"]+");/gm;
  let m;
  while ((m = re.exec(source))) imports.push({ text: m[0], clause: m[1], from: m[2], start: m.index, end: m.index + m[0].length });
  let body = source;
  for (const imp of [...imports].reverse()) body = body.slice(0, imp.start) + " ".repeat(imp.text.length) + body.slice(imp.end);
  const code = strip(body);
  const used = (name) => new RegExp(`(?<![\\w$])(?:(?<=\\.\\.\\.)|(?<!\\.))${name.replace(/\$/g, "\\$")}(?![\\w$])`).test(code);
  const report = [];
  for (const imp of imports) {
    const named = /^\{([\s\S]*)\}$/.exec(imp.clause.trim());
    if (named) {
      const names = named[1].split(",").map((n) => n.trim()).filter(Boolean);
      const unused = names.filter((n) => !used(n.split(/\s+as\s+/).pop()));
      if (unused.length) report.push({ imp, names, unused });
      continue;
    }
    const single = /^(?:\*\s+as\s+)?([\w$]+)$/.exec(imp.clause.trim());
    if (single && !used(single[1])) report.push({ imp, names: [single[1]], unused: [single[1]] });
  }
  return report;
}

function fix(source, report) {
  for (const { imp, names, unused } of [...report].reverse()) {
    const keep = names.filter((n) => !unused.includes(n));
    const text = keep.length && imp.clause.trim().startsWith("{") ? `import { ${keep.join(", ")} } from ${imp.from};` : "";
    let end = imp.end;
    if (!text && source[end] === "\n") end++;
    source = source.slice(0, imp.start) + text + source.slice(end);
  }
  return source;
}

function walk(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(path.join(dir, e.name)) : e.name.endsWith(".js") ? [path.join(dir, e.name)] : []);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2), apply = args.includes("--fix");
  const files = args.filter((a) => a !== "--fix");
  let count = 0;
  for (const file of files.length ? files : walk(ROOT)) {
    const source = fs.readFileSync(file, "utf8"), report = unusedImports(source);
    if (!report.length) continue;
    for (const { unused, imp } of report) {
      count += unused.length;
      console.log(`${path.relative(process.cwd(), file)}  ${unused.join(", ")}  (${imp.from})`);
    }
    if (apply) fs.writeFileSync(file, fix(source, report));
  }
  console.log(count ? `\n${count} unused import(s)${apply ? " removed" : " (--fix drops them)"}` : "no unused imports");
  process.exitCode = count && !apply ? 1 : 0;
}
