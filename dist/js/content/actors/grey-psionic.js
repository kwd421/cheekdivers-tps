// Temporary grey stand-ins for the psionic faction: plain primitives only, grey
// tones only. Not a copy of any source design. Family: round bodies with rings
// and orbs, three-legged walkers, robed cones. Units differ by silhouette and
// size. Format and units: content/actors/grey-models.js. Models face +z and
// stand on y = 0.
const HALF_PI = Math.PI / 2;
const BOB = .05;
const part = (shape, size, at, color, rot) => ({ shape, size, at, color, ...(rot && { rot }) });

// Cone legs splayed from a hub: apex up, so each leg is turned apex-down and
// tilted outward (Euler order YXZ: tilt first, then yaw around the hub).
function legs(count, hubRadius, hubY, length, radius, color) {
  const tilt = .5;
  return Array.from({ length: count }, (_, i) => {
    const a = i * Math.PI * 2 / count, sin = Math.sin(a), cos = Math.cos(a);
    const dx = sin * Math.sin(tilt), dy = -Math.cos(tilt), dz = cos * Math.sin(tilt);
    const leg = part("cone", [radius, length],
      [hubRadius * sin + dx * length / 2, hubY + dy * length / 2, hubRadius * cos + dz * length / 2],
      color, [Math.PI - tilt, a, 0, "YXZ"]);
    if (!i) leg.strike = [0, hubY, hubRadius, -.78, 0, 0];
    return leg;
  });
}

const scout = { height: 1.5, radius: .3, eye: 1.1, bob: BOB, parts: [
  part("sphere", [.22, .22, .22], [0, 1.1, 0], "#b8b8b8"),
  part("torus", [.34, .045], [0, 1.1, 0], "#8c8c8c", [HALF_PI, 0, 0]),
  part("cone", [.09, .5], [0, .62, 0], "#707070", [Math.PI, 0, 0]),
] };

const hunter = { height: 2.2, radius: .45, eye: 1.7, bob: BOB,
  fixedWeapons: [{ muzzle: [0, 1.55, .95], breech: [0, 1.55, .2] }], parts: [
    part("cone", [.34, .3], [0, .15, 0], "#6e6e6e"),
    part("cylinder", [.16, .22, 1.3], [0, .85, 0], "#9a9a9a"),
    part("sphere", [.28, .22, .3], [0, 1.7, 0], "#b4b4b4"),
    part("box", [.1, .1, .9], [0, 1.55, .5], "#6a6a6a"),
    part("box", [.5, .05, .3], [.3, .5, 0], "#7c7c7c", [0, 0, .5]),
    part("box", [.5, .05, .3], [-.3, .5, 0], "#7c7c7c", [0, 0, -.5]),
  ] };

const walker = (scale, tone) => ({ height: 1.5 * scale, radius: .7 * scale, eye: 1.2 * scale, bob: BOB, parts: [
  part("sphere", [.38 * scale, .3 * scale, .38 * scale], [0, 1.15 * scale, 0], tone),
  part("sphere", [.12 * scale, .12 * scale, .12 * scale], [0, 1.15 * scale, .34 * scale], "#d0d0d0"),
  part("cone", [.2 * scale, .35 * scale], [0, 1.5 * scale, 0], "#7a7a7a"),
  ...legs(3, .3 * scale, 1.1 * scale, 1.1 * scale, .09 * scale, "#6a6a6a"),
] });

export const PSIONIC_GREY = {
  psionicObserver: scout,
  psionicWatcher: { height: 1.6, radius: .34, eye: 1.15, bob: BOB, parts: [
    part("sphere", [.26, .26, .26], [0, 1.15, 0], "#b0b0b0"),
    part("torus", [.4, .05], [0, 1.15, 0], "#8c8c8c", [HALF_PI, 0, 0]),
    part("torus", [.4, .05], [0, 1.15, 0], "#8c8c8c", [HALF_PI / 2, 0, 0]),
    part("cone", [.11, .55], [0, .66, 0], "#686868", [Math.PI, 0, 0]),
  ] },
  psionicObsidianObserver: { height: 1.7, radius: .38, eye: 1.2, bob: BOB, parts: [
    part("octahedron", [.32], [0, 1.2, 0], "#5c5c5c"),
    part("torus", [.44, .05], [0, 1.2, 0], "#484848", [HALF_PI, 0, 0]),
    part("octahedron", [.1], [.46, 1.2, 0], "#484848"),
    part("octahedron", [.1], [-.46, 1.2, 0], "#484848"),
    part("cone", [.12, .6], [0, .7, 0], "#3e3e3e", [Math.PI, 0, 0]),
  ] },
  psionicHunter: hunter,
  psionicHunterShielded: { ...hunter, parts: [...hunter.parts,
    part("torus", [.7, .03], [0, 1.1, 0], "#c8c8c8", [HALF_PI, 0, 0])] },
  psionicTripod: walker(1, "#aaaaaa"),
  psionicStrider: walker(1.6, "#909090"),
  psionicApprentice: { height: 1.6, radius: .45, eye: 1.3, bob: BOB, parts: [
    part("cone", [.42, 1.1], [0, .55, 0], "#9c9c9c"),
    part("sphere", [.2, .2, .2], [0, 1.3, 0], "#c0c0c0"),
    part("cone", [.18, .3], [0, 1.55, 0], "#7c7c7c"),
    ...[-1, 1].map(side => ({ ...part("box", [.08, .5, .08], [side * .35, .85, .1], "#8a8a8a", [0, 0, -side * .4]),
      strike: [side * .43, 1.08, .1, -1.75, 0, side * .32] })),
  ] },
  psionicOutcast: { height: 1.4, radius: .45, eye: 1.1, bob: BOB, parts: [
    part("cone", [.3, 1], [0, .6, .05], "#707070", [.35, 0, 0]),
    part("sphere", [.16, .16, .16], [0, 1.2, .25], "#9a9a9a"),
    ...[-1, 1].map(side => ({ ...part("box", [.04, .04, .9], [side * .3, .8, .5], "#cfcfcf"),
      strike: [side * .3, .8, .05, -.43, -side * .35, 0] })),
  ] },
  psionicObelisk: { height: 3.2, radius: .7, eye: 2.4, bob: BOB, parts: [
    part("box", [1.1, .25, .65], [0, .12, 0], "#666666"),
    part("box", [.9, 2.4, .45], [0, 1.45, 0], "#8a8a8a"),
    part("cone", [.5, .6], [0, 3, 0], "#a0a0a0"),
    part("sphere", [.18, .18, .18], [0, 1.5, .26], "#d4d4d4"),
  ] },
  psionicIllusionist: { height: 2.6, radius: .7, eye: 2, bob: BOB, parts: [
    part("cone", [.7, 1.7], [0, .85, 0], "#8c8c8c"),
    part("sphere", [.34, .34, .34], [0, 2, 0], "#bdbdbd"),
    part("torus", [.5, .04], [0, 2.45, 0], "#d0d0d0", [HALF_PI, 0, 0]),
    ...[0, 1, 2].map(i => part("sphere", [.12, .12, .12],
      [Math.sin(i * 2.094) * .9, 1.4, Math.cos(i * 2.094) * .9], "#c8c8c8")),
  ] },
  psionicCouncilMember: { height: 3, radius: .85, eye: 2.4, bob: BOB, parts: [
    part("cone", [.85, 1.9], [0, .95, 0], "#787878"),
    part("box", [1.3, .2, .5], [0, 1.8, 0], "#9a9a9a"),
    part("octahedron", [.38], [0, 2.35, 0], "#b0b0b0"),
    part("torus", [.55, .05], [0, 2.8, 0], "#d0d0d0", [HALF_PI, 0, 0]),
  ] },
  psionicGreatEye: { height: 5.6, radius: 2.6, eye: 4, bob: BOB, parts: [
    part("cone", [1.2, .9], [0, .45, 0], "#666666", [Math.PI, 0, 0]),
    part("sphere", [2.2, 2.2, 2.2], [0, 3.1, 0], "#8e8e8e"),
    part("sphere", [.9, .9, .9], [0, 3.1, 1.9], "#3a3a3a"),
    part("torus", [2.7, .15], [0, 3.1, 0], "#666666", [HALF_PI, 0, 0]),
  ] },
};
