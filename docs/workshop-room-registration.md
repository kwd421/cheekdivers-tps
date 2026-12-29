# West service workshop room registration

Source change against v255 (`54768baf7d39eb7538aaa3a615f0b40f1751c1c4`).
The existing Sawmill ruin at (-68, -24) now has a normal building owner; no
separate visibility path or new geometry is introduced.

The district builder returns its attached workshop owner to its sole caller,
`createSawmill`. Registration in `buildings` is deferred until after the seeded
rock scatter and `addGroundCover`, immediately before `compileStaticWorld`.
Their existing building-exclusion checks and random-number consumption
therefore keep the prior scenery layout. The earlier layout `WorldQuery` needs
neither this owner's empty floor areas nor absent doors; root-descendant
colliders retain their original transforms. Final ownership/batching and
runtime query/visibility construction still receive the registered owner.

## Ownership and room boundaries

The owner is translated to the original workshop center and terrain base. Its
existing 15x13 slab and tilted broken roof are attached with world transforms
preserved. The existing `ownInteriorFixtures` pass assigns the fully contained
workbench, tools, drums, crates and interior partition before static batching.
The perimeter walls and exterior sign cross the ownership bounds and retain
their existing root ownership; the two supports extend above the ownership
height and remain outside. Structural walls stay opaque in either ownership.
Protected population supplies retain their subtree and receive the existing
startup room-uniform lookup. Loot records and identities are unchanged.

The west rectangle is X=[-7.5,-1], Z=[-6.5,6.5]; the east rectangle is
X=[-1,7.5], Z=[-6.5,6.5]. The actual partition at X=-1 ends at Z=0.5. Its
boundary continues across the open south connection for room classification,
so crossing that connection replaces room permission rather than revealing
both sides. The shared inclusive X=-1 line belongs to the first, west room,
matching the existing CPU and shader first-match convention. Exterior room
bounds follow the wall centerlines; no outside apron grants permission.
The south entrance and east breach remain permanent apertures, with no new
door, wall or collider. Portal metadata grants no presentation permission.

`floorOffset: 0.16` matches the slab's top. `floorAreas: []` deliberately
preserves the former terrain-based movement surface instead of adding a new
raised floor through `WorldQuery`. Source inspection of the valley height
function places this footprint on terrain Y=0: ordinary feet Y=0.045 pass the
existing local occupation interval [-1.04,2.36). The room-content shader
cutoff is local Y=-0.09; the slab bottom Y=0 and all authored furniture/drum/
crate bottoms are above it. The slab therefore conceals with its room, without
changing the shared floor tolerance or moving any fixtures.

## Roof and compatibility effects

The actual 6x0.16x9 broken roof remains at local (-4,3.5,-2), with Z rotation
-0.12. Registering that exact mesh protects it from body/root batching and
keeps it out of room-content classification. Occupying either room hides the
whole roof; exit restores its original visibility. Shader color gating alone
does not establish hidden-room fixture shadow/depth concealment; that shared
presentation behavior is outside this registration's scope.

Registration also brings this previously unregistered roof into the existing
physical `SightQuery` roof proxies and `VisionDepth` roof-root cover. High-angle
sight, projectile and sound-transmission traces can consequently intersect the
authored broken roof, including while camera cutaway hides it. `SightQuery`
uses independent fixed proxies, and `VisionDepth` explicitly includes roof
roots despite their presentation visibility. Missing roof areas remain open;
no complete roof or movement collision box is fabricated. All previous wall,
crate and drum movement colliders remain unchanged. Actors inside the ruin
now also use the existing indoor classification and room/loot disclosure gates.
For basic scav-low actors inside the workshop at night, the existing awareness
gain uses factor 1 instead of the outdoor `nightReactionFactor: 1.5`, following
the `Enemy.observe` indoor check in `dist/js/rules/ai/enemy.js`.

Cost is one building owner and two room rectangles in the existing fixed
index. Separate room-owned material/batch buckets and the protected roof can
change draw work; no runtime performance gain is claimed. This registration
does not modify shared building, visibility, compiler, query or shader code.

## Verification limits

Syntax and whitespace checks cover the source change. No new test, harness,
simulation, instrumentation or application execution was added or performed.
Runtime visual, movement and performance acceptance remains unverified. Manual
review should cover outside concealment through both apertures, entry to each
room, crossing the south connection, roof restoration on exit and protected
supplies/actors on both sides.
