# v184 actual Mac observations

2026-10-09, Chrome on the user's Mac, one existing shared app/tab.
Build game hash: `e5cf4a896813beac`. The existing authorized real-game
invulnerable route was used; no simulation or injected gameplay harness.

- Original-color own-player body was visible over an intact obstructing roof.
  Nearby enemy bodies remained occluded in the captured frame.
- An open-door exterior view exposed interior content. The user clarified at
  16:22 UTC that only actual room entry should reveal interiors. This v184
  behavior therefore fails the clarified requirement. No captured frame proves
  closed-door leakage; the earlier closed-door interpretation was withdrawn.
- E selected a nearby medical supply crate during the doorway approach;
  manual door operation and room entry were not verified.
- Enemies, health bars and detailed state labels overlapped near the entrance.
  The capture used `?perf-route=&ai-log=`. The detailed labels were also enabled
  in ordinary play at this version; later compact labels need ordinary-mode QA.
- Melee windup/attack effects were visible, but exact 0.5-second timing and
  movement lock were not established from the captured frames.

Partial route: 222.0986 active wall seconds, pass 2 waypoint 6. 277 records,
0 dropped, no truncation. Route completion and terminal tail closure are false.
Moving windows: 13,148 frames, weighted mean 59.97696 FPS, CPU submit 6.79931ms,
render submit 3.14859ms. These are not GPU or whole-machine measurements.

One 22-frame initial walking window had a 100.1ms worst frame. It ended at
982.8ms, after a 618.4ms walking transition; 21 moving frames and 1.213 distance
were recorded. Individual slow-frame timestamps are absent, so loading-to-walk
boundary and active-motion stall cannot be separated. No causal speedup claim
or full-route comparison is supported.

After inspection the same Chrome tab was unloaded to about:blank. No other
app was accessed. Captured PNG/JSON originals were preserved separately.
