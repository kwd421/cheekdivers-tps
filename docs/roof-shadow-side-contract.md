# Open roof shadow-side contract

Source-only candidate, 2026-10-10, based on v203 (`c1bdcfd`). Changes are
limited to the pitched `roof()` material and disposal of the unused pitched
roof constructed for flat/clinic buildings.

## Bounded cause and change

The supplied house screenshot was inspected at its actual pixels. It shows
thin diagonal shadow stripes projecting past the roof alongside a smaller
wall/base shadow. Pixels alone do not establish the responsible render pass
or prove that every apparent gap has one cause.

Source confirms that `roof()` creates two gable triangles and four outward,
upward-facing slope triangles, with no underside. Its cached
`MeshStandardMaterial` uses the default `FrontSide` and no `shadowSide`
override. The renderer uses `PCFSoftShadowMap`; installed Three r180's
`WebGLShadowMap.getDepthMaterial()` maps `FrontSide` to `BackSide` for this
shadow type unless `material.shadowSide` is supplied. The sun's offset is
`(-45, 80, 35)`. Slopes facing that elevated sun are therefore culled from
the default shadow pass. The separately modeled raised seams are closed box
beams and still cast thin stripes. This is a concrete missing-roof-caster
mechanism consistent with the screenshot, not a measured proof that the
whole visible separation will be resolved.

Each pitched roof now clones its cached color material and sets only
`shadowSide = THREE.DoubleSide`. Main rendering retains `FrontSide`.
Geometry, normals, index order, colors, roughness, metalness, transforms,
seams and their shadows, cast/receive flags, collision, player/NPC sight,
vision-depth proxies, room visibility and cutaways are unchanged. No global
bias, normal bias, light position, shadow filter, map size or player-origin
angular-visibility code changes are included. The same helper also fixes the
open drying-shelter roof; closed flat/clinic roofs keep their prior material.

## Ownership and batching

`material(color)` remains shared and cached. Three material cloning copies
`userData`, so the roof clone explicitly removes its inherited `shared`
flag. World teardown can then dispose it using the existing owned-material
set. Visibility and player-vision wrappers copy `shadowSide`, retain their
existing clone ownership, and restore the originals before world disposal.
Sight and vision-depth proxies use their own DoubleSide materials and do
not depend on this shadow-side override.

Static batching keys by material UUID. The roof-owned clone is a singleton,
so it does not merge into color-matched walls or trim; building roof groups
also retain their existing protected boundary. The shelter's roof color is
used only by that roof in current source. No global material variant cache
or persistent owned-material reference is added. This allocates one owned
material per retained pitched roof; no FPS benefit is claimed.

Flat/clinic construction immediately removes the temporary pitched roof.
Its freshly owned geometry and material are now disposed there because
world traversal cannot reach a detached mesh. The actual flat roof remains
unchanged.

## Verification and required actual QA

Verification is limited to source review, `node --check` and
`git diff --check`. No tests, harness, simulation, build, browser/Mac
execution, benchmark, commit, push, deploy or upload was run for this
candidate. The existing v203 performance capture does not validate this
unpublished change.

After authorized publication, actual same-location QA should compare
sunlight shadows on and off, inspect the affected house at multiple normal
camera angles, and confirm a continuous roof footprint while retaining the
modeled seam detail. Check roof hide/show and indoor cutaways, the drying
shelter, flat/clinic roofs, and repeated raid entry/exit for disposal
regressions. Player-origin angular visibility remains a separate issue.
No live visual or lifecycle pass is claimed by these source checks.
