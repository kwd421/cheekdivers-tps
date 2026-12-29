import { numberFields } from "../../engine/lib/object-shape.js";
import { anchorMatrix } from "./hit-pose.js";

// The actor owns this source (hit-volumes.js provider "actorCapsules"): the engine's HitPoseSource contract
// (engine/contracts/hit-pose.js) made from the game's body anchors. Anchor
// matrices use its numeric transform and hit-pose.js pose; no model or
// scene-graph matrix is read.
// A volume's use: "aim" (the cursor only), "flight" (bullets only), "drawn"
// (the body as it is drawn, for games of exact bullets: source.drawn,
// combat/ballistics.js), or all of them when unset; a picture-shaped body can
// be pointed at as drawn and shot as it stands.
function list(hitVolumes, ...uses) {
  return hitVolumes.filter(volume => !volume.use || uses.includes(volume.use)).map(volume => ({
    anchor: volume.anchor, turret: volume.turret, center: Array.from(volume.center), radii: Array.from(volume.radii),
    weakPoint: Boolean(volume.weakPoint), part: volume.part ?? null,
    crouch: volume.crouch ? Array.from(volume.crouch) : null,
    prone: volume.prone ? { center: Array.from(volume.prone.center), radii: Array.from(volume.prone.radii) } : null,
  }));
}
// crouched(): whether the owner crouches now; a volume with a crouch centre
// then stands there. Lying (pose.lie .5 and over, a dive): a volume with a
// `prone` shape { center, radii } takes it.
export function createActorHitPoseSource(transform, pose, hitVolumes = [], crouched = () => false) {
  const volumes = list(hitVolumes, "aim"), flight = list(hitVolumes, "flight"), drawn = list(hitVolumes, "drawn");
  const root = {};
  numberFields(root, ["x", "y", "z", "rx", "ry", "rz"]);
  // Geometry/order are fixed at creation. Output storage belongs to the caller;
  // none of these copied values escape through it.
  function readRoot(out) {
    const { position, rotation } = transform;
    out.x = position.x; out.y = position.y; out.z = position.z;
    out.rx = rotation.x; out.ry = rotation.y; out.rz = rotation.z;
    return out;
  }
  function copy(volume, out) {
    anchorMatrix(out.matrix, volume.anchor, readRoot(root), pose, volume.turret);
    const prone = volume.prone && pose.lie >= .5 ? volume.prone : null;
    const center = prone ? prone.center : volume.crouch && crouched() ? volume.crouch : volume.center, radii = prone ? prone.radii : volume.radii;
    for (let i = 0; i < 3; i++) {
      out.center[i] = center[i];
      out.radii[i] = radii[i];
    }
    out.weakPoint = volume.weakPoint; out.part = volume.part;
  }
  const origin = out => {
    const p = transform.position;
    out.x = p.x; out.y = p.y; out.z = p.z;
  };
  return {
    count: volumes.length,
    flightCount: flight.length,
    origin,
    // A source of its own: bullets test the drawn volumes. Null: the body has none.
    drawn: drawn.length ? { origin, flightCount: drawn.length, readFlightVolume(i, out) { copy(drawn[i], out); } } : null,
    // The root's position and XYZ rotation, and the pose numbers, for other
    // anchored points (the muzzle, weapon-pose.js).
    root: readRoot,
    get pose() { return pose; },
    isWeakPoint(i) { return volumes[i].weakPoint; },
    readVolume(i, out) { copy(volumes[i], out); },
    readFlightVolume(i, out) { copy(flight[i], out); },
  };
}

// Compatibility adapter for standalone presentation tools. Rules use the numeric source.
export function createHitPoseSource(model, pose = model.rig?.pose) {
  return createActorHitPoseSource(model.transform, pose, (model.hitVolumes || []).map(v => ({
    ...v, center: v.center.toArray?.() || v.center, radii: v.radii.toArray?.() || v.radii,
  })));
}
