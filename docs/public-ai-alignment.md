# Public AI alignment, 2026-10-11

The user requested alignment of every behavior that can be verified in the
public material. This is not an official executable Duckov API, nor a complete
reconstruction of the original game. The inspected source is the unofficial
partial unpack at
https://github.com/obscurefreeman/duckovsrc/tree/31af938308b9a9ee117fc82e47f17a942f5a95df.
Its serialized behavior trees, prefabs, scenes, layer bindings and difficulty
assets are absent. The community wiki's current creature/weapon values do not
establish a matching build of that source.

## Implemented contracts and integration boundaries

- Hurt records are produced for each finalized contact, not summed feedback.
  They retain the source character's impact-time position, finalized damage,
  collision normal and source identity. Buff/effect damage does not replace
  this record. A newer subthreshold hit replaces the previous qualifying hit.
- A fresh search latches latest-hurt qualification: age strictly below 1.5s,
  damage at least 1, and a source character with an existing receiver adapter.
  The selected search radius doubles. This neither doubles firearm reach nor
  grants visibility or permission to shoot through walls.
- Sound receipt is synchronous at emission-time listener position. Ordinary
  and combat sounds use the existing game's team adapter; alert sounds bypass
  that filter. Every eligible sound replaces the same notice record used by
  hurt, with the exact emitter position. Retained strongest-sound selection,
  synthetic location offsets and transmitted hidden-target alarm coordinates
  are removed from this ingestion path.
- Notice flag/query/reset and target-assignment primitives follow the inspected
  methods. Their use by REEDLINE's state machine remains explicit adaptation:
  the missing behavior-tree graph cannot establish a default .2s consumption
  schedule, reaction delay or state transition ordering.
- The source Shoot action is separated from weapon acceptance. Mechanical
  cooldown does not defer the action's start; held intent and semi trigger
  edges remain distinct. The weapon still controls whether an edge fires.
  The existing preparation/rest orchestration and completed-action movement
  budget are not recovered behavior-tree wiring.
- NPC weapon condition is not spent on each shot and does not add the
  player-only low-condition accuracy penalty. Broken-weapon rejection,
  ammunition and reload clocks remain intact. Mapped angular scatter excludes
  an extra legacy role/vertical error overlay. Holder/ammunition composition
  remains incomplete rather than receiving invented values.

Detailed contracts, geometry bindings, snapshot versions and limitations are
in the accompanying source notice, perception, sound, Shoot and mapped weapon
handling notes. Those narrower notes govern the exact implementation.

## Known source behavior that cannot be activated faithfully yet

- Leader target sharing needs actual group membership, an enabled leader and
  spawn configuration. A habitat ID or boss name is not that configuration.
- Reaction-time, forget-time and trace-probability fields are initialized in
  public code, but the inspected task files do not consume them. REEDLINE's
  awareness accumulation, evidence-based forgetting and pursuit remain its
  own state-machine policies; field names alone do not establish a replacement.
- Night sight uses serialized volume factors and night-vision/task settings.
  Current environment/crouch range modifiers are explicit local adapters.
- FowBlock and thermal obstacle masks require original layer bindings.
  Physical walls, terrain and roofs are not arbitrarily removed from checks.
- Multi-collider search ordering, receiver anchors and pickup selection cannot
  be recovered from a partial C# tree. Existing local actor geometry must be
  identified as an adapter, not original prefab parity.
- MoveToRandomPos and TraceTarget have inspectable primitives, but their
  combat invocation, bound center/radius/stop distance and timeouts are absent.
  The user's stationary attacks, .5s melee preparation and 1–3 firing actions
  followed by a 2.5m move remain approved game-specific behavior.
- Original gun/ammunition/holder critical formulas require actual mapped
  ammunition and holder stats. No extra random critical is stacked onto the
  current geometric NPC head policy. P9/S12/C5 remain authored weapon proxies;
  M7 maps only the documented M14 core/handling values.
- Original reload code creates NPC ammunition only after its inventory gate.
  That is not evidence for unconditional infinite reserves in this game.

## Verification boundary

This change is source work performed while the user's screen is unavailable
for inspection. No new tests, harnesses, simulations or runtime instrumentation
are authored. Syntax, diff, independent source review and the ordinary build
are the available checks. Publication, if recorded separately, establishes
deployment only; it does not establish gameplay, visual or performance parity.
