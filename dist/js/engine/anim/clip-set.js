import { qSlerp, qMultiply } from "./pose-math.js";
import { trackSampler } from "./track-sampler.js";

// A model's clips as samplers on its rig's bones, built once per (clips,
// rig) at load and shared by every copy: a copy keeps only its pose buffer.
// Only keyframe samplers are used (track-sampler.js; no AnimationMixer, no
// bindings per copy); a sampled value is read at once, so copies share
// the samplers. On a rig with sides (rig.js), each clip also comes
// mirrored as "<name>:mirror": each track drives the other side's bone
// (rig.mirror) and its local transform flips across the body (Blender's
// paste flipped: rotation (w, x, -y, -z), position (-x, y, z)); the rig
// must be symmetric. Tracks of bones the rig lacks are left out.
//   clip = { name, duration, tracks: [{ bone, rotation, interpolant }] }
// Clips: anything with name, duration and tracks of { name: "<bone>.<property>",
// times, values, getInterpolation() } (THREE.AnimationClip).
// (The chibi skins' view/actors/chibi-clip-tracks.js does the same on bone
// objects until they move onto this, plan card A4a; it goes in A9.)
export const MIRROR = ":mirror";
const built = new WeakMap();

function mirrored(sampler, rotation) {
  const out = new Float32Array(rotation ? 4 : 3);
  const flip = (value) => {
    out.set(value);
    if (rotation) { out[1] = -out[1]; out[2] = -out[2]; } else out[0] = -out[0];
    return out;
  };
  return { sample: (input, at) => flip(sampler.sample(input, at)), evaluate: (t) => flip(sampler.evaluate(t)) };
}

export function createClipSet(clips, rig) {
  let byRig = built.get(clips);
  if (!byRig) built.set(clips, byRig = new WeakMap());
  let set = byRig.get(rig);
  if (set) return set;
  const byName = new Map();
  for (const clip of clips) for (const mirror of rig.mirrored ? [false, true] : [false]) {
    const tracks = [];
    for (const track of clip.tracks) {
      const [source, property] = track.name.split(".");
      if (property !== "quaternion" && property !== "position") continue;
      const own = rig.index(source), rotation = property === "quaternion";
      if (own < 0) continue;
      const sampler = trackSampler(track, rotation);
      tracks.push(Object.freeze({ bone: mirror ? rig.mirror[own] : own, rotation, interpolant: mirror ? mirrored(sampler, rotation) : sampler }));
    }
    const name = clip.name + (mirror ? MIRROR : "");
    byName.set(name, Object.freeze({ name, duration: clip.duration, tracks: Object.freeze(tracks) }));
  }
  set = Object.freeze({ rig, get: (name) => byName.get(name) ?? null, has: (name) => byName.has(name), names: [...byName.keys()] });
  byRig.set(rig, set);
  return set;
}

// Writes `clip` at time input[at] (seconds, the caller clamps or wraps it)
// into `pose`, bone by bone through `mask` (rig.mask(); null = every track
// at full weight): a weight under 1 pulls the written value toward rest by
// 1 - w (Quaternion.slerp, Vector3.lerp).
export function sampleClip(clip, input, at, pose, mask = null) {
  const tracks = clip.tracks, q = pose.q, p = pose.p;
  for (let t = 0; t < tracks.length; t++) {
    const { bone: i, rotation, interpolant } = tracks[t];
    const w = mask ? (rotation ? mask.q[i] : mask.p[i]) : 1;
    if (!(w > 0)) continue;
    const value = interpolant.sample(input, at);
    if (rotation) {
      q[i * 4] = value[0]; q[i * 4 + 1] = value[1]; q[i * 4 + 2] = value[2]; q[i * 4 + 3] = value[3];
      if (w < 1) qSlerp(q, i * 4, mask.rest.q, i * 4, mask.pullQ, i);
    } else {
      p[i * 3] = value[0]; p[i * 3 + 1] = value[1]; p[i * 3 + 2] = value[2];
      if (w < 1) {
        const r = mask.rest.p, k = mask.pullP[i], b = i * 3;
        p[b] += (r[b] - p[b]) * k; p[b + 1] += (r[b + 1] - p[b + 1]) * k; p[b + 2] += (r[b + 2] - p[b + 2]) * k;
      }
    }
  }
}

// Lays `clip` at time input[at] over the pose as its change since the
// clip's first frame, on the mask's bones' rotations only (a shot's kick over
// an IK hold; clip-layer.js layerClipDelta's arithmetic): rotation = rotation
// x (first^-1 x now). Positions are left alone.
const FIRST = new Float64Array(1), delta = new Float64Array(8);
export function layerClipDelta(clip, input, at, pose, mask) {
  const tracks = clip.tracks, q = pose.q;
  for (let t = 0; t < tracks.length; t++) {
    const { bone: i, rotation, interpolant } = tracks[t];
    if (!rotation || !(mask.q[i] > 0)) continue;
    const first = interpolant.sample(FIRST, 0);
    delta[0] = -first[0]; delta[1] = -first[1]; delta[2] = -first[2]; delta[3] = first[3];
    const now = interpolant.sample(input, at);
    delta[4] = now[0]; delta[5] = now[1]; delta[6] = now[2]; delta[7] = now[3];
    qMultiply(delta, 0, delta, 0, delta, 4);
    qMultiply(q, i * 4, q, i * 4, delta, 0);
  }
}
