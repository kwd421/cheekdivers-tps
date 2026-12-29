# Pure-near visibility sampling

Source change, 2026-10-09. The forward-depth loop skips its four taps only when
the near cube is eligible (`distance < viewNearFar - .3`) and planar distance
is at most 6.2m. In this region the existing `smoothstep(6.2, 7.4, planar)` is
zero, so the forward result has no weight. The original near branch and final
mix remain unchanged.

The full 3D eligibility check matters: a receiver with a small planar distance
but excessive vertical separation still requires forward depth. The transition
above 6.2m, near cutoff at 7.4m, invalid-forward fallback, four-tap coordinates
and weights, receiver limits, depth comparisons, occluders, texture resolutions,
nearest filtering, and disabled mipmaps are unchanged. The receiver's `dFdx` /
`dFdy` and normal construction remain outside the visibility branch.

This removes unused shader sampling and inverse-projection work at source
level. GPU compilers may flatten the branch, so it is not a measured FPS gain,
a Windows integrated-GPU performance result, or a fix for a visibility seam.

Only JavaScript syntax and static diff review are in scope here. Actual shader
compilation and screen regression remain pending: inspect fresh daytime/night
raids and resume/reentry; walk and turn across the 6.2–7.4m transition; check
walls, door/window openings, slopes and elevation changes, including the side
and rear near-circle area. No tests, simulations or benchmarks were run.
