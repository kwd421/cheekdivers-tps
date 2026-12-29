import { Color, Vector3 } from "three";
import { nearSize } from "../../engine/near-view.js";

const WHITE = new Color("#fffef7"), ORANGE = new Color("#fb8d05"), STEEL = new Color("#49585a");
const SPIN = new Vector3(.73, .31, -.58).normalize();
const UP = new Vector3(0, 1, 0);

// One grenade's twelve slots: three pressure lobes, six rolling folds,
// two tongues and one low vent. The turret borrows a fold before it vents.
// A flier has only its seven burst lobes.
// Soot uses the same translucent, sky-lit material as a heavy blast.
function billow(fx, camera, age, seed, heat, width, height, turn, jet = false, deck) {
  const at = fx.position;
  const near = camera ? nearSize(camera.distanceTo(at), Math.max(width * 2, height)) : 1;
  if (near * width < .005) return;
  if (deck !== undefined && near < 1) at.y = deck + (at.y - deck) * near;
  const batch = jet ? fx.cloud : fx.plume;
  batch.add(at, fx.rotation.setFromAxisAngle(UP, turn),
    fx.scale.set(width, height, width * (jet ? .76 : .89)).multiplyScalar(near),
    WHITE, 1, age, seed, heat, jet ? 3 : 2);
}

// The tank's last pocket starts at cook-off, under the separating turret.
// Spend the heat before the smoke loses density. No solid shell at the rim.
function burst(fx, b, camera, air, lift) {
  const overlap = air && b.shared;
  const size = b.size * (overlap ? .76 : 1);
  for (let i = 0; i < (air && !overlap ? 7 : 3); i++) {
    const cook = !air && i === 2 && b.cookoff > 0;
    const seconds = b.age - (cook ? b.cookoff : i * .026);
    const life = overlap ? .58 : air ? 1.35 + .082 * i : 1.32 + .13 * i;
    const u = seconds / life;
    if (u < 0 || u >= 1) continue;
    const a = b.hotTurn + i * 2.4;
    const front = 1 - (1 - Math.min(1, seconds * 5)) ** 3;
    const spread = i && !cook ? (.25 + .07 * (i % 3)) * front + .29 * u : .07 * u;
    const rise = u * (1.36 + .21 * (i % 3) - .25 * u);
    const y = lift + (cook ? .24 : .08) + (i ? .11 : .2) * front + rise + (air ? front * u * 1.72 : 0);
    fx.position.set(Math.cos(a) * spread + .69 * u * u, y, Math.sin(a) * spread - .14 * u * u)
      .multiplyScalar(size).add(b.at);
    const r = size * (.1 + .49 * front + .22 * u) * (i && !cook ? .84 : 1);
    const heat = (cook ? .85 : 1.02) - seconds * (air ? 1.97 : 1.59);
    if (!cook) {
      billow(fx, camera, u, a, heat, r, r * (i ? .91 : 1.12), a + .93 * u);
      continue;
    }
    // A narrow jet drives the turret up. Its leading edge rolls off in
    // the wind before the jet widens into soot. Split the original area.
    const roll = Math.min(1, seconds / .62);
    const edge = Math.min(1, Math.max(0, (seconds - .028) * 11));
    if (edge > 0 && roll < 1) {
      const lip = r * edge * (1 - roll * roll);
      const { x, y, z } = fx.position;
      fx.position.set(x + r * (.29 * edge + .75 * roll), y + r * (.34 * front + .93 * roll), z - r * .16 * edge);
      billow(fx, camera, roll, a + 1.73, heat - .09, lip * .56, lip * .87, a - 1.4 * roll);
      fx.position.set(x, y, z);
    }
    const open = roll * roll;
    fx.position.y -= r * .14 * front * (1 - open);
    billow(fx, camera, u, a, heat, r * (.63 + .37 * open), r * (1.22 + .16 * open), a + .93 * u);
  }
}

function ventSmoke(fx, b, camera, left, deck) {
  const size = b.size, life = Math.min(1.84, 1.08 + .4 * size);
  // The burst already cools into smoke. Give the last pressure wave time
  // to rise before the slower stream can cross its incandescent front.
  const opening = b.cookoff > 0 ? b.cookoff + .24 : .38;
  const step = life / 6, last = Math.floor((b.age - opening) / step);
  // Keep the birth order even as the oldest fold clears. Cooling gas
  // first lifts clear of the hull, then drifts with the +X blast wind.
  for (let i = Math.max(0, last - 5); i <= last; i++) {
    const start = opening + i * step;
    if (start > b.clearAt - .88) break;
    const u = (b.age - start) / life, age = Math.max(u, 1 - left / .86);
    const seed = b.hotTurn + i * 2.4;
    const curl = seed + 3.1 * u;
    const spread = .105 + .25 * u;
    const drift = u * (.12 + 1.04 * u);
    const rise = u * (.78 + u * (.92 - .7 * u));
    const y = .54 + rise * (2.48 + .22 * Math.sin(seed));
    fx.position.set(drift + spread * Math.cos(curl), y, -.27 * drift + spread * Math.sin(curl))
      .multiplyScalar(size).add(b.at);
    fx.position.y -= (b.at.y + .31 * size - deck) * Math.max(0, 1 - 3 * u);
    // Once the shader starts dissolving a fold, keep its width instead
    // of growing a nearly transparent mesh across ever more pixels.
    const throat = Math.max(0, 1 - 3.5 * u);
    const r = size * (.28 + .57 * Math.min(u, .59)) * (1 - throat * throat);
    const heat = .17 + .53 * throat - 1.32 * age - .27 * Math.max(0, 1 - left);
    billow(fx, camera, age, seed, heat, r * (1 + .29 * u - .32 * throat),
      r * (1.47 - .41 * u), .34 + .51 * Math.sin(curl));
  }
}

function flames(fx, b, camera, left, pulse, deck) {
  const t = b.age, size = b.size;
  const fuel = Math.min(1, (t - .13) * 5, (left - .64) * 1.27) * Math.min(1, 1.31 - t * .13);
  if (fuel <= 0) return;
  for (let i = 0; i < 3; i++) {
    const a = b.scorchTurn + i * 2.4;
    const cycle = t * (1.38 + i * .17) + i / 3;
    const u = cycle % 1, seed = a + Math.floor(cycle) * 1.7;
    const s = size * fuel * Math.min(1, u * 7, (1 - u) * 5);
    if (i === 2) {
      // A low translucent edge of hot gas spills sideways over the deck.
      const drift = size * (.09 + .21 * u);
      fx.position.set(b.at.x + drift, deck + .085 * s, b.at.z + .19 * size * Math.sin(a));
      billow(fx, camera, .11 + .71 * u, seed, .46 - .39 * u + .09 * pulse,
        s * (.28 + .12 * u), s * (.16 + .05 * pulse), .26, false, deck);
      continue;
    }
    const spread = i ? .22 + .047 * Math.cos(a) : 0;
    const h = s * ((i ? .41 : .57) + .113 * Math.sin(seed + u * 4.8) + .41 * pulse);
    // Root stays inside the seam even when the tongue is almost spent.
    fx.position.set(b.at.x + size * (Math.cos(a) * spread + .061 * u), deck + h * .58,
      b.at.z + size * Math.sin(a) * spread);
    const heat = .525 - .123 * u + .09 * pulse;
    billow(fx, camera, .79 * u, seed, heat, s * (i ? .142 : .195), h, .25 + .59 * Math.sin(a), true, deck);
  }
}

export function drawWreck(fx, b, camera) {
  const air = b.only === "air", t = b.age, size = b.size;
  const at = fx.position, q = fx.rotation.identity(), scale = fx.scale;
  const lift = air ? 0 : .46, left = b.clearAt - t;
  const second = b.cookoff > 0 && t >= b.cookoff, flash = second ? t - b.cookoff : t;
  const duration = second ? .12 : .18;
  if (flash < duration) {
    const fade = 1 - flash / duration;
    const s = size * fade * (camera ? nearSize(camera.distanceTo(b.at), size) : 1);
    if (second) {
      // A narrow flash moves up through the open ring with the turret.
      at.copy(b.at).y += size * (.43 + .4 * (1 - fade));
      fx.sparkles.flash.add(at, q, scale.set(s * 1.62, s * 2.17, 1), ORANGE, .76 * fade);
    } else {
      at.copy(b.at).y += size * lift;
      fx.sparkles.flash.add(at, q, scale.set(s * 3.8, s * 2.9, 1), ORANGE);
      fx.sparkles.flare.add(at, q, scale.set(s * 4.8, s * 2.9, 1), WHITE, .81);
    }
  }
  burst(fx, b, camera, air, lift);
  if (air) return;
  // The pressure wave can start at chest height. Limit the vent to the
  // settled armour (about .95 m over the ground for a 1.89 m blast).
  const deck = Math.min(b.at.y + .31 * size, b.groundY + .5 * size);
  ventSmoke(fx, b, camera, left, deck);
  const pulse = second ? Math.max(0, Math.min(1, flash * 12, (.57 - flash) * 2.5)) : 0;
  flames(fx, b, camera, left, pulse, deck);
  if (size < 1.5 || t >= 1.73) return;
  // Three larger torn panels in addition to the small bouncing fragments.
  for (let i = 0; i < 3; i++) {
    const angle = b.hotTurn + 2.17 * i;
    const d = (size * .21 + t * (5 + i)) * (1 - .19 * t);
    const h = size * .4 + t * (7 + i * 1.7 - 7 * t);
    if (h < 0) continue;
    at.set(d * Math.cos(angle), h, d * Math.sin(angle)).add(b.at);
    const w = size * (.091 + i * .014) * Math.min(1, h * 3, (1.73 - t) * 8);
    fx.chips.add(at, q.setFromAxisAngle(SPIN, t * (14 + i) + angle), scale.set(w, w * .14, w * .56), STEEL);
    if (t < .57) fx.sparkles.spark.add(at, q, scale.setScalar(w * 2.6), ORANGE, 1 - t / .57);
  }
}
