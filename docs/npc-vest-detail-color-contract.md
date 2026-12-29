# NPC vest-detail diffuse-color batching

Source-only change, 2026-10-11, against v248 (`d2329bb`). Only `Enemy` enables
`batchNPCVestColors`; the appearance option and `createCarrier` fourth argument
default to false and require `optimize`. Player construction, backpack, torso,
weapons and the existing body/helmet paths retain their behavior.

## Exact scope and source count

`buildCarrier` passes the exact two plate meshes, four curved UV-less side-band
meshes and two entire shoulder-strap groups as protected direct children to the
existing strict `RigidVisualCache` diffuse-color compiler. The remaining 14
direct box leaves are two shoulder buckles, three pouches, three flaps, three
small buckles, two webbing bands and one patch. Their six diffuse colors share
plain roughness-0.85 FrontSide material state and exact
`{visionOccluder:false}` metadata, so they become one vertex-color mesh.

This color pass precedes the unchanged wearable UUID pass. That pass still
combines the plates/side bands into one mesh and shoulder cords into one mesh,
while retaining the two private strap surfaces. Six detail meshes become one,
giving a source-derived total of 10 to 5 vest meshes. This is five fewer possible
submissions per completely submitted vest pass, not a measured renderer or FPS
saving. Authored triangle shape/count, normals, UVs, working-space diffuse
colors, shadow flags and other render/material state are retained. The merged
detail bound covers all 14 boxes and may submit more triangles when partially
clipped. The exact vest group still follows the torso and toggles as one unit.

## Cache and ownership

A dedicated 64-entry detail cache uses `vest-details-v1`; its key excludes gear
color because only the protected plates/bands use that color. The outer
64-entry wearable cache adds `npc-vest-colors-v1` to the existing kind/tone/
optimize key, separate from player and helmet modes. Both retained-template
and outer-capacity fresh construction receive the mode. New authored detail
shape/color changes must bump these explicit versions.

The compiler keeps its fail-closed eligibility and state partitioning. Source
shared box buffers/materials are untouched. Fresh merged buffers and the white
vertex-color material become shared only when a cache retains them; otherwise
existing appearance teardown owns their disposal. Outer templates retain the
existing actor-private material clone path and never share actor groups or
visibility. Local detail matrices freeze, while world transforms remain live.
Existing presentation/hit-flash clones retain vertex colors and restore the
exact original material references; their cleanup and cache lifetimes are
unchanged. No per-frame work or cache-capacity fallback is added.

## Verification limits

Source review, JavaScript syntax checks and `git diff --check` only. No new tests,
harnesses, simulations, instrumentation, game/browser/Mac use, build, commit or
publication. Actual draw/triangle counts, visual/normal/shadow parity, stencil
and emissive-flash restoration, cache-hit/capacity teardown and matched render/
FPS impact remain unverified.
