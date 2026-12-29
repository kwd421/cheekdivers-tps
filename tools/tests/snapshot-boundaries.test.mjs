import assert from 'node:assert/strict';
import fs from 'node:fs';
import { inputBoundary } from './architecture-boundaries.rules.mjs';
import { strip } from '../lint/free-names.mjs';
for (const source of ['GameInput.pointer', 'document.hidden', 'window.innerWidth', 'globalThis.document.body',
  'import { GameInput } from "../../engine/input/input.js"',
  'import { GameInput } from "../../view/game/input.js"']) assert.ok(inputBoundary(source, 'fixture.js'), source);
assert.equal(inputBoundary('const document = { hidden: false }; document.hidden;', 'fixture.js'), false);
const root = new URL('../../dist/js/', import.meta.url);
function files(dir) {
  return fs.readdirSync(new URL(dir, root), { withFileTypes: true }).flatMap(e =>
    e.isDirectory() ? files(dir + e.name + '/') : [dir + e.name]);
}
for (const file of files('rules/').filter(f => f.endsWith('.js')))
  assert.equal(inputBoundary(fs.readFileSync(new URL(file, root), 'utf8'), file), false, file);
// Setup-only bindings for numerical hit queries; rendering never reads them.
const allowed = {
  // Assembly-only room setup and rule query callbacks, not drawing.
  'view/game/traversal-assembly.js': ['this.player.motion.transform', 'this.player.motion.transform'],
  'view/actors/player-view.js': ['player.motion.transform', 'player.pose', 'this.player.motion.transform'],
  'view/ai/enemy-view.js': ['enemy.motion.transform', 'enemy.pose'],
  // This pure camera policy receives an explicit snapshot-derived value record.
  'view/game/gameplay-camera-scale.js': ['player.position'],
};
const pattern = /\b(?:this\.)?(?:actor|enemy|player)\.(?:motion(?:\.transform)?|pose|position|yaw|viewYaw)\b/g;
for (const file of files('view/').filter(f => f.endsWith('.js'))) {
  const code = strip(fs.readFileSync(new URL(file, root), 'utf8'));
  const found = [...code.matchAll(pattern)].map(m => m[0]);
  assert.equal(/(?<![.\w])target\.(?:motion|pose|position|yaw)\b/.test(code), false, file);
  assert.deepEqual(found, allowed[file] || [], file);
}
console.log('W4c: every rules file rejects browser input/DOM; drawing transform reads match setup-only ledger');
