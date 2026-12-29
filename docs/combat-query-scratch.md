# NPC combat query scratch lifetime

## Ownership

Each `EnemyFire` record owns four dedicated `Vector3` scratch values:
`laneOrigin`, `laneChest`, `friendlyOrigin`, and `friendlyDelta`. They are
separate from `selection.current`, `selection.aim`, and the committed `target`.
Every query refreshes its inputs; no endpoint or result is cached between
calls or frames, and there is no shared pool.

`clearLane()` fills its origin through the existing muzzle `getWorldPosition()`
call. Its chest copies the enemy root position and adds `WORLD_UP * 1.05`.
The finite-target and missing-model guards are unchanged. The chest-to-muzzle
ray remains first; only a clear first ray permits the muzzle-to-target ray.
Both retain `{ vision: false }`.

`friendlyInLine()` first clears `allyBlocker` and checks the active NPC shot
policy. With current same-side NPC contacts excluded, it returns false before
any muzzle/actor query. The retained eligible-contact path
copies an explicit origin or fills the muzzle origin, then
copies the target and subtracts that origin. Its `distance < 0.1` return,
normalization, enemy iteration order, live/self filtering, `maxDistance`,
`padding: 0.08`, first-hit short circuit, and `allyBlocker` behavior are
unchanged.

In the current source these calls are synchronous and do not retain their
endpoint vectors. `SightQuery.clear()` consumes endpoints through `trace()`
and returns a boolean. `intersectActor()` copies query inputs into its own
scratch and returns only a hit descriptor containing scalar distance/head
values. The current query and matrix-update paths do not re-enter these
`EnemyFire` queries. If that ownership or call structure changes, the scratch
lifetime must be reviewed.

## Source-derived allocation counts

- A `clearLane()` call with a valid target and a weapon model previously
  allocated three temporary `Vector3` values: muzzle origin, cloned root
  position, and the chest offset. It now allocates zero temporary vectors.
  Invalid-target and missing-model returns continue to allocate none.
- Each `friendlyInLine()` call previously allocated two temporary `Vector3`
  values: cloned explicit origin or fresh muzzle origin, plus cloned target.
  It now allocates zero temporary vectors, including its short-distance return.
- Record construction adds four persistent vectors per enemy record. This
  trades those setup allocations for the repeated temporary vectors above.

These counts cover only the two methods' endpoint/direction vectors. Their
option objects, callbacks, downstream query allocations, and scalar hit
descriptors are unchanged. Shot vectors, `SightQuery` hit arrays, and exposure
sample points retain their existing lifetimes. Ray counts, target-selection
policy, attack cadence, friendly-fire safety, and gameplay rules were unchanged
by the scratch-lifetime refactor. The later same-side contact policy deliberately
bypasses ally-lane queries and their fire veto/crowd-yield initiation; see
`shared-shot-resolution.md`. Physical lane queries and body spacing remain.

## Verification limits

Verification is limited to source review, JavaScript syntax checking, and
diff/whitespace checks. No tests, harnesses, simulations, builds, browser or
device runs, commits, or publication were performed for this change. The
source-derived counts do not establish a measured FPS, CPU, or GC improvement
or runtime gameplay parity.
