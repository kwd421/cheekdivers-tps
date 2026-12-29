import { createActorHitPoseSource } from "./hit-pose-source.js";

// Hit volume providers: what the rules read an actor's hit and aim volumes
// through (engine/contracts/hit-pose.js HitPoseSource; Character.hitPose,
// the worker mirror, the courier). A body profile names one in
// `hitProvider`; callers only use the source it returns.
// A provider is ({ profile, hitVolumes, transform, pose, crouched }) =>
// HitPoseSource: profile is the whole body profile (a provider reads the
// fields it needs from it, e.g. a skeleton or bone list), hitVolumes the
// volume list to use (the profile's unless the caller resolved its own, as
// the courier does from a body's createHitVolumes), transform the actor's
// numeric root, pose its hit-pose.js numbers, crouched() whether it crouches.
//   actorCapsules (default): the volumes fixed to the actor's anchors (root,
//     torso, head, board) from its transform and pose numbers: walking does
//     not move them; crouching, the roll, motion.duck and a flinch do.
// A third-person mode can add one here (e.g. capsules on a pose's bones,
// Unreal's Physics Asset): it needs the pose in the simulation (a Worker or
// a co-op host has no view bones), so that is future work.
export const HIT_VOLUME_PROVIDERS = Object.freeze({
  actorCapsules: ({ hitVolumes, transform, pose, crouched }) =>
    createActorHitPoseSource(transform, pose, hitVolumes, crouched),
});

export function createHitVolumeSource({ profile = null, hitVolumes = profile?.hitVolumes ?? [], transform, pose, crouched = () => false }) {
  const name = profile?.hitProvider ?? "actorCapsules", provider = HIT_VOLUME_PROVIDERS[name];
  if (!provider) throw new TypeError(`Unknown hit volume provider: ${name}`);
  return provider({ profile, hitVolumes, transform, pose, crouched });
}
