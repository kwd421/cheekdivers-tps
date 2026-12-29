// Clip samplers of one chibi skin, built once and used by every copy of it.
// A track names a slot (one bone property); each copy keeps only its own
// bone objects per slot. Sampled values are read at once, so copies can share
// the samplers.
export const MIRROR = ":mirror";
const SOFT_CURL = new Set(["Spine", "Chest", "Neck", "Head"]);
const UPPER_BODY = new Set(["Spine", "Chest", "Neck", "Head", "UpperArm_L", "Forearm_L", "Hand_L", "UpperArm_R", "Forearm_R", "Hand_R"]);
const built = new WeakMap();

// A clip played on the other side ("<name>:mirror"): left and right bones
// swap and each local transform flips across the body (Blender's paste
// flipped: rotation (w, x, -y, -z), position (-x, y, z)); the rig is
// symmetric (rig_butter.py).
function mirrored(interpolant, property) {
  const out = new Float32Array(property === "quaternion" ? 4 : 3);
  return { evaluate(time) {
    out.set(interpolant.evaluate(time));
    if (property === "quaternion") { out[1] = -out[1]; out[2] = -out[2]; } else out[0] = -out[0];
    return out;
  } };
}

// { slots: [{ bone, property, soft }], clips: Map name -> { duration, tracks: [{ slot, bone, interpolant, arm, upper }] } }
export function sharedClipTracks(clips) {
  let set = built.get(clips);
  if (set) return set;
  const slots = [], slotOf = new Map(), byName = new Map();
  for (const clip of clips) for (const mirror of [false, true]) {
    const tracks = [];
    for (const track of clip.tracks) {
      const [sourceName, property] = track.name.split(".");
      if (property !== "quaternion" && property !== "position") continue;
      const bone = mirror ? sourceName.replace(/_(L|R)$/, (m, s) => (s === "L" ? "_R" : "_L")) : sourceName;
      const key = bone + "." + property;
      let slot = slotOf.get(key);
      if (slot === undefined) {
        slot = slots.length; slotOf.set(key, slot);
        slots.push({ bone, property, soft: property === "quaternion" && SOFT_CURL.has(bone) });
      }
      tracks.push({ slot, bone, interpolant: mirror ? mirrored(track.createInterpolant(), property) : track.createInterpolant(),
        arm: /^(UpperArm|Forearm|Hand)_/.test(bone), upper: property === "quaternion" && UPPER_BODY.has(bone) });
    }
    byName.set(clip.name + (mirror ? MIRROR : ""), { tracks, duration: clip.duration });
  }
  built.set(clips, set = { slots, clips: byName });
  return set;
}
