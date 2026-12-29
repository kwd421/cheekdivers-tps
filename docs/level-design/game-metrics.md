# Game metrics for level design (measured from the code, 2026-11-16)

**분리 전 측정** · 당시 카메라와 적, 거리를 [현재 TPS](README.md)의 조정값으로 쓰지 않는다. 현행 데이터와 해당 빌드에서 다시 잰다.

Every number here was read from `dist/js` (file in brackets). The research notes
(`shooter-level-design.md`) assumed a 30 m view and 5 m/s; the real game is
tighter. **Design from this file, not from those assumptions.**

## Player

| | Value | Source |
|---|---|---|
| Walk / sprint / crouch | 3.25 / 5.5 / 1.65 m/s | rules/simulation/player-stamina.js |
| Sprint lasts | about 7.5 s (100 stamina, 13/s), then exhausted until 25 | same |
| Roll | 4 m in 0.55 s, 0.5 s cooldown | rules/simulation/roll.js |
| Aiming / healing / shallow water | x0.5 / x0.45 / x0.7 speed | player-stamina.js, map-field-rules.js |
| Body | radius 0.46 m, 1.91 m tall (1.79 crouched), HP 40 | player-controller.js, vitals.js |
| Step up / down, slope | 0.42 / 0.62 m, gradient 0.95 | rules/game/world-query-rules.js |
| Vault, climb, ladder | none | |

## Camera and what the player sees

- Ground on screen at default zoom: **16.5 m left/right, 12.5 m up/down** (22.5 m to the top corners). Zoom only goes in. Yaw 43°, `[` `]` turn it.
- The player's own vision: 32 m range, 120° cone by day (25 m, 70° at night); 3.8 m all round. Enemies outside it are hidden.
- Tall things (over 1.4 m: `occluder`), roofs, trees fade around the player.

**One screen is about 16 m and 5 s of walking.** A 200 m map is twelve screens across.

## Enemies (content/ai/archetypes.js)

| Role | HP | Gun | Sight / FOV | Notes |
|---|---|---|---|---|
| scav | 35 | tt33 pistol | 15 m / 100° | the common one |
| guard | 45 | carbine, vest and helmet | 15 m / 100° | |
| marksman | 65 | marksman rifle | **42 m / 78°** | sees and shoots from two screens away |
| foreman, signalChief, boss | 72 | shotgun / carbine | 16 m / 100° | named; a group with one shares targets |
| scavMelee, charger | | | | **never spawn** (charge tactic is filtered out, rules/ai/system.js:62) |

- Crouching cuts their quiet sight to x0.78 (11.7 m). Within 1.25 m they see all round. Hit recently: sight x2.
- They hear (walls do not block): footsteps 2.2 m crouched / 7 m walking / 15 m sprinting; gunshots by weapon (pistol 20 m, smg 26 m, carbine 29 m, marksman 35 m, slingshot 2.2 m); a grenade bounce 20 m.
- `investigateGunfire`: a quiet enemy that hears a shot walks to it.
- They do not use cover, flank or throw grenades. They shoot when they see the player within reach, step 2.5 m between bursts, chase 8 s / 35 m, search 8 s.
- Patrol: spawn at `patrol[0]`, loop the points, 1.1 s pause each. Patrol 1.6 m/s, chase 3.8 m/s.
- Deep water stops them too. Shallow water does not slow them (slow zones are the player's only).
- Shipped maps run about 20–30 enemies (sawmill population); the test lab runs 30.

## Weapons (content/weapons.js): range, half damage past

tt33 / Glock 16.5 m, 8.5 m · slingshot 18 m, 9 m (near silent) · shotgun 17 m · smg 21.5 m, 11 m · carbine 24.7 m, 12.5 m · marksman 30.7 m, 15.5 m. Grenade throw 14 m, blast 6.5 m.

**Fights are won inside 8–12 m.** Past half range a shot does half damage.

## Cover and sight

- An enemy sees the player if either ray (eye 1.58 m → head 1.7 / 1.48 crouched, → torso 1.04 / 0.8) is clear.
- So a wall hides a crouched player only from **1.5 m** up and a standing one from **1.7 m**. A 1.1 m wall hides nobody.
- Real low cover is a sandbag wall (collider kind `cover`, 200 HP): within 1 m of it the far side's shots are stopped, and the player shoots over it (rules/combat/cover.js).
- Fences (`fence`, `wire-fence`, `railing`, `grating`) stop walking, not sight or bullets.
- Tree trunks stop bullets, not sight. There are no bushes or tall grass that hide anyone.
- Sandbag walls and vehicles can break. The Porter and Grandeur share a 6.5 m hull blast. Damage falls from 120 to 84 beyond 3.25 m and to 48 beyond 4.875 m (`content/world/vehicles.js`, `rules/simulation/grenade-rules.js`, 2026-12-22).

## Exits and missions (rules/campaign/mission-rules.js)

- Exit ring is 1.14 m whatever `radius` says. Stand in it: free 4 s, fuel 6 s (needs `requires: {fuel: 1}`, 40 m noise), powered 6 s (`{battery: 1}`, 40 m noise), repair 4 s (wood, tools), radio 10 s (shelter upgrade, 65 m noise). Non-free exits take F and a 3–4 s preparation first.
- A building door with `extract: true` ends the raid on F; `link` pairs two doors. Both refuse while an enemy is in combat with the player.
- No raid timer. No keys for outdoor buildings.
- A mission is `{ item, objective: {x, z} }` on the map; the item comes from a loot table that guarantees it (`documents` → manifest, `quest` → transmitter, `battery` → battery).

## Numbers to design with (derived)

| | Value | Why |
|---|---|---|
| Screen | 16 m radius | camera |
| Stealth bubble | stay 15 m from a scav's front, 12 m crouched; do not sprint within 15 m | sight, footsteps |
| Fight distance | 6–12 m | half-damage ranges |
| Cover spacing inside a site | 3–5 m | a roll is 4 m |
| Cover spacing on a route | 8–10 m at most | 1.5–2 s of sprint |
| Real cover height | 1.7 m and up, or sandbags | sight rays |
| Marksman lane | up to 42 m, must be announced (a tower, a ridge) and have a covered way round | 42 m sight against a 16 m screen |
| Groups a pistol shot should not chain | 25 m or more apart | 20 m pistol noise |
| Groups a carbine shot should not chain | 32 m or more apart | 29 m carbine noise |
| Site to site | 45–60 m | 14–18 s walk, three screens |
| Whole map edge to edge | about 60 s walking | 200 m |
