import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";

// A merge left unresolved once shipped dist/index.html with both builds'
// script tags, running two games at once. No tracked text file may keep
// conflict markers.
test("no tracked file keeps merge conflict markers", () => {
  const files = execFileSync("git", ["ls-files", "*.html", "*.js", "*.mjs", "*.json", "*.md", "*.css"], { encoding: "utf8" })
    .split("\n").filter(f => f && !/^dist\/(game|editor|simulation-worker)\.js$/.test(f) && !f.startsWith("dist/bundle/"));
  const marked = files.filter(f => fs.existsSync(f) && /^(<{7}|>{7}) /m.test(fs.readFileSync(f, "utf8")));
  assert.deepEqual(marked, []);
});
