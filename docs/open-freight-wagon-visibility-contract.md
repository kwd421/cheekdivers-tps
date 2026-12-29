# Open freight wagon shell visibility

Source correction against v256 (`cb31fcaa20b11a2cd4a43d05cdebf0fc9504508c`),
with a floor-height follow-up against v257
(`81633487746697ffdeb878c1a773acbceb5f1d13`), 2026-10-11.
The registered open freight wagon at Railyard (-22, -33)
previously classified its owned structural meshes as room content. The
existing room color and sunlight-depth predicates could therefore conceal
its wheels, chassis and steel shell whenever the player was outside.

## Authored shell boundary

Only `freightCar({ open: true })` assigns the existing `building-facade`
presentation category. The initial `buildingFacade(g)` call occurs after
both bogies and the chassis, before adding the plank floor. Subsequent
`shellBox` calls tag only the side panels, vertical ribs, top rails, end
panels and couplers. No completed-car traversal is used: the plank floor,
separate roof mesh and subsequently adopted cargo do not inherit the tag.
Closed freight cars retain their previous mesh metadata and classification.

The existing static batch key preserves the category on merged shell leaves.
`WorldVisibility` already treats that exact category as structural rather
than room content, so the tagged shell retains normal opaque color/depth and
sunlight-shadow presentation outside the room. It also joins the existing
own-player covered-body stencil eligibility; the cargo crate remains an
ordinary prop. No shared compiler, visibility or shader code changes.

The plank floor continues to use the existing room-content color and
sunlight-depth gate. The registered `rg` roof retains its separate whole-roof
occupancy cutaway and original visibility restoration. This change does not
remove or replace the authored roof, grant permission through an aperture,
or keep an entered room permanently revealed.

## Cargo ownership and unchanged room footprint

Open cars now supply one explicit `main` visibility rectangle:
X=[-1.9, 1.9], Z=[-(length+0.8)/2, (length+0.8)/2]. These are exactly the
previous `WorldVisibility` bounds fallback. At the existing length 13, the
Z interval remains [-6.9, 6.9]; no room footprint or occupancy tolerance is
expanded or reduced.

The explicit metadata makes the car eligible for the existing startup
`ownInteriorFixtures` pass, which requires `visibilityRooms`, bounds and a
roof. The authored military crate at (-22, -37), base Y=1.74, fits the
existing owner bounds and is attached with its exact world transform
preserved before batching. Its meshes remain untagged, so the normal room
color and sunlight-shadow gates apply to it. Its loot record, contents,
identity, collider dimensions and world location are unchanged. Adoption
does not run another facade traversal or classify the crate as structure.

## Corrected floor metadata and preserved authored physics

Only open cars now set `floorOffset: base + 0.03`, local Y=1.43, matching
the plank top at world Y=1.71 after the car's 0.28 translation. They also
set `floorAreas: []`: `WorldQuery` must use the existing map-authored wagon
deck and two ramps, without adding a bounds-sized fallback floor. These two
fields are paired deliberately. Setting only the offset would fabricate a
world Y=1.71 slab, width 3.6 and depth 13.6, wider and longer than the
authored 3.3-by-13 deck, and flatten the inner ramp edges.

Previously, the missing fields generated an extra world Y=0.64 floor
(local 0.36 plus translation 0.28). The explicit deck and ramps already won
over that lower floor, so the mismatch did not lower the actual deck height.
It did create a source-proven false movement rejection outside the ramp:
at car-local X=2.23, Z=1.90, a radius-0.46 footprint samples inward at
X=1.77. The center resolves flat ground Y=0.045, while the inward point is
outside the deck and ramp but inside the fallback floor, resolving Y=0.64.
Their 0.595 difference exceeds `canStand`'s 0.55 limit. Empty `floorAreas`
removes that fabricated step; this is analytical evidence, not an executed
movement test or a claim that all candidate positions are standable.

`WorldVisibility` now shares the authored local floor value. Its unchanged
`floor - 1.2 <= localY < floor + 2.2` predicate moves the world interval
from [-0.68, 2.72) to [0.51, 3.91). Normal head-contact centers at world
Y=3.16 (courier: deck 1.71 + torso 0.54 + head anchor 0.91) and Y=3.44
(Varyag: 1.71 + 0.54 + 1.19) were formerly outside that interval and now
fall within it, allowing the existing room permission to conceal those
contacts while unoccupied. Their idle head-volume tops, Y=3.555 and 3.66,
also remain below the corrected upper limit. Actual feet at Y=1.71 and the
existing ramp entry remain within the same X/Z occupancy predicate. This does not make
the generic room cover the full roof volume: effects or contacts at or
above Y=3.91 remain outside its vertical interval.

The room-content shader cutoff becomes local Y=1.18, world Y=1.46
(`floorOffset - 0.25`). The plank and adopted military crate remain above
it, preserving their outside color and sunlight-depth concealment. The
startup fixture-owner bounds still contain the crate after the floor change:
the crate's local Y range [1.44125, 2.47875] fits within [0.23, 4.45],
with its unchanged X/Z bounds fully contained. Its exact world transform
and ordinary-prop classification are preserved.

All geometry, materials, placement, wheels/bogies, ramps, map colliders,
authored walk surfaces, physical sight/ballistic occluder metadata and
player-origin vision rules are retained. The new tag is presentation-only
and does not set `occluder`, alter `visionOccluder`, fabricate a collision barrier or
change the existing fixed physical roof proxy.

## Verification limits and ordinary runtime review

Verification is independent source review, `node --check` and
`git diff --check`; the normal build is performed separately. No new test,
harness, script, simulation, instrumentation or application execution is
added or performed for this fix. Static checks or a successful build do not
establish runtime visual, movement or performance acceptance. Category
partitioning and cargo ownership can change existing batch/material buckets;
no measured performance improvement is claimed.

After authorized publication, runtime Railyard review requires the normal
campaign unlock and ordinary map entry. Do not bypass progression, inject
state, use cheats or undertake unrelated quest work solely to make this QA
possible; leave runtime acceptance pending if the map is not unlocked.
When normally available, inspect both side apertures from outside: wheels,
bogies, chassis, couplers and steel shell should remain visible while the
plank floor and crate retain the existing room concealment. Enter by the
existing ramps, confirm cargo/floor disclosure and full roof cutaway, then
exit and confirm concealment/roof restoration. Check movement outside the
ramp and along its edges, plus ordinary head-contact concealment; compare
neighboring closed cars, and repeat normal raid teardown/re-entry without
assuming that source review proves these flows.
