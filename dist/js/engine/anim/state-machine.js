// A state graph as data (Unity Animator Controller / Godot
// AnimationNodeStateMachine in shape), compiled once per model kind at load;
// each actor keeps an instance. States are objects with a name and whatever
// the caller reads off them (its source: clip, gait, layers); transitions
// are { from, to, when } and nothing else: from a state name, a list of
// names or "*" (any state, the default), when a plain JS function
// (params, instance) of the frame's parameters (no condition language) or
// null, written out, for always. The rule here is priority selection, not
// Unity's (where a transition fires on its own conditions and exit time):
// an update takes the first transition, in the order written, out of the
// current state whose `when` is true, and one that leads to the current state
// keeps it. So "*" transitions are a priority list: the first true one names
// the state, and a state added in front, by data alone, takes over while its
// condition holds without the others changing; the last, `when: null`, is the
// fallback. A transition after an unconditional one in a state's list could
// never run: an error when the graph is made, as is a key other than these
// three (a misspelt `when` would be always). At most one change a frame, the
// conditions read once. A transition only changes the
// source: two states are never evaluated together. The output fade
// (output-fade.js) eases the change at the end of the pose. Time in the
// state is kept in a Float64Array and the frame's seconds come as
// (array, offset), so no fraction is a boxed argument.
//   graph = { initial, states: [{ name, ... }], transitions: [...] }
const TRANSITION_KEYS = new Set(["from", "to", "when"]);
export function createStateMachine({ initial, states, transitions = [] }) {
  const index = new Map();
  states.forEach((state, i) => {
    if (!state?.name) throw new Error("state machine: a state needs a name");
    if (index.has(state.name)) throw new Error(`state machine: two states named ${state.name}`);
    index.set(state.name, i);
  });
  const named = (name) => {
    if (!index.has(name)) throw new Error(`state machine: no state ${name}`);
    return index.get(name);
  };
  const start = named(initial ?? states[0]?.name);
  // Per state, the transitions that leave it, as written.
  const leaving = states.map(() => []);
  for (const transition of transitions) {
    for (const key of Object.keys(transition)) if (!TRANSITION_KEYS.has(key)) throw new Error(`state machine: a transition has no key ${key}`);
    if (transition.when !== null && typeof transition.when !== "function")
      throw new Error("state machine: when must be a function, or null (always) written out");
    const to = named(transition.to), from = transition.from ?? "*";
    const sources = from === "*" ? states.map((_, i) => i) : (Array.isArray(from) ? from : [from]).map(named);
    for (const i of sources) {
      if (leaving[i].some((t) => t.when === null))
        throw new Error(`state machine: a transition out of ${states[i].name} after an unconditional one never runs`);
      leaving[i].push(Object.freeze({ to, when: transition.when }));
    }
  }
  // Flat per state: where each transition leads and its condition (null: always).
  const tos = leaving.map((list) => Int32Array.from(list, (t) => t.to)), whens = leaving.map((list) => list.map((t) => t.when));
  const graph = Object.freeze({ states: Object.freeze([...states]), index: (name) => index.get(name) ?? -1,
    leaving: Object.freeze(leaving.map(Object.freeze)), initial: start, instance: () => new StateInstance(graph, tos, whens) });
  return graph;
}

// An actor's place in a graph: one class (its update shared code for every
// actor and graph), the conditions read in place.
class StateInstance {
  constructor(graph, tos, whens) {
    this.graph = graph; this.tos = tos; this.whens = whens;
    this.current = graph.initial; this.previous = -1; this.changed = false;
    this.clock = new Float64Array(1);
  }
  get state() { return this.graph.states[this.current]; }
  // Seconds in the current state.
  get time() { return this.clock[0]; }
  // Advances one frame (dt[at] seconds in the state, none without dt); returns the state.
  update(params, dt = null, at = 0) {
    if (typeof dt === "number") throw new Error("state machine: dt comes as (array, offset)");
    this.changed = false;
    const current = this.current, to = this.tos[current], when = this.whens[current];
    for (let t = 0; t < to.length; t++) {
      const test = when[t];
      if (test !== null && !test(params, this)) continue;
      if (to[t] === current) break; // true for the current state: it stays
      this.previous = current;
      this.current = to[t];
      this.changed = true;
      this.clock[0] = 0;
      return this.graph.states[this.current];
    }
    if (dt) this.clock[0] += dt[at];
    return this.graph.states[current];
  }
  // Back to the initial state (a new life from the pool).
  reset() { this.current = this.graph.initial; this.previous = -1; this.changed = false; this.clock[0] = 0; }
}
