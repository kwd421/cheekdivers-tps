import assert from "node:assert/strict";
import fs from "node:fs";
import { strip } from "../lint/free-names.mjs";
import { transformSync } from "esbuild";

// These are raid start/end only. Actor allocation is in view/ai/system-view.
const exceptions = {
  "combat/aim-rig.js": { constructor: ["bind"], dispose: ["dispose"] },
  "combat/combat-system.js": { constructor: ["bind", "createTracerPool", "createHud", "initializeWeapons"], dispose: ["dispose", "dispose", "dispose", "dispose"] },
  "combat/fire.js": { dispose: ["dispose"] },
  "combat/cover.js": { constructor: ["bind"] },
  "combat/enemy-fire.js": { dispose: ["disposeWarning"] },
  "combat/cardboard-box.js": { dispose: ["dispose"] },
  "combat/holtzman.js": { dispose: ["dispose"] },
  "combat/grenades.js": { constructor: ["fire"], onDestroy: ["dispose"] },
  "game/shelter-zone.js": { constructor: ["initialize"], dispose: ["disposeGuns", "dispose"] },
  "actors/player-controller.js": { constructor: ["bind", "roll"], dispose: ["dispose"] },
  "ai/system.js": { constructor: ["initialize", "audio", "register", "createCues"], dispose: ["dispose"] },
  "campaign/mission-runtime.js": { constructor: ["initialize"], dispose: ["dispose"] },
  "inventory/raid-inventory.js": { dispose: ["dispose"] },
};
function calls(source, file) {
  // esbuild parses JS and normalizes literal computed properties/whitespace.
  const code = transformSync(source, { loader: "js", minifySyntax: true,
    legalComments: "none", target: "esnext" }).code;
  const found = [];
  let scope = "";
  for (const line of strip(code).split("\n")) {
    const method = /^  (?:\*\s*)?(\w+)\(/.exec(line);
    if (method) scope = method[1];
    const pattern = /\b(?:view|[\w$]*View)\s*(?:\?\.|\.)\s*([\w$]+)\s*(?:\?\.)?\s*\(/g;
    for (const match of line.matchAll(pattern)) found.push({ scope, method: match[1] });
    if (file?.startsWith("combat/")) {
      const adapters = /\b(?:presentation|feedback|tracers|meleeCues|justDodge|model)\s*(?:\?\.|\.)\s*([\w$]+)\s*(?:\?\.)?\s*\(/g;
      for (const match of line.matchAll(adapters)) found.push({ scope, method: match[1] });
    }
    const computed = /\b(?:view|[\w$]*View)\s*(?:\?\.)?\s*\[[^\]\n]+\]\s*(?:\?\.)?\s*\(/g;
    for (const match of line.matchAll(computed)) found.push({ scope, method: "computed:" + match[0] });
  }
  return found;
}
function violations(source, file = "") {
  const allowed = structuredClone(exceptions[file] || {});
  return calls(source, file).filter(({ scope, method }) => {
    const index = allowed[scope]?.indexOf(method) ?? -1;
    if (index < 0) return true;
    allowed[scope].splice(index, 1); // no unlisted duplicate call sites
    return false;
  });
}
for (const call of ["view.pose()", "this.view.pose()", "p.view?.pose()", "p?.view?.pose()",
  "somethingView.pose()", "this.view.pose?.()", 'this["view"]["pose"]()',
  'this.view?.["pose"]?.()', "this.view[method]()", "p.view?.[method]?.()"])
  assert.equal(violations(`class A { update() { ${call}; } }`).length, 1, call);
assert.equal(violations('class A { constructor() { this.view.bind(this); } }', "actors/player-controller.js").length, 0);
assert.equal(violations('class A { update() { this.view.bind(this); } }', "actors/player-controller.js").length, 1);
assert.equal(violations('class A { update() { /* view.pose() */ return "view.pose()"; } }').length, 0);
for (const call of ["this.tracers.update()", "enemy.model?.cue?.()", "this.damage.presentation.enemyHit()"])
  assert.equal(violations(`class A { update() { ${call}; } }`, "combat/combat-system.js").length, 1, call);
const root = new URL("../../dist/js/rules/", import.meta.url);
function scan(dir) {
  for (const entry of fs.readdirSync(new URL(dir, root), { withFileTypes: true })) {
    const file = dir + entry.name;
    if (entry.isDirectory()) scan(file + "/");
    else if (file.endsWith(".js")) assert.deepEqual(violations(fs.readFileSync(new URL(file, root), "utf8"), file), [], file);
  }
}
for (const dir of ["ai/", "actors/", "campaign/", "inventory/", "combat/", "game/"]) scan(dir);
console.log("view call boundaries: five folders, scoped setup/teardown allowlist and mutation fixtures passed");
