# Nearby door and loot targeting

## Selection and input

MissionRuntime retains the first opportunity to consume E for an exit preparation or the harbor transmitter. Ready extraction keeps T and the existing combined T/E prompt. RaidInventory still updates Tab, corpse creation, open-container reach, discovery and live UI before movement. It no longer consumes the local loot E action there.

After the ordinary aim-camera and player movement updates, TraversalMode picks one accessible nearby loot candidate and one nearby door. If the current pointer ray intersects one of those candidates' existing collision volumes, that candidate wins. If it intersects both, the nearer ray intersection wins. If neither is hit or the pointer is outside, the nearer planar interaction center wins; an exact proximity tie retains loot. The selected result supplies both the prompt and the sole remaining local E action. No global door priority, scene-wide raycast, new input binding or synthetic aim hitbox is introduced.

Loot keeps its existing 2.6m range, 1.8m floor-height limit, occupied-room permission and physical reach trace. Its own crate collider is excluded from the reach obstruction check and reused for pointer selection. Corpse and dropped-bag candidates without an existing world crate collider keep proximity selection; this change does not invent collision volumes for them. It still selects the nearest eligible candidate of each kind, rather than introducing a new global aim search across every container or door.

## Doors and reachable entry

The dynamic door record is the transformed leaf center, not its hinge/root origin. Registration additionally captures the closed transform and authored spec center once, including the internal medicine-room door's offset center. The closer of that entry record and the current leaf supplies proximity/range, so an open sliding leaf can still be closed from the entrance. The existing strict 2.7m planar range and 2m floor-height limit remain.

The chosen entry/leaf center must pass the ordinary physical reach trace, excluding only that same door ID. Other doors, walls, crates, terrain and physical roofs remain blockers, including on the route to the fixed entry anchor. The original structural-door exception to room permission is preserved: a door remains selectable before entering its hidden room, and room-rectangle boundaries cannot block opening it. Indoor loot still requires occupied-room permission. Only the current physical leaf participates in cursor collision. An open doorway does not become a ghost aim collider. Door collision, animation and AI door use are unchanged.

## Existing state behavior

Dead or inactive players and an open inventory do not receive a local E target. Door interaction remains unavailable while rolling. Loot's previous ability to open during a roll is retained; roll frames do not reuse a stale pointer ray. Opening loot still cancels a path, reload and treatment through the existing inventory open flow, and preserves first-search save behavior. Door opening does not newly cancel healing. Lock/key checks, door event callbacks, noise and messages remain in the same door action. Mission channeling, preparation and extraction rules are unchanged.

The local action is now resolved after movement, so a frame containing movement and E uses the resulting reachable position. This ordering also applies to simultaneous roll-start/E input; it has not been play-verified.

## Verification limits

Traversal passes an optional access predicate to the existing nearest-door scan. It checks physical reach only after range/height pass and only for a door closer than the best currently reachable candidate. A blocked nearer door therefore cannot hide a farther reachable one. Registration order and strict-distance ties remain unchanged; callers without a predicate keep the unfiltered proximity behavior. Each access evaluation is an ordinary short reach trace, not an additional scene raycast.

This small arbitration patch does not retry one door's farther entry/leaf anchor if its closer anchor is blocked. Corpse/dropped-loot aiming without a world crate collider and aiming at a farther same-kind candidate remain limited by the nearest-candidate model. Overlapping door/loot aim adds at most two collider slab checks.

Only source review, JavaScript syntax checks and whitespace/diff inspection were performed. No build, automated test, gameplay simulation, browser/Mac input session, commit or deployment was performed for this patch. Door entry/closing, adjacent-crate selection, medicine-room unlocking and repeated UI/input flows still need ordinary real-player QA. The contract describes implementation, not observed gameplay acceptance.
