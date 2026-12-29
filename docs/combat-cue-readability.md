# Combat cue readability

Normal play now uses compact enemy cues. The existing `!` / `?` / idle `·`
markers and named-enemy identity remain. The resolved combat branch is mapped
to short text without changing its priority:

- Flinch: 피격. Melee windup: 근접. Support signal: 지원.
- Ready: 준비. Recovery: 재정비. Marksman aim: 저격.
- Double-shot aim: 연속 산탄. Reload: 재장전. Aiming/turning: 조준.
- Attack intent without an earlier matching cue: 공격.

Yielding, lost-sight pursuit/search, post-shot advance, ally-lane waiting,
approach/pathfinding and idle explanations have no normal-play span text.
Noncombat state explanations and ordinary-enemy names are likewise omitted;
their existing markers/classes still apply. Named actors retain their name,
with ` · ` plus a compact cue only when one is present. Because compaction
uses the existing resolved branch, a higher-priority nonattack state cannot
fall through and incorrectly reveal an attack or reload cue.

With `?ai-log` and no `perf-route`, the previous full state descriptions,
ordinary/named identity formatting and wounded numeric HP remain unchanged.
Detailed cues require `diagnostics && !query.has("perf-route")`. Without
`ai-log`, or whenever `perf-route` is present, cues use the compact normal-play
presentation. Diagnostic logging and performance collection still use the
existing `diagnostics` flag independently of the cue presentation.

The v184 Mac crowding observation was made in diagnostic mode. In v185 actual
Mac QA, `?perf-route` caused startup code in `main.js` to automatically add
`ai-log`, keeping the detailed labels visible and preventing compact-cue
review. The v186 candidate separates these conditions: performance-route
play keeps its diagnostics while showing compact cues. This does not claim
to fix standalone diagnostic label crowding or the physical door bottleneck.

Enemy/player overhead healthbars, hit feedback, markers, warning lines, label
positions, visibility rules and DOM lifetime are unchanged. AI movement,
combat decisions and state transitions are unchanged.

Verification is limited to syntax and diff review. No tests, simulations,
build, commit, deployment or screen access were performed. The compact
normal-play view still needs actual manual gameplay review.
