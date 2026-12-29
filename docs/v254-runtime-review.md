# v254 Mac runtime observations

Observed 2026-10-11 UTC using the existing Chrome window and official game/AI
Lab/performance-route controls. Runtime: `70530ab05808833c`; source:
`6b26b3fb701712a9a3ea19f8bee0600a31673dcd`. No new tests, harnesses, injected
game state or instrumentation were written. Raw artifacts remain on the Mac.

## Combat observations

- Lab08 guard: initially unaware, received finalized damage 21.3934, entered
  `combat: hit` at game time 2.2s and pursued the captured hit clue without
  direct sight at 2.5s. First counter-projectile contact was at 3.5049s.
- A separate already-engaged guard received three damage contacts totalling
  68.3293 and continued firing.
- Existing Lab04 actor 9 is a scav through the scene's role assignment; the
  displayed lab name alone does not establish its role. Its pistol log and
  twelve-round magazine were observed. It survived a body damage contact of
  22, then the same actor fired at 24.9911s without another player shot. This
  was an already-engaged condition, not an unaware scav's first response.
- Sound investigation, stationary aiming/firing states, approach movement
  between firing and pause/resume were observed. Exact instantaneous movement
  at each shot and the 2.5m displacement were not quantitatively verified.

The exact doubled-radius boundary, strict 1.5s/one-damage thresholds, missing
source receiver cases and timing independence of every firing window remain
unverified at runtime. These observations do not establish full original-game
behavior parity or all safety-gate boundary cases.

## Official Sawmill route

Two round trips completed in 418.6967 active seconds. There were 504 records,
zero missing records, no truncation and no cancellation event. All 319 sampled
`blockedSeconds` values were zero; unsampled brief physical stalls are not
therefore ruled out. Only `running/walking` windows are averaged below.

| Leg | FPS | CPU ms | AI ms | Render ms | World update ms | Renderer other ms | GPU mean ms | Worst frame ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 out | 59.99 | 8.216 | 1.985 | 4.490 | 0.607 | 3.871 | 8.166 | 33.4 |
| 1 back | 60.00 | 4.984 | 1.750 | 2.275 | 0.349 | 1.921 | 9.607 | 17.8 |
| 2 out | 59.96 | 9.575 | 2.452 | 5.563 | 0.863 | 4.690 | 10.398 | 33.4 |
| 2 back | 60.00 | 5.926 | 1.843 | 3.167 | 0.498 | 2.665 | 10.986 | 17.8 |

GPU means are weighted over valid samples and are not percent GPU utilization.
The complete initial loading cost was not collected. The initial boundary
sample's CPU/render was 28.4/6.7ms and is excluded, as are 22 planning windows.

## Comparison limits

The previous v248 final return averaged 49.55 FPS, CPU 16.600ms and render
10.391ms; that deterioration was not reproduced here. This is not a controlled
measurement of an individual optimization:

- Buffer changed from 1750×1016 to 1750×946, 6.89% fewer pixels; pixel ratio and
  cap remained 1.25.
- Objects changed 8367→7997, meshes 6077→5707 and geometry 1004→975. Textures
  stayed 54 and programs 31.
- The final-leg mean draw count was 1683.13→1474.37 and triangle count
  1,914,997→1,731,327. Other legs did not uniformly have less draw work.
- NPC totals and individual states were not collected in either run.
  `hiddenActors` is not a total NPC count; differences cannot be relabelled as
  proof of changed NPC population.
- The v248 full initial loading cost was also excluded; its boundary CPU/render
  was 9.1/4.1ms and 23 planning windows were excluded.

No thermal, driver or background-app cause is established. The observed
completion and steady leg averages are useful regression evidence, not proof
that all reported hitches or their root cause have been fixed.
