import { FINGERS } from "../../content/anim/chibi-humanoid.js";

// The hold preview's hand fit: each hand laid on the gun as the gun is shaped.
// The palm first: the wrist moved off its point, against the way out of the
// palm (FINGERS.aim, the gun's space), until no palm vertex is in the gun,
// and back along the hand and across it to where its fingers, bent at the
// knuckle, pass the front of what it holds (the palm on the side, the fingers round the front:
// a rifle's firing hand "firmly grips", the other holds the fore-end in its
// palm; nrafamily.org "Master the Standing Shooting Position"). Then every finger, joint by joint from the knuckle: closed from open until
// one of its vertices would be in the gun, kept one step short of that (a
// finger that meets nothing closes to MOST). The result is the gun's
// visual.hands ({ R, L }: palm, curl), which the pose reads off the model
// (chibi-arms.js, chibi-procedural.js).
//   fitHands({ gun, measure, pose, sides }) -> { hands, left: { R, L } }
//   pose(): poses her again on the gun's values now; sides: ["R"] or ["R", "L"]
//   left: vertices still inside per hand after the fit (0 = clear)
//   slid: [off the gun, back along the hand, across it, bent finger vertices still in it] per hand
const PALM_STEP = 0.002, PALM_MOST = 0.05, CURL_STEP = 0.05, SLIDE_STEP = 0.008, SLIDE_MOST = 0.08, ACROSS_STEP = 0.01, ACROSS_MOST = 0.05, KNUCKLE = 1.35;
const MOST = Object.freeze({ Thumb: [0.7, 0.9, 0.9] }), MOST_FINGER = Object.freeze([1.5, 1.6, 1.3]);
const round = (v) => Math.round(v * 1000) / 1000;

export function fitHands({ gun, measure, pose, sides }) {
  const hands = structuredClone(gun.hands ?? {}), left = {}, slid = {};
  gun.hands = hands;
  for (const side of sides) {
    // The hand's own turn on this gun, where it has one (kept), else the common one.
    const shape = side === "R" ? "grip" : "support", aim = hands[side]?.aim, out = (aim ?? FINGERS.aim[shape]).palm, base = FINGERS.palm[shape];
    const { thumb, trigger, triggerRest } = hands[side] ?? {};
    const length = Math.hypot(...out), fit = hands[side] = {
      palm: [...base], curl: {}, ...(aim ? { aim } : null), ...(thumb ? { thumb } : null),
      ...(trigger ? { trigger } : null),
    };
    const along = (aim ?? FINGERS.aim[shape]).fingers, reach = Math.hypot(...along);
    // Across the hand, from its first finger to its last (the gun's space): against (fingers x palm), the thumb's side.
    const across = [-(along[1] * out[2] - along[2] * out[1]), -(along[2] * out[0] - along[0] * out[2]), -(along[0] * out[1] - along[1] * out[0])];
    const wide = Math.hypot(...across);
    // The fingers that wrap (the firing hand's first is the trigger's: it lies along the gun, closed only to touch).
    const wraps = FINGERS.names.filter((name) => name !== "Thumb" && !(side === "R" && name === "Index"));
    const wrapping = new RegExp(`^(${wraps.join("|")})\\d_${side}$`);
    const palmIn = () => { pose(); return measure.insideOf((bone) => bone === `Hand_${side}`); };
    const place = (off, back, down) => { fit.palm = base.map((v, i) => round(v - out[i] / length * off - along[i] / reach * back + across[i] / wide * down)); };
    const bent = (angle) => { for (const name of wraps) fit.curl[name][0] = angle; };
    for (const name of FINGERS.names) fit.curl[name] = [0, 0, 0];
    // The palm off the gun at each place back along and across the hand; the place where the bent fingers
    // are least in it (none: they pass in front of what the palm lies on), the nearest such.
    let found = null;
    for (let down = 0; down <= ACROSS_MOST; down += ACROSS_STEP) for (let back = 0; back <= SLIDE_MOST; back += SLIDE_STEP) {
      let off = 0;
      bent(0); place(off, back, down);
      while (off < PALM_MOST && palmIn() > 0) { off += PALM_STEP; place(off, back, down); }
      bent(KNUCKLE); pose();
      const hit = measure.insideOf((bone) => wrapping.test(bone)), far = back + down;
      if (!found || hit < found[3] || (hit === found[3] && far < found[1] + found[2] - 1e-6)) found = [round(off), round(back), round(down), hit];
    }
    bent(0);
    place(found[0], found[1], found[2]);
    slid[side] = found;
    // The fingers round it.
    for (const name of FINGERS.names) {
      const most = MOST[name] ?? MOST_FINGER, mine = new RegExp(`^${name}\\d_${side}$`);
      const inside = () => { pose(); return measure.insideOf((bone) => mine.test(bone)); };
      const start = inside();
      // A wrapping finger goes round the front by its knuckle where it is clear there (it came from behind,
      // not swept in from the side); the joints after it close to touch.
      let first = 0;
      if (wraps.includes(name)) { fit.curl[name][0] = KNUCKLE; if (inside() <= start) first = 1; else fit.curl[name][0] = 0; }
      for (let k = first; k < 3; k++) {
        let angle = fit.curl[name][k];
        while (round(angle + CURL_STEP) <= most[k]) {
          fit.curl[name][k] = round(angle + CURL_STEP);
          if (inside() > start) { fit.curl[name][k] = round(angle); break; }
          angle = fit.curl[name][k];
        }
      }
    }
    // The search closed the finger against the trigger. Back off to the
    // saved resting position so the next shot only travels that far.
    if (trigger) for (let k = 0; k < 3; k++) {
      trigger[k] = Math.min(trigger[k], fit.curl.Index[k]);
      fit.curl.Index[k] = round(fit.curl.Index[k] - trigger[k]);
    }
    // The search samples many curls on this one mutable object. Apply
    // the authored pad target only after the shape is final.
    if (triggerRest) fit.triggerRest = triggerRest;
    pose();
    left[side] = measure.insideOf((bone) => new RegExp(`^(Hand|Thumb\\d|Index\\d|Middle\\d|Ring\\d|Third\\d)_${side}$`).test(bone));
  }
  return { hands, left, slid };
}
