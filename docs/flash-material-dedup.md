# Lazy actor-local flash material ownership

Source-only change, 2026-10-10, based on v205 (`c26b46c`). No preload,
cross-actor material sharing, shader change or flash-policy change is included.

## Why the private copies exist

NPC skeleton/hierarchy cloning retains shared material references. Weapon
materials come from the shared color cache, and stencil presentation copies are
also cached by original material UUID. Mutating one of those originals would
therefore tint other actors or cached visuals.

The same-run v205 route reports showed scene materials changing from 806 to 833
and then 845, alongside flash-material counts of 0, 27 and 39, while GPU program
count stayed at 31. The first plateau persisted through several moving-frame
reports; continued movement after the last increase was not observed. Official
allocation sampling included `cloneUniforms`. This supports first-enrollment
material/uniform work even when the global GPU program is reusable; it does
not attribute every sampled uniform allocation to these copies or establish
total allocation, short-lived GC pressure or a measured performance gain.

## Exact scope and appearance

Each actor's existing flash record now owns a `Map` keyed by the exact original
material object. One entry contains its private clone, original emissive
color/intensity and a Set of tracked mesh owners. Different original objects
remain separate even when their colors match. Other actors have independent
records and copies. The existing per-actor tracked-mesh Set still prevents
re-enrolling a mesh on repeated flashes.

Enrollment stays lazy, inside the existing real flash call. It uses the same
guards: untracked `isMesh`, a non-null single material and an `emissive` value.
Body and attached weapon/gear meshes remain eligible, including hidden
descendants and emissive transparent materials. Array-material meshes,
MeshBasic muzzle flashes and line warnings remain excluded by those guards.
The melee windup still flashes the entire enemy root; no weapon/body filter is
added.

Color, age and duration already belonged to the actor record. The exact same
original supplies the same initial emissive baseline to all its meshes; the
current producers do not independently mutate those original emissive values
during play. Each unique copy is now updated once with the existing tint and
intensity equations. New matching meshes join the existing entry without
capturing its currently tinted state as a new baseline. The current root-wide
flash reset, default duration, expiration crossing and normal-color restoration
are unchanged.

## Dynamic ownership and disposal

Newly attached weapon or attachment meshes still enroll on the next real flash.
A different original creates a new entry; the same original joins that actor's
entry. Detached holstered meshes retain their existing flash ownership until
the existing equipment-removal or actor-disposal path releases them.

`releaseSubtree()` still collects the removed subtree's mesh identities and
restores a removed mesh only if it still uses the owned clone. It removes that
mesh from the entry and tracked Set. The clone is disposed and its original-key
mapping deleted only after the entry has no mesh owners, so another body,
weapon or holstered mesh cannot lose a live shared copy. Remaining entries keep
their original baselines and timing.

Full feedback disposal restores every still-owned mesh and disposes each
unique clone once, then clears membership, mappings and records. The existing
TraversalMode order remains: feedback cleanup precedes stencil presentation,
combat weapon and actor-owner cleanup. Later repeated feedback cleanup remains
idempotent. No independent disposal ownership is inferred from `userData.shared`.

`record.materials` now contains unique clone entries. Its existing length-based
`flashMaterials` diagnostic therefore continues to count owned flash materials,
not mesh memberships. `flashActors` still counts records created by actual flash
calls. Scene material counts can differ from owned counts for detached or
temporarily replaced meshes, as before.

## Source-derived reduction and tradeoff

An initial unmodified pistol NPC has one GLB body original plus seven weapon
material originals. It has at least 13 eligible mesh slots: protected moving
groups retain separate steel meshes in slide/root, dark meshes in
slide/magazine/root and edge meshes in slide/root detail/muzzle ring. Batching
does not cross those protected groups or distinct shadow-flag buckets.

Its first flash therefore uses eight private clones and eight baseline-color
copies instead of at least 13 of each, removing at least five material clones
and five baseline-color copies. This is a source-derived count for that authored
configuration, not a measured byte, uniform-call, FPS or GC reduction. More
object/program variants can still initialize separate per-material uniform
sets. No allocation cost is moved to startup or to actors that never flash.

The ownership change adds one original-key Map per flashed actor and one mesh
membership Set per unique clone, while replacing per-mesh descriptors with
unique entries. Their runtime memory cost and the net allocation effect have
not been measured.

## Expired NPC reference restoration, 2026-10-10

NPC expiration now restores each tracked mesh's exact original material
reference, using the same owned-clone identity guard as player expiration.
The expiration crossing iterates existing mesh memberships; it adds no hierarchy
traversal or allocation. Cached clones, baselines and ownership remain intact.
On a later real flash, a tracked mesh using its exact original reference reuses
that actor's cached clone only if the entry still owns the mesh.

Player body selection and player-death expiration, tint/duration/age equations,
shader/stencil hooks, subtree release and teardown are unchanged. Hidden gear
is already enrolled by NPC root traversal; current NPC weapons attach once and
corpse loot hides meshes rather than transferring them. This does not introduce
support for future detached meshes reattaching mid-flash.

Expired NPCs can therefore use shared scene material references again while
their private copies remain cached. Owned `flashMaterials` counts do not drop
at expiration. Performance impact and pixel parity have not been measured.

## Verification limits

Only source review, JavaScript syntax checking and diff/whitespace checking are
performed for this change. No tests, harnesses, simulations, gameplay sessions,
browser/Mac work, builds, commits or publication are performed here. Runtime QA
must still cover independent actor tints, repeated and overlapping attack/hit
flashes, restored normal appearance, new equipment, removing a subtree while
another mesh retains a copy, holster/re-equip and repeated raid teardown.
