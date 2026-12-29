// Placeholder grey models of the swarm units (own design: segmented bodies of
// primitive shapes, not the original look). Format and units:
// content/actors/grey-models.js. +z is forward.
const BODY = "#8a8a8a", DARK = "#767676", LIGHT = "#9c9c9c", DEEP = "#626262";
const part = (shape, size, at, color = BODY, rot) => ({ shape, size, at, color, ...(rot && { rot }) });

// A walking body at scale s: abdomen, thorax, head, three leg pairs, two claws.
function crawler(s, { legHeight = .55, claws = [.1, .5], legPairs = [-.3, 0, .3], lift = 0, color = BODY } = {}) {
  const y = (.5 + lift) * s;
  const parts = [
    part("sphere", [.42 * s, .38 * s, .6 * s], [0, y, -.55 * s], color),
    part("sphere", [.34 * s, .3 * s, .4 * s], [0, y, .05 * s], DARK),
    part("sphere", [.22 * s, .2 * s, .24 * s], [0, y, .55 * s], LIGHT),
  ];
  for (const side of [-1, 1]) {
    for (const z of legPairs)
      parts.push(part("cylinder", [.035 * s, .035 * s, legHeight * s], [side * .38 * s, legHeight * s / 2, z * s], DEEP, [0, 0, side * -.6]));
    parts.push({ ...part("cone", [claws[0] * s / 2, claws[1] * s], [side * .2 * s, (.35 + lift) * s, .8 * s], LIGHT, [Math.PI / 2, 0, 0]),
      strike: [side * .2 * s, (.35 + lift) * s, (.8 - claws[1] / 2) * s, -.55, -side * .34, 0] });
  }
  return parts;
}
const spikes = (s, n, y) => Array.from({ length: n }, (_, i) =>
  part("cone", [.045 * s, .3 * s], [0, y * s, (-.5 + i / (n - 1)) * s], LIGHT));

// Size, one ellipsoid the shots hit (a little longer than wide), a fall that
// rolls the body onto its side, and a small hop on each step.
const unit = (radius, height, parts) => ({
  radius, height, volume: { center: [0, height / 2, 0], radii: [radius, height / 2, radius * 1.1] },
  deathPose: { animated: false, roll: 1.48, floorOffset: radius }, bob: .04, parts,
});

export const SWARM_GREY = {
  swarmScout: unit(.3, .7, crawler(.7)),
  // Long hind legs for the jump.
  swarmVanguard: unit(.32, .8, [...crawler(.8), ...[-1, 1].map(side =>
    part("cylinder", [.035, .035, .9], [side * .3, .45, -.45], DEEP, [.5, 0, side * -.3]))]),
  // Tall, thin and low-headed.
  swarmStalker: unit(.38, 1.0, crawler(.75, { legHeight: .95, claws: [.07, .8], lift: .45 })),
  swarmShadow: unit(.4, 1.1, [...crawler(.8, { legHeight: 1, claws: [.07, .85], lift: .45, color: DEEP }), ...spikes(.8, 4, 1.5)]),
  // Blade arms.
  swarmWarrior: unit(.5, 1.1, [...crawler(1.1), ...[-1, 1].map(side =>
    ({ ...part("box", [.1, .12, .8], [side * .42, .62, .85], LIGHT, [0, side * .25, 0]),
      strike: [side * .32, .62, .46, -.37, -side * .62, 0] }))]),
  // Shoulder plates over the blade arms.
  swarmElite: unit(.6, 1.4, [...crawler(1.4), ...[-1, 1].flatMap(side => [
    { ...part("box", [.12, .15, 1.0], [side * .55, .62, 1.05], LIGHT, [0, side * .25, 0]),
      strike: [side * .43, .62, .57, -.43, -side * .62, 0] },
    part("box", [.4, .12, .5], [side * .42, .85, .15], DARK, [0, 0, side * .3])])]),
  // Wide crest behind the head.
  swarmBroodCommander: unit(.75, 1.7, [...crawler(1.8), ...[-1, 0, 1].map(i =>
    part("cone", [.07, .8], [i * .32, 1.15, .5], LIGHT, [-.4, 0, i * -.4]))]),
  // Low wide shell, arched feelers rising from its back.
  swarmImpaler: unit(1.1, 1.6, [
    part("sphere", [1.0, .55, 1.3], [0, .6, -.2]),
    part("box", [1.3, .9, .2], [0, .55, 1.1], DEEP),
    ...[-1, 1].flatMap(side => [-.6, 0, .6].map(z =>
      ({ ...part("cylinder", [.05, .05, 1.2], [side * .55, 1.3, z], LIGHT, [0, 0, side * .5]),
        strike: [side * .83, .77, z, .81, 0, 0] }))),
    ...[-1, 1].flatMap(side => [-.7, 0, .7].map(z =>
      part("cylinder", [.09, .09, .5], [side * .95, .25, z], DEEP))),
  ]),
  // Dome shell on short thick legs, flat front plate.
  swarmTank: unit(1.2, 1.7, [
    part("sphere", [1.2, .75, 1.4], [0, .85, -.1]),
    part("box", [1.2, .8, .25], [0, .65, 1.15], DEEP),
    part("sphere", [.45, .35, .4], [0, .55, 1.0], LIGHT),
    ...[-1, 1].flatMap(side => [-.7, 0, .7].map(z =>
      part("cylinder", [.14, .14, .6], [side * .95, .3, z], DEEP))),
  ]),
  // Larger shell with a pair of horns.
  swarmBehemoth: unit(1.5, 2.1, [
    part("sphere", [1.5, .95, 1.75], [0, 1.05, -.1]),
    part("box", [1.5, 1.0, .3], [0, .85, 1.4], DEEP),
    part("sphere", [.55, .45, .5], [0, .7, 1.25], LIGHT),
    ...[-1, 1].flatMap(side => [
      part("cone", [.1, 1.1], [side * .55, 1.1, 1.45], LIGHT, [Math.PI / 2.6, 0, side * .3]),
      ...[-.9, 0, .9].map(z => part("cylinder", [.17, .17, .7], [side * 1.15, .35, z], DEEP))]),
  ]),
  // Stacked body with a ring of spires; not a patrol unit.
  swarmHiveLord: unit(2.5, 3.5, [
    part("sphere", [2.2, 1.4, 2.4], [0, 1.4, -.5]),
    part("sphere", [1.3, 1.1, 1.2], [0, 1.8, 1.0], DARK),
    part("sphere", [.7, .6, .7], [0, 2.3, 1.9], LIGHT),
    ...Array.from({ length: 6 }, (_, i) => part("cone",
      [.125, 1.1], [Math.sin(i * 1.05) * 1.2, 3.0, 1.0 + Math.cos(i * 1.05) * .5], LIGHT, [0, 0, Math.sin(i * 1.05) * .4])),
    ...[-1, 1].flatMap(side => [-1.2, 0, 1.2].map(z => part("cylinder", [.25, .25, 1.2], [side * 2, .6, z], DEEP))),
  ]),
};
