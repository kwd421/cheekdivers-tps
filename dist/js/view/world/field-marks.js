import { random } from "../../engine/lib/math/scalar.js";

// One periodic brush sheet shared by the field materials. Red carries
// bent grass strokes, green the scuffs of packed earth, blue stone edges.
// Neutral at .5 so small strokes average away with distance. Wrap each
// patch as a whole, including a brush that straddles a tile corner.
export const MARK_SIZE = 512;

export function drawMarks(g, Path) {
  const rng = random(8123), tilePx = MARK_SIZE;
  g.fillStyle = "#808080";
  g.fillRect(0, 0, tilePx, tilePx);
  const patch = (reach, draw) => {
    const x = rng() * tilePx, y = rng() * tilePx, angle = (rng() - .5) * 1.57;
    const pattern = new Path();
    draw(pattern);
    for (let u = x > tilePx - reach ? -tilePx : 0; u <= (x < reach ? tilePx : 0); u += tilePx) {
      for (let v = y > tilePx - reach ? -tilePx : 0; v <= (y < reach ? tilePx : 0); v += tilePx) {
        g.setTransform(1, 0, 0, 1, x + u, y + v);
        g.rotate(angle);
        g.fill(pattern);
      }
    }
  };
  const dab = (p, x, y, w, h, bend) => {
    p.moveTo(x, y);
    p.quadraticCurveTo(x + w * .3, y - h, x + w, y + bend);
    p.quadraticCurveTo(x + w * .54, y + h + bend, x, y);
  };
  for (let i = 0; i < 281; i++) {
    // Broken dry brush with parallel streaks of different lengths.
    const long = i < 72, w = (long ? 79 : 27) * (.46 + .53 * rng());
    const tone = rng() < .52 ? 26 : 239;
    g.fillStyle = `rgba(128,${tone},128,${long ? .59 : .82})`;
    patch(long ? 105 : 37, p => {
      for (let j = 0; j < 7; j++) {
        const y = (rng() - .5) * w * .39, x = (rng() - .54) * w * .6;
        dab(p, x, y, w * (.25 + .67 * rng()), w * (.04 + rng() * .11), w * .046);
      }
    });
  }
  for (let i = 0; i < 344; i++) {
    // A group grows from a common root, with a few shorter blades beside it.
    g.fillStyle = rng() < .52 ? "#e58080" : "#378080";
    patch(47, p => {
      for (let j = 0; j < 3; j++) {
        const x = (rng() - .5) * 32, y = (rng() - .5) * 23;
        for (let k = -1; k <= 1; k++) dab(p, x, y, 3 + rng() * 10, 1 + 2 * rng(), k * (2 + rng() * 5));
      }
    });
  }
  for (let i = 0; i < 47; i++) {
    g.fillStyle = "#808022";
    patch(45, p => {
      for (let k = 0; k < 5; k++) {
        const x = (rng() - .5) * 45, y = (rng() - .5) * 28, r = 1 + 4 * rng();
        p.moveTo(x - r, y);
        p.lineTo(x - .5 * r, y - .7 * r); p.lineTo(x + .67 * r, y - .5 * r);
        p.lineTo(x + r, y + .28 * r); p.lineTo(x + .2 * r, y + r * .57);
        p.closePath();
      }
    });
  }
}
