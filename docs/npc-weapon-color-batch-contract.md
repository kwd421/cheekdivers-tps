# NPC fixed weapon diffuse-color batching

Source-only opt-in, 2026-10-10, against clean v239. `EnemyFire` passes
`npc-weapon-fixed-colors-v1:${kind}` and the existing fourth argument `true` to
its weapon-root `RigidVisualCache.compile` call. This replaces the UUID pass on
the original fixed leaves; it does not run after UUID batching. The exact
protected `slide`, `pump`, `magazine`, `muzzle` and `attachmentGroup` roots stay
attached. Factory, moving-root batching, player weapons, root anchors, firing,
AI and held wagon are unchanged. All work remains construction-only.

## Source-derived counts

For completely submitted base weapons, excluding conditional flash/attachments:

| Kind | Fixed UUID → color meshes | Fixed shadow meshes | Moving meshes, unchanged | Total meshes |
| --- | --- | --- | --- | --- |
| pistol | 8 → 3 | 6 → 2 | 4 | 12 → 7 |
| carbine | 8 → 3 | 6 → 2 | 3 | 11 → 6 |
| shotgun | 7 → 3 | 5 → 2 | 3 | 10 → 6 |
| marksman | 11 → 3 | 8 → 2 | 3 | 14 → 6 |

The three semantic buckets preserve cast/receive-shadow flags and exact empty
versus `visionOccluder:false` metadata. These counts come from source inspection,
not observed renderer submissions or measured render/FPS improvements. Coarser
merged bounds may submit more triangles when a weapon is partly clipped.

## Eligibility, identity and ownership

All current authored fixed leaves are ordinary single-material meshes with
roughness 0.85, metalness 0 and only diffuse-color differences. The existing
strict compiler retains every eligibility guard and creates fresh transformed
UV/normal/RGB buffers with working-space colors and compatible white
vertex-color materials. Source buffers/materials remain untouched.

Unsupported color roots remain intact before cache lookup; there is no UUID
fallback. Future textures, shader hooks, different non-color material state,
non-leaf children or other unsupported content can therefore lose the former
UUID batching benefit. Review new content against the existing guards rather
than loosening them, and bump the explicit content version when cached fixed
shapes/colors change.

The NPC weapon cache retains its separate 16-entry cap. The existing color-mode
prefix plus this explicit version/kind and source render/occlusion states keep
its identity separate from UUID templates. Player and moving caches are
untouched. Existing cache-hit disposal releases removed private leaf geometry;
at capacity, new merged geometry/materials remain actor-owned for disposal.
Stencil and hit-flash wrappers retain `vertexColors` and the exact protected
roots. The RGB Standard variant can share with NPC body/helmet in principle;
actual shader-program counts have not been verified.

## Verification limits

Checks: source review, `node --check dist/js/rules/combat/enemy-fire.js` and
`git diff --check`. No executable tests, harnesses, simulations, game/browser/Mac
QA, build, commit or publication were run for this patch. Actual QA must check
all four weapons' colors/normals/shadows, moving mechanisms and muzzle/attachment
anchors, stencil visibility, hit-flash restoration and cache-hit/capacity
disposal, then establish draw/program counts and matched performance impact.
