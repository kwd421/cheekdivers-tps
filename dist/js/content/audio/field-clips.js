import { random, smooth } from "../../engine/lib/math/scalar.js";

// Original mono spot effects. Bake once with the sample bank. A pass and
// the whole burst each cost one voice, even if the simulation catches up
// several rounds at once. All times are seconds, frequencies in Hz.
const TAU = Math.PI * 2;
const { exp, sin } = Math;

function clip(length, seed, write) {
  return rate => {
    const pcm = new Float32Array(Math.ceil(rate * length)), rng = random(seed);
    write(pcm, rate, rng);
    // DC blocker, gentle saturation on the initial crack, no loops or seams.
    const bleed = 1 - exp(-TAU * 32 / rate);
    let dc = 0;
    for (let i = 0; i < pcm.length; i++) {
      dc += (pcm[i] - dc) * bleed;
      pcm[i] = Math.tanh(pcm[i] - dc) * Math.min(1, i / (rate * .0004), (pcm.length - 1 - i) / (rate * .025));
    }
    return pcm;
  };
}

// Two poles of filtered air. The gain keeps the noise floor close at
// different device rates. Each layer has its own state and onset.
function air(rate, rng, hz) {
  const a = 1 - exp(-TAU * hz / rate), level = 1 / Math.sqrt(a);
  let low = 0, body = 0;
  return () => {
    low += (rng() * 2 - 1 - low) * a;
    body += (low - body) * a;
    return body * level;
  };
}

// A short pitched shell, a longer roar, grit pattering back down.
function burst(pcm, rate, rng, start, weight, speed) {
  const low = air(rate, rng, 170 * speed), mid = air(rate, rng, 1100 * speed);
  const edge = air(rate, rng, 5400), pitch = 47 + rng() * 12;
  const at = Math.round(rate * start), end = Math.min(pcm.length, at + Math.ceil(rate * 1.45 / speed));
  for (let i = at; i < end; i++) {
    const t = (i - at) * speed / rate;
    const wave = sin(TAU * (pitch * t + 3.6 * (1 - exp(-t * 52))));
    const core = .85 * wave * exp(-t * 16) + 1.82 * low() * exp(-t * 4.8);
    const grit = mid() * (1.3 * exp(-t * 8) + .32 * exp(-t * 3.5));
    pcm[i] += weight * (core + grit + 1.4 * edge() * exp(-t * 40));
  }
}

// Aircraft crosses the beacon .6 s into the cue. The turbine drops
// through the wash, with a delayed, broader wake behind it.
function flyby(pcm, rate, rng) {
  const rush = air(rate, rng, 1500), rumble = air(rate, rng, 185), wind = air(rate, rng, 5800);
  let phase = 0;
  for (let i = 0; i < pcm.length; i++) {
    const t = i / rate, offset = t - .6, crossing = smooth(.32, .96, t);
    const pass = smooth(0, .34, t) / (1 + 10 * offset * offset);
    const wake = smooth(.33, .75, t) * (1 - smooth(.78, 2.08, t));
    phase += TAU / rate * (350 - 142 * crossing + 14 * sin(6 * t));
    const turbine = .07 * sin(phase) + .034 * sin(phase * 3.005) + .028 * sin(phase * 5.06);
    pcm[i] = pass * (turbine + .41 * rush() + .18 * wind()) + (.75 * wake + .36 * pass) * rumble();
  }
}

// The pass starts .6 s before crossing. The first of six bombs lands
// 15 m before the crossing at 45 m/s. Two overlapping descents end at
// the first two landing spots, leaving the bottom end to the blasts.
function dive(pcm, rate, rng) {
  flyby(pcm, rate, rng);
  const hiss = air(rate, rng, 2950), wind = air(rate, rng, 940);
  for (let j = 0; j < 2; j++) {
    const span = .6 - (15 - j * 6) / 45, end = Math.floor(rate * span);
    let phase = 0;
    for (let i = 0; i < end; i++) {
      const u = i / end, close = smooth(.04, 1, u);
      const envelope = smooth(0, .59, u) * (1 - smooth(.8, 1, u));
      phase += TAU * (1130 + j * 294 - 680 * close + 14 * sin(28 * u)) / rate;
      const gust = wind(), whistle = (.119 + .06 * gust) * sin(phase) + .039 * sin(phase * 1.99);
      pcm[i] += (.98 - j * .43) * envelope * (whistle + .147 * hiss() + .25 * gust);
    }
  }
}

// Three pairs, a quarter second apart. Bake the short crossing sounds
// into the existing aircraft voice. Actual hits still follow their target.
function jets(pcm, rate, rng) {
  flyby(pcm, rate, rng);
  const jet = air(rate, rng, 4800), wake = air(rate, rng, 930), body = air(rate, rng, 370);
  for (let j = 0; j < 3; j++) {
    const start = Math.round(rate * j * .25);
    let phase = 0;
    for (let i = 0; i < rate * .306; i++) {
      const t = i / rate;
      const attack = smooth(0, .096, t) * (1 - smooth(.108, .221, t));
      const tail = smooth(.091, .147, t) * (1 - smooth(.152, .306, t));
      phase += TAU / rate * (772 - 54 * j - 485 * smooth(.025, .172, t) + 13 * sin(t * 105));
      const whistle = sin(phase) + .37 * sin(phase * 2.012);
      pcm[start + i] += attack * (.35 * jet() + .57 * wake() + .19 * whistle) + tail * .56 * body();
    }
  }
}

// The 25 muzzle reports follow the .91 s sweep. Each has a short pair
// of mechanical clicks and a chest note. One receding echo ends the run.
function cannon(pcm, rate, rng) {
  const thud = air(rate, rng, 370), crack = air(rate, rng, 4500);
  for (let shot = 0; shot < 25; shot++) {
    const start = Math.round(rate * (shot / 26.4 + rng() * .002));
    const heft = (shot % 4 ? .88 : 1.12) * (1.15 - shot * .014);
    const hz = 77 + rng() * 10 - .65 * shot;
    for (let i = 0; i < rate * .16; i++) {
      const t = i / rate;
      const clack = exp(-t * 310) + .48 * exp(-Math.abs(t - .014) * 440);
      const note = sin(TAU * (hz * t + .8 * (1 - exp(-t * 160))));
      pcm[start + i] += heft * ((1.45 * thud() + .6 * note) * exp(-t * 46) + 1.2 * crack() * clack);
    }
  }
  const delay = Math.round(.18 * rate), tail = air(rate, rng, 280);
  for (let i = delay; i < pcm.length; i++) {
    const t = i / rate;
    pcm[i] += pcm[i - delay] * .21 + tail() * .32 * exp(-Math.max(0, t - .94) * 9);
  }
}

function impact(speed, weight, seed) {
  return clip(1.56 / speed, seed, (pcm, rate, rng) => {
    burst(pcm, rate, rng, 0, weight, speed);
    burst(pcm, rate, rng, (.045 + rng() * .03) / speed, weight * .25, speed * 1.37);
    if (speed <= 1) {
      // A deep, slow pressure wave and two softer returns off the hills.
      // Neighbouring impacts overlap and roll together. Short ground hits
      // end at the debris instead, leaving the rhythm to the gun.
      const rush = air(rate, rng, 320), roar = air(rate, rng, 97), dust = air(rate, rng, 1700);
      const pitch = 42 + rng() * 12, time = .22 + rng() * .15;
      for (let i = 0; i < pcm.length; i++) {
        const t = i * speed / rate;
        const echo = Math.max(0, t - time), back = Math.max(0, t - .59 - time * .4);
        const tail = smooth(.024, .105, t) * exp(-t * 2.7) + .28 * smooth(0, .05, echo) * exp(-echo * 4)
          + .15 * smooth(0, .078, back) * exp(-back * 5);
        const pressure = smooth(.015, .062, t) * exp(-t * 5.2);
        pcm[i] += weight * (tail * (1.29 * roar() + .72 * rush()) +
          pressure * (.29 * dust() + .49 * sin(TAU * (83 * t + 2.7 * (1 - exp(-22 * t))))) +
          .66 * sin(TAU * (pitch * t + 2.2 * (1 - exp(-15 * t)))) * exp(-t * 13));
      }
    }
    for (let i = 0; i < 7; i++) {
      const at = Math.round((.09 + rng() * .43) * rate / speed), hz = 740 + rng() * 1200;
      for (let j = 0; j < rate * .046; j++) {
        const t = j / rate;
        pcm[at + j] += weight * .1 * sin(TAU * t * hz) * exp(-t * 115);
      }
    }
  });
}

// A compact descending arc, with an electrical edge and a pressure tail.
// Render the whole impact on one voice, sharing the salvo's voice limit.
function arc(seed, pitch) {
  return clip(.59, seed, (pcm, rate, rng) => {
    const snap = air(rate, rng, 3940), glow = air(rate, rng, 680);
    burst(pcm, rate, rng, .012, .274, 1.71);
    for (let i = 0; i < pcm.length; i++) {
      const t = i / rate, tail = exp(-t * 9.5);
      const p = TAU * pitch * (120 * t + 21.2 * (1 - exp(-t * 42)));
      const beam = sin(p + 1.27 * sin(p * .51) * tail) + .34 * sin(2.03 * p);
      const spark = snap() * (exp(-t * 65) + .23 * exp(-Math.abs(t - .068) * 85));
      pcm[i] += .37 * beam * exp(-t * 18) + .48 * spark + .29 * glow() * tail;
    }
  });
}

// Keep the tank's low exhaust pulse smooth across cylinder changes.
// The tracks supply the mechanical rattle only while moving.
// The extra .12 s on both loops is the bank's overlap at the splice.
function motor(pcm, rate, rng) {
  const cab = air(rate, rng, 165), response = 1 - exp(-TAU * 265 / rate);
  const strength = [1.13, .83, .97, .89, 1.08, .83];
  let phase = 0, knock = 0, intensity = 1, body = 0;
  for (let i = 0; i < pcm.length; i++) {
    const t = i / rate;
    phase += (45 + .72 * sin(TAU * .625 * t) + .39 * sin(TAU * 3.125 * t)) / rate;
    const cycle = Math.floor(phase), angle = TAU * phase;
    if (knock !== cycle) {
      knock = cycle;
      intensity = strength[cycle % 6] * (.81 + .38 * rng());
    }
    const rumble = .32 * sin(angle + .39 * sin(angle / 3)) + .2 * sin(2 * angle + .14) + .087 * sin(4 * angle);
    body += (intensity * rumble + cab() - body) * response;
    pcm[i] = .8 * body;
  }
}

// The two treads don't strike their sprockets in unison. Individual
// links rattle twice, a hard pin and a duller pad dropping under the hull.
function treads(pcm, rate, rng) {
  const grind = air(rate, rng, 470);
  for (let i = 0; i < pcm.length; i++) pcm[i] = .42 * grind();
  for (let side = 0; side < 2; side++) for (let k = 0; k < 15; k++) {
    const t = k * .112 + side * (.018 + .012 * sin(k * .63)) + .009 * rng();
    const start = Math.round(rate * t), force = (k % 3 ? .67 : 1.11) * (.71 + .45 * rng());
    const pin = air(rate, rng, 3350), pad = air(rate, rng, 505), ring = 592 + rng() * 136;
    const tail = exp(-46 / rate), tap = exp(-182 / rate), fall = exp(-112 / rate);
    let clang = 1, crack = 1, thud = 1;
    for (let i = 0; i < Math.min(rate * .109, pcm.length - start); i++) {
      const u = i / rate, v = Math.max(0, u - .023);
      const metal = .98 * pin() * crack + (.27 * sin(TAU * ring * u) + .16 * sin(TAU * 2.31 * ring * u)) * clang;
      const low = (pad() + .39 * sin(TAU * 157 * v)) * v * 236 * thud;
      pcm[start + i] += force * (metal + low);
      clang *= tail; crack *= tap;
      if (v > 0) thud *= fall;
    }
  }
}

// An initial tug, a scrape as the pin travels, then the split ring
// kicks against the lever. Two inharmonic partials, damped quickly.
function pullPin(seed) {
  return clip(.24, seed, (pcm, rate, rng) => {
    const metal = air(rate, rng, 8100), spring = air(rate, rng, 1830);
    const release = .075 + rng() * .019, ring = 2060 + 290 * rng();
    for (let i = 0; i < pcm.length; i++) {
      const t = i / rate, u = Math.max(0, t - release), v = Math.max(0, u - .044);
      const bite = smooth(0, .0006, u), tap = smooth(0, .0006, v) * exp(-219 * v);
      const pull = smooth(0, .016, t) * (1 - smooth(.029, release, t));
      pcm[i] = spring() * (1.54 * exp(-175 * t) + .36 * pull + 1.26 * bite * exp(-153 * u))
        + metal() * (.16 * pull + .96 * bite * exp(-248 * u) + .49 * tap)
        + .27 * (sin(TAU * ring * u) + .43 * sin(TAU * 1.538 * ring * u)) * bite * exp(-68 * u)
        + .21 * sin(TAU * ring * .73 * v) * tap;
    }
  });
}

// The sight sweeps for one second. Two winding pitches meet as it
// settles, hold a short electric trill, then cut just before the shot.
function focus(pcm, rate, rng) {
  const hiss = air(rate, rng, 2750), motor = air(rate, rng, 425);
  let spin = 0, ring = 0, detuned = 0;
  for (let i = 0; i < pcm.length; i++) {
    const t = i / rate, turn = smooth(0, 1, t), catchAt = Math.max(0, t - 1);
    const wind = smooth(0, .29, t) * (1 - smooth(1.55, 1.635, t));
    const whine = 991 + turn * 103 + 1.8 * sin(51 * t) + 27 * smooth(1.28, 1.61, t);
    spin += TAU * (136 + 127 * turn) / rate;
    ring += TAU * whine / rate;
    detuned += TAU * (whine + 68 * (1 - turn) + 3.5) / rate;
    const flutter = .76 + .24 * sin(TAU * (8.4 * t + t * t * 3));
    pcm[i] = wind * ((.073 * sin(spin + .55 * sin(2 * spin)) + .14 * motor()) * (1 - .36 * turn)
      + (.08 * sin(ring) + .054 * sin(detuned) + .092 * hiss()) * flutter * (.35 + turn))
      + .147 * (sin(TAU * 1398 * catchAt) + .49 * sin(TAU * 2097 * catchAt)) * exp(-32 * catchAt);
  }
}

// A soft low knock below the recorded contact, leaking into the few
// milliseconds before its crack. The first 21 ms of that take are quiet.
export const contactLow = clip(.08, 911, (pcm, rate, rng) => {
  const thud = air(rate, rng, 410);
  for (let i = 0; i < pcm.length; i++) {
    const t = i / rate;
    pcm[i] = (.48 * sin(TAU * (86 * t + 2.2 * (1 - exp(-54 * t)))) + .45 * thud())
      * (1 - exp(-400 * t)) * exp(-38 * t);
  }
});

// Casing breaks, followed by two little hard pieces bouncing apart.
// Keep the glass partials clear of the bell on a weak-point hit.
export const candyBreak = clip(.235, 615, (pcm, rate, rng) => {
  const crack = air(rate, rng, 4700), shell = air(rate, rng, 1350);
  for (let i = 0; i < pcm.length; i++) {
    const t = i / rate;
    const snap = 1.42 * crack() * exp(-125 * t) + 1.07 * shell() * exp(-40 * t);
    pcm[i] = snap + .49 * sin(TAU * (131 * t + 2.83 * (1 - exp(-103 * t)))) * exp(-38 * t);
  }
  for (const [at, pitch, level] of [[.022, 987, .29], [.068, 1480, .235]]) {
    for (let i = Math.ceil(rate * at); i < pcm.length; i++) {
      const t = i / rate - at, phi = TAU * pitch * t;
      const glass = sin(phi) + .35 * sin(2.33 * phi) + .2 * sin(3.89 * phi);
      pcm[i] += level * (glass + .6 * crack() * exp(-154 * t)) * (1 - exp(-860 * t)) * exp(-32 * t);
    }
  }
});

// The player was struck. Cloth catches the blow, a low chest resonance
// follows, then a short shuffle as it settles. Leave the upper register
// to the voice and the bright, short confirmation of an outgoing hit.
function stagger(seed) {
  return clip(.29, seed, (pcm, rate, rng) => {
    const fold = air(rate, rng, 880), thump = air(rate, rng, 144), snap = air(rate, rng, 4750);
    const pitch = 57 + rng() * 13, rustle = .026 + .014 * rng();
    for (let i = 0; i < pcm.length; i++) {
      const t = i / rate, v = Math.max(0, t - rustle), u = Math.max(0, t - .006);
      const skin = smooth(0, .003, u) * exp(-23 * u);
      const cloth = smooth(0, .012, v) * exp(-21 * v);
      const pulse = sin(TAU * (pitch * u + 2.6 * (1 - exp(-57 * u))));
      pcm[i] = (.77 * pulse + .92 * thump()) * skin + .85 * fold() * (exp(-85 * t) + .39 * cloth)
        + .48 * snap() * (exp(-240 * t) + .2 * cloth);
    }
  });
}
export const incomingHit = [stagger(107), stagger(629), stagger(214)];

// A pass beside the listener, already at its closest point. The leading
// crack is short. Most of the motion comes from a descending band of air.
function whizz(seed) {
  return clip(.174, seed, (pcm, rate, rng) => {
    const edge = air(rate, rng, 6800);
    const pitch = 860 + rng() * 450, slide = 59 + rng() * 48;
    let prev = 0, slow = 0, mid = 0;
    for (let i = 0; i < pcm.length; i++) {
      const t = i / rate, sweep = exp(-29 * t);
      const hz = pitch + slide * 29 * sweep, phase = TAU * (pitch * t + slide * (1 - sweep));
      const w = 2 * sin(Math.PI * Math.min(.24, hz / rate)), x = edge();
      // Band-pass on the same noise, leaving the low thump to a hit.
      slow += w * mid;
      mid += w * (x - slow - .57 * mid);
      const zip = smooth(0, .005, t) * exp(-24 * t);
      pcm[i] = (x - prev) * 1.04 * exp(-135 * t) + (.86 * mid + .064 * sin(phase)) * zip;
      prev = x;
    }
  });
}

// The shell strikes the ground before its loose ring catches up to it.
function bounce(seed) {
  return clip(.183, seed, (pcm, rate, rng) => {
    const knock = air(rate, rng, 540), skin = air(rate, rng, 4730);
    const ring = 1230 + rng() * 390, lag = .018 + .01 * rng();
    for (let i = 0; i < pcm.length; i++) {
      const t = i / rate, u = Math.max(0, t - lag), p = TAU * ring * u;
      const tap = smooth(0, .0006, u) * exp(-146 * u);
      pcm[i] = (1.8 * knock() + .34 * sin(t * TAU * ring / 5)) * exp(-82 * t)
        + skin() * (1.22 * exp(-350 * t) + .71 * tap)
        + .41 * (sin(p) + .52 * sin(2.32 * p)) * exp(-48 * u) * smooth(0, .001, u);
    }
  });
}

export const FIELD_CLIPS = {
  whiz: [whizz(310), whizz(877), whizz(66)],
  clink: [bounce(133), bounce(102), bounce(842)],
  focus: [clip(1.64, 982, focus)],
  skyHit: [impact(1.46, .53, 311), impact(1.41, .52, 97), impact(1.55, .55, 486)],
  pin: [pullPin(97), pullPin(173), pullPin(284)],
  // The dish reports movement every .21 s. Overlap the tapered ends
  // so holding a direction sounds like a single gearbox under load.
  dishServo: [clip(.319, 397, (pcm, rate, rng) => {
    const gear = air(rate, rng, 1360), bearing = air(rate, rng, 430);
    let rotor = 0;
    for (let i = 0; i < pcm.length; i++) {
      const t = i / rate, rise = smooth(0, .063, t), fall = smooth(.224, .319, t);
      rotor += TAU * (145 + 35 * rise - 23 * fall + 2 * sin(192 * t)) / rate;
      const teeth = 4 * rotor + .54 * sin(rotor / 3);
      pcm[i] = Math.sqrt(rise * (1 - fall)) * (.078 * sin(rotor) + .055 * sin(teeth)
        + .019 * sin(teeth * 2) + .18 * bearing() + .082 * gear() * (1 + .25 * sin(rotor)));
    }
  })],
  motor: [clip(1.72, 653, motor)],
  treads: [clip(1.8, 373, treads)],
  flyby: [clip(2.1, 193, flyby)],
  bombPass: [clip(2.1, 272, dive)],
  rocketPass: [clip(2.1, 539, jets)],
  cannonRun: [clip(1.38, 897, cannon)],
  laser: [arc(237, .82), arc(157, 1.26), arc(555, 1)],
};
