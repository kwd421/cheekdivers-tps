import { random } from "../../engine/lib/math/scalar.js";

// Match the turn between planted leaves when rebuilding their arch in GLSL.
export const SPROUT_TURN = 2.4;

// One cutout for both styles. R is the fold, G the petals, B the pollen.
// The first six tiles hold the original fans and daisy heads. The next
// six are swept grass, small wildflowers, and pale seeds in the grass.
// The last pair holds overlapping rounded leaves at the feet of trees.
export const SPRAY_TILES = 14;
export const SPRAY_SIZE = 128;

export function drawSprays(g) {
  const rng = random(8317);
  g.scale(SPRAY_SIZE, SPRAY_SIZE);
  function flower(x, y, r, tilt, count) {
    g.save(); g.translate(x, y); g.scale(r, r * tilt);
    for (let j = 0; j < count; j++) {
      g.rotate(Math.PI * 2 / count);
      const length = .32 + .1 * rng(), width = (1.68 + .46 * rng()) / count;
      const fold = g.createLinearGradient(-width,0,width,0);
      fold.addColorStop(0,"#81ff00"); fold.addColorStop(.56,j % 3 ? "#ffff00" : "#bcff00"); fold.addColorStop(1,"#caff00");
      g.fillStyle = fold;
      g.beginPath(); g.ellipse(0, -.53, width, length, .16 * rng() - .08, 0, Math.PI*2); g.fill();
    }
    const pollen = g.createRadialGradient(-.09,-.1,0, 0,0,.35);
    pollen.addColorStop(0,"#ffff9c"); pollen.addColorStop(.72,"#ffffff"); pollen.addColorStop(1,"#92ffff");
    g.fillStyle = pollen; g.beginPath(); g.arc(0, 0, .35, 0, Math.PI*2); g.fill();
    g.restore();
  }
  for (let tile = 0; tile < 4; tile++) {
    const flowers = tile >= 2, lean = tile % 2 ? -.16 : .18;
    // Several thin blades fan out from each heel, leaving windows between roots.
    for (let i = 0; i < 26; i++) {
      const x = .13 + .74 * ((Math.floor(i/3) * .618 + .19) % 1) + .06 * (rng() - .5);
      const h = (.42 + .55 * rng()) * (flowers ? .8 : 1) * (i < 18 ? 1 : .62);
      const w = .012 + .018 * rng(), arc = lean * h + .55 * (rng() - .5);
      const tip = Math.min(.985, Math.max(.015, x + arc)), bend = x - arc * (i % 3 ? .15 : .39);
      const light = 70 + Math.round(104 * rng());
      for (const side of [-1,1]) {
        g.fillStyle = `rgb(${light + (side > 0 ? 56 : 0)},0,0)`;
        g.beginPath(); g.moveTo(x, 1);
        g.quadraticCurveTo(bend, 1 - h * .58, tip, 1 - h);
        g.quadraticCurveTo(bend + side*w, 1 - h * .58, x + side*w*.83, 1);
        g.fill();
      }
    }
    if (flowers) for (let k = 0; k < (tile === 2 ? 2 : 3); k++) {
      const x = .19 + k * (tile === 2 ? .41 : .25) + rng() * .13, y = .096 + rng() * .24;
      g.strokeStyle = "#a10000"; g.lineWidth = .019;
      g.beginPath(); g.moveTo(.37 + .23*k, 1);
      g.quadraticCurveTo(x - lean, .43, x, y); g.stroke();
      flower(x, y, (tile === 2 ? .08 : .041) + .02*rng(), .59 + .31*rng(), tile === 2 ? 11 : 6);
    }
    g.translate(1, 0);
  }
  flower(.5, .5, .49, 1, 14);
  flower(1.5, .5, .49, 1, 17);
  g.translate(2,0);
  for (let i = 0; i < 6; ++i) {
    sweptGrass(g, i, rng, flower);
    g.translate(1,0);
  }
  for (let i = 0; i < 2; ++i) {
    shrubLeaves(g, rng);
    g.translate(1,0);
  }
}

function shrubLeaves(g, rng) {
  // Preserve the dark edges between overlapping sprays at close range.
  g.save();
  g.lineWidth = .012;
  g.strokeStyle = "#180000";
  for (let j = 0; j < 8; j++) {
    const angle = j * SPROUT_TURN, d = j === 7 ? 0 : .22 + .037 * rng();
    const x = .5 + d * Math.cos(angle), y = .5 + d * Math.sin(angle);
    const scale = .165 + .054 * rng(), lobes = 7 + j % 3;
    const tint = Math.round(62 + 153 * rng() + j * 4);
    g.fillStyle = "rgb(" + tint + ",0,0)";
    g.beginPath();
    for (let k = 0; k < lobes * 2; k++) {
      const a = angle + Math.PI * k / lobes, r = scale * (k % 2 ? .84 : 1.02);
      g.lineTo(x + r * Math.cos(a), y + r * Math.sin(a));
    }
    g.closePath(); g.stroke(); g.fill();
  }
  g.restore();
}

function sweptGrass(g, tile, rng, flower) {
  // Two or three crowns at unequal intervals, with a low, broken edge
  // either side. A long shoulder sweeps over the heel of its neighbour.
  const lean = tile % 2 ? -.20 : .18;
  const dotted = tile >= 4, blooming = !dotted && tile >= 2;
  const trim = x => Math.min(.982, Math.max(.018, x));
  const tip = (x, h) => trim(x + h * lean);
  const crowns = tile % 2 ? [[.19,.48],[.54,.92],[.74,.66]] : [[.26,.91],[.52,.44],[.72,.77]];
  function blade(x, heel, end, h, w, bend, tone) {
    const mid = .56 * x + .44 * end + bend;
    const shoulder = heel - .63 * h, point = heel - h;
    // Unequal folded faces. Leave an unbroken sweep along the lit edge.
    for (const side of [-1, 1]) {
      g.fillStyle = "rgb(" + (tone + (side < 0 ? 0 : 42)) + ",0,0)";
      g.beginPath();
      g.moveTo(x, heel);
      g.quadraticCurveTo(mid, shoulder, end, point);
      g.quadraticCurveTo(trim(mid + w * side), shoulder + w * side * .53, x + w * side * .35, heel);
      g.fill();
    }
  }
  for (const [root, height] of crowns) {
    const reach = height * (blooming ? .83 : 1);
    const wind = lean * (.16 + 1.13 * rng());
    // Tall and short leaves from a single knot. Give the outer leaves
    // more span, not more height. Avoid a horizontal cut at either end.
    for (let i = 0; i < 10; ++i) {
      const side = (i % 2 ? 1 : -1) * (.17 + .092 * i);
      const x = root + .114 * side + .061 * (rng() - .5);
      const heel = .983 - rng() * (.115 + .057 * (i < 7));
      const h = reach * (1 - .52 * Math.abs(side)) * (.77 + .25 * rng());
      const end = trim(x + h * wind + side * (.138 + .154 * rng()));
      const w = .024 + .024 * rng();
      blade(x, heel, end, h, w, -.27 * (end - x) - .034, Math.round(66 + 115*rng()));
    }
  }
  const n = blooming ? (tile === 2 ? 3 : 4) : dotted ? (tile === 4 ? 1 : 3) : 0;
  for (let i = 0; i < n; ++i) {
    const x = .16 + .64 * (i + rng() * .6) / n;
    const y = .075 + .32 * rng(), end = tip(x, 1 - y);
    g.strokeStyle = "#a50000"; g.lineWidth = .011;
    g.beginPath(); g.moveTo(x,1); g.quadraticCurveTo(x,.53,end,y); g.stroke();
    const r = dotted ? .014 + .012 * rng() : .029 + .032 * rng();
    flower(end,y,r,.66+.31*rng(),dotted ? 5 : 8);
  }
}
