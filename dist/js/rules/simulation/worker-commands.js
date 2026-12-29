import { rulesOf } from '../../content/games/rules-of.js';
const COMMANDS = new Set(['runtime.toast', 'runtime.whistle',
  'combat.equipSlot', 'combat.useQuick', 'player.useItem', 'player.cancelPath', 'combat.enemyFire.pauseTriggers',
  'combat.grenades.holdRandom', 'combat.aim.reset']);
export function applyWorkerCommands(sim, commands) {
  for (const { path, args = [], player = 0 } of commands || []) {
    const state = sim.playerStates[player];
    if (!Number.isInteger(player) || !state) throw new Error('Unknown simulation player: ' + player);
    if (!state.runtime.canAct) continue;
    if (path === 'switches.toggle') { sim.switches.toggle(args[0]); continue; }
    if (path === 'player.ping') {
      // The sender owns one map pin. It is part of the existing party state.
      const { player: actor, mission } = state, [x,z] = args;
      if (!mission.mapOpen) continue;
      const rules = rulesOf(actor.map), half = rules.minimap?.span / 2;
      if (!rules.thirdPerson || !half) continue;
      if (x === null && z === null) actor.pinX = actor.pinZ = null;
      else if (Number.isFinite(x) && Number.isFinite(z) && Math.max(Math.abs(x), Math.abs(z)) <= half) {
        actor.pinX = x; actor.pinZ = z;
      }
      continue;
    }
    if (path === 'player.toggle') {
      if (!['sprintToggle', 'crouched'].includes(args[0])) throw new Error('Unknown player toggle');
      state.player[args[0]] = !state.player[args[0]]; continue;
    }
    const [owner, method, nested] = path.split('.');
    if (!COMMANDS.has(path)) throw new Error('Unknown simulation command: ' + path);
    const target = nested ? state[owner][method] : state[owner];
    target[nested || method](...args);
  }
}
