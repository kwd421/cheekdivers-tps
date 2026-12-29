# v256 observed play and performance

The existing Mac Chrome work tab reported runtime `6d1278082578b068`.
Observations on 2026-10-11 UTC used only existing UI, diagnostics and exported
records. No new test, state injection or instrumentation was introduced.

## Rooms, roofs and sunlight

RANGER POST retained front/rear room concealment in both directions, hid its
roof indoors and restored the roof when leaving through the open exterior
door. This initial v256 check occurred at night and did not verify sunlight.

The workshop was then reached in a separate daylight, ephemeral perf-route
run. The existing route pause button stopped automatic walking while retaining
observation invulnerability. After pausing on the western road at 22.5 seconds,
ordinary movement covered outside, east room, south connection, west room,
east room and outside again. Only the occupied room's floor and fixtures were
shown. The retained western roof hid in either room and restored on exit.
Observable barrel/crate shadows switched with their fixtures, without residual
shadows in the inspected areas. NPC-obscured entrance floor, isolated workbench
shadows and exact frame boundaries were not verified. This manually interrupted
run is not a valid full-route performance comparison.

## Separate uninterrupted performance route

The official two-round-trip route completed in 416.363 seconds with 498 records,
no missing records and no pause/hidden events. Sunlight shadows were enabled;
buffer 1750x946 and pixel ratio 1.25 matched the prior v254 comparison. A brief
computer-connection notification had no corresponding route interruption in
the saved records. A temporary character death after completion was excluded.

Walking-window results, ordered first outbound, first return, second outbound,
second return:

- FPS: 60.000 / 59.998 / 60.000 / 59.998
- CPU ms: 4.046 / 4.604 / 5.238 / 5.617
- Render ms: 2.105 / 2.239 / 2.906 / 3.163
- AI ms: 1.082 / 1.521 / 1.539 / 1.681
- World-update ms: 0.327 / 0.366 / 0.499 / 0.516
- GPU mean ms: 7.011 / 8.490 / 10.228 / 10.395
- Worst frame ms: 17.8 / 17.8 / 18.7 / 17.8
- Draw count: 617 / 806 / 1518 / 1736
- Triangles: 620159 / 863105 / 1762121 / 2050693

No large sustained regression was observed in this run. GPU means were lower
than v254, but scene visibility and combat history differed; this does not
isolate a causal benefit of the code change. Second-return draw/triangle counts
were approximately 17.7%/18.4% greater than v254.

The separate maximum transition frame, 32.9ms, occurred 0.4815 seconds after
capture began at the first waypoint's planning-to-walking transition. Its CPU
was 7.6ms and render 3.8ms; same-frame AI/world/GPU values were absent, so the
cause cannot be identified from these records.

Objects 8004, meshes 5713 and geometries 984 were constant across samples.
Second-return hiddenActors averaged 51.016, versus v254's 55.943. Flash actor/
material counts reached 33/1330 and stayed there after 322.18 seconds; draws
and triangles subsequently also decreased. These observations do not establish
continuing resource growth, a leak, cache trouble or a shader cause.

Completed work left only the game work tab on about:blank. Raw records stayed
on the Mac, and the ephemeral runs did not alter the campaign save. These
results do not cover later Railyard wagon authoring changes.
