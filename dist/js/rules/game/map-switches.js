// A map's switches (map document `switches`): toggles a test map shows at the
// left of the screen (ui/game/map-switches.js). Each has its default state,
// what turning it on or off sets on the running raid (mode: TraversalMode) and,
// for one that acts on enemies, what it sets on an enemy placed later (enemy).
export const MAP_SWITCHES = {
  // Hits land on the player with all their effects, but none fells her
  // (combat/vitals.js undying; not the shelter's sheltered: nothing lands).
  invincible: { on: false, set: (mode, on) => {
    for (const state of mode.playerStates ?? [mode]) state.combat.vitals.undying = on;
  } },
  // Off: every enemy stops thinking, moving and attacking (AiSystem.freeze).
  enemyAi: {
    on: true,
    set: (mode, on) => { for (const e of mode.ai.enemies) mode.ai.freeze(e, !on); },
    enemy: (mode, enemy, on) => mode.ai.freeze(enemy, !on),
  },
};

// entries: switch ids, or { id, on } where the map document sets the starting state.
export const switchStates = (entries = []) => new Map(entries
  .map((entry) => typeof entry === "string" ? { id: entry } : entry)
  .filter(({ id }) => MAP_SWITCHES[id]).map(({ id, on }) => [id, on ?? MAP_SWITCHES[id].on]));

// The simulation owns them (create-simulation.js); a worker's display sends
// its toggles as commands (view/game/worker-mirror.js).
export class MapSwitches {
  constructor(mode, entries = []) {
    this.mode = mode;
    this.state = switchStates(entries);
    for (const [id, on] of this.state) MAP_SWITCHES[id].set(mode, on);
    // An enemy placed after the raid began (AISystem.spawn) takes the switches too.
    if (this.state.size) mode.ai.onSpawn((enemy) => {
      for (const [id, on] of this.state) MAP_SWITCHES[id].enemy?.(mode, enemy, on);
    });
  }
  get ids() { return [...this.state.keys()]; }
  on(id) { return this.state.get(id); }
  toggle(id) {
    if (!this.state.has(id)) return false;
    const on = !this.state.get(id);
    this.state.set(id, on);
    MAP_SWITCHES[id].set(this.mode, on);
    return on;
  }
}
