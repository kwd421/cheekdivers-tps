// node tools/tests/security-config.test.mjs
// Deployment policy keeps the browser surface isolated even though the game is
// a public static bundle.
import assert from "node:assert/strict";
import fs from "node:fs";

const config = JSON.parse(fs.readFileSync(new URL("../../vercel.json", import.meta.url), "utf8"));
assert.equal(config.buildCommand, "node build.mjs");
assert.equal(config.outputDirectory, "deploy");
const headers = Object.fromEntries(config.headers[0].headers.map(({ key, value }) => [key, value]));
assert.match(headers["Content-Security-Policy"], /script-src 'self' 'wasm-unsafe-eval'/);
assert.match(headers["Content-Security-Policy"], /frame-ancestors 'none'/);
assert.match(headers["Content-Security-Policy"], /connect-src 'self' data:/);
assert.equal(headers["X-Content-Type-Options"], "nosniff");
assert.equal(headers["X-Frame-Options"], "DENY");
assert.ok(headers["Permissions-Policy"].includes("camera=()"));
assert.equal(headers["Cross-Origin-Opener-Policy"], "same-origin");

const deployRoot = new URL("../../deploy/", import.meta.url);
assert.ok(fs.existsSync(new URL("index.html", deployRoot)), "production deploy must be built before this test");
assert.ok(!fs.existsSync(new URL("REEDLINE.html", deployRoot)), "inline standalone build must not be deployed");
assert.ok(!fs.existsSync(new URL("js/", deployRoot)), "authored source and development tools must not be deployed");
for (const entry of ["editor.html", "editor.js", "maps/", "assets/characters/butter/"])
  assert.ok(!fs.existsSync(new URL(entry, deployRoot)), "unrelated content in release: " + entry);
const bundle = fs.readFileSync(new URL("game.js", deployRoot), "utf8");
for (const marker of ["window.reedline", "__reedlineRaid", "__reedlineBunker", "installDevApi"])
  assert.ok(!bundle.includes(marker), `production bundle contains development marker: ${marker}`);

console.log("security config ok");
