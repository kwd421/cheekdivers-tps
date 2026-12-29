# Player-only projectile query contract

## Policy and broad-phase equivalence

`ProjectileFlight.advance()` uses a direct cached player record only when
`includePlayer` is true and `includeNpcs` is false. This is the current NPC
shot policy. Player shots and every NPC-inclusive policy retain the original
`nearby()` collection, roster sorting, eligibility loop and listener path.

The player reference aliases the final record in the existing actor roster;
it adds no actor, vector, pool or separately owned geometry. `prepareActors()`
stores that record's four cell bounds using the same previous/current roots,
1.35 expansion, five-unit cell division and `Math.floor()` expressions that
populate the grid. `playerNearSegment()` computes the same segment cell bounds
as `nearby()`. Two inclusive integer cell rectangles share a cell exactly when
their x and z intervals overlap. The scalar gate therefore retains the original
player candidate membership, including grid edges and moving roots, without
enumerating cells. It uses the full segment, before world-contact clipping,
as the original collection did.

Owner exclusion is unchanged. No player alive, health, dodge or invulnerability
filter is introduced. The unchanged `intersectFlightPlayer()` still performs
the moving-root relative sweep against the same two crouch-adjusted spheres.
It receives the same wall-distance limit. The original hit acceptance expression
is retained: blockers win exact world/player ties, and an unblocked endpoint
contact remains eligible. Static-versus-door ordering is unchanged.

The grid still builds once per active-flight tick for NPC-inclusive contact
and near-miss queries. Skipping `nearby()` leaves its reusable scratch contents
alone; the next NPC-inclusive segment resets and rebuilds them before use.
Player-only shots still produce no same-side near-miss notifications. Gunshot
hearing, public contact diagnostics and every NPC-inclusive listener order are
unchanged.

## Hit payload and lifecycle

The ten-field contact payload now exists only when an actor or wall actually
stops the pellet. At an actual stop it is constructed at the original point,
before near-miss notification and visual updating. `contact()`, dirty-shot
insertion, visual ending and flight release retain their order. The resolver
still mutates that payload for damage/dodge diagnostics and copies the first
feedback point before releasing the flight record.

An uninterrupted travel step does not consume the old payload. A range-only
ending passes null with `impact=false` to `endProjectileVisual()`; its impact
condition short-circuits before reading the hit, and tracer cleanup remains
the same. Range tolerance, travelled-distance arithmetic, release/pending
counts, dirty-shot commit/clear and actor-history advancement are unchanged.

Cached bounds refresh before the first collision query on every active-flight
tick. Idle root history, `resetActorHistory()`, restoration and clear/release
paths retain their original behavior; after restoration the next active tick
refreshes the bounds before using them. The alias and bounds are not serialized.
Shot freezing, save version, ammunition, damage, head rules, speed and technical
reach are unchanged.

## Source-derived savings and limits

- Each positive-distance player-only pellet step skips one `nearby()` call:
  cell-key concatenation and Map lookup per crossed cell, fallback empty-array
  expressions for absent cells, candidate deduplication and pushes, one sort
  callback expression/call, listener filling and filtering every candidate.
  Its four segment-bound calculations remain, and the player intersection runs
  under exactly the same candidate/owner conditions. Grid preparation remains.
- Each positive-distance pellet step without an actual actor/wall stop removes
  one explicit ten-field payload-object construction, including range-only
  endings. Actual contact payloads and all downstream allocations remain.
- Setup adds one reference to an already-owned record; active grid preparation
  adds one identity comparison per eligible actor and four scalar assignments
  for the player once per tick. No new persistent object, vector, callback,
  pool, save field or diagnostic event is added.

These are source constructions and operations, not measured heap bytes or a
measured FPS, CPU or GC benefit. Verification covers source review, JavaScript
syntax and diff/whitespace checks only. Runtime parity remains unverified,
including crouch/movement, grid edges, initial overlap, endpoint/world ties,
doors, range expiry, dodge, save/resume and mixed-policy pellet batches. No new
tests, harnesses, simulations, instrumentation, builds, browser/device/gameplay
runs, commits or publication were performed.
