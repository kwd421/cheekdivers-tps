# NPC helmet-detail diffuse-color batching

Source-only change, 2026-10-10, against clean v235. Only `Enemy` enables
`batchNPCHelmetColors`; the appearance option and `createHelmet`'s fourth
argument default to false and require `optimize`. Player helmets, body batching,
vest/backpack, weapons, gear color, visibility, poses and AI are unchanged.

## Source count and exact scope

The authored helmet has 24 meshes. Its existing UUID pass yields 13: the exact
roughness-0.66 DoubleSide shell, four exact roughness-1 DoubleSide patches and
eight detail material buckets. The new NPC path keeps those five protected
meshes and compiles the 19 plain roughness-0.85 FrontSide shared-material
details into two meshes, yielding seven. This is a source-derived reduction of
six possible submissions per completely submitted NPC helmet pass, not a
measured renderer, shadow-pass or FPS saving.

The existing `RigidVisualCache` diffuse-color compile runs inside `buildHelmet`
before the wearable UUID pass. It receives exact shell/patch references as
protected direct children and leaves their geometry, materials and gear tint
intact. No eligibility helper is exported, material eligibility is unchanged
and generic world batching is untouched. The existing fail-closed checks reject
unsupported detail leaves before cache lookup or color replacement.

The 16 thin boxes retain the exact metadata `{visionOccluder:false}`; the rim
and two chin cords retain empty metadata. The compiler partitions by complete
supported metadata and render/shadow states and copies the source state to each
output. Each bucket has its own white vertex-color material, so the later UUID
pass does not recombine them. Authored triangles, UVs, working-space diffuse
colors and transformed normals are retained; only fresh merged buffers change.
The same helmet group remains attached, follows the head and toggles as a unit.

## Cache, capacity and disposal

A dedicated `RigidVisualCache` reuses the existing implementation and its
64-entry cap. The fixed detail key excludes the shell's gear color because the
protected shell alone uses it. The outer wearable cache keeps its 64-entry cap
and adds an explicit NPC helmet-color mode to its existing kind/color/optimize
key, leaving player templates separate. Both ordinary template construction
and outer-cache-capacity fresh construction receive the mode.

Retained detail templates share immutable geometry and compatible white
materials; outer templates retain their existing immutable geometry sharing.
Shell/patch materials remain actor-private through the existing wearable clone
path. Removed private cord geometry is disposed once by the compiler's Set;
shared box geometry and source materials are untouched. If a cache cannot retain
new merged resources, they stay actor-owned unless the outer template retains
them, and existing appearance disposal releases unshared geometry/materials.
No actor group, visibility or mutable material state is cached.

## Verification limits

Checked source ownership/counts, `node --check` on all three edited JavaScript
files and `git diff --check`. No game, tests, harness, simulation, browser, build,
commit or publishing was run. The current Mac QA remains on v235; actual QA of
this change is pending. It must check matched draw/triangle counts and render/FPS,
color/normal/shadow and emissive-flash restoration, gear visibility/tint and
repeated construction/teardown through cache-hit and capacity paths.

The preceding v235 body-only Lab 05 observation was 348 to 328 draws with
290,120 triangles unchanged; the full route still reached 47 FPS. Those results
do not verify this helmet change or resolve the remaining route slowdown.
