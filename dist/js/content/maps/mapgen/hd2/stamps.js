// The user's Helldivers-2-style map generator v10.1 (helldivers-mapgen-v10.1-for-claude.zip,
// web/src/stamps.js), adapted to field-sized collision and entry lanes.
// Hand-authored "stamps": small prefab templates (1 char = 2 m x 2 m).
// Legend:  # wall  = parapet  T tower  c crate  b bunker  s sandbag  i silo  O objective core
//          . floor  a ammo pack  g gate (floor)  D drop marker  X extraction marker
//          u crater rim (raised)  v crater bowl (lowered)  ' ' = untouched terrain
import { GARRISONS, CAMPS } from "./garrisons.js";

export const STAMP_CELL = 2;
export const SOLID = new Set("#=TcbsiOqQmMplwRVJAKUSECN");
export const FLOOR = new Set(['.', 'g', 'D', 'X', 'a', '+', ':']);

const T = {
  ...GARRISONS,
  ...CAMPS,
  objective: {
    label: 'Objective', kind: 'objective', floor: '#a8908a', flat: 1,
    rows: [
      'T####=====####T',
      '#.............#',
      '#..c.......c..#',
      '#.............#',
      '#....b...b....#',
      '=.............=',
      'g.....OOO.....g',
      'g.....OOO.....g',
      'g.....OOO.....g',
      '=.............=',
      '#....b...b....#',
      '#.............#',
      '#..c.......c..#',
      '#.............#',
      'T====ggggg====T',
    ],
  },
  drop: {
    label: 'Drop zone', kind: 'drop', floor: null, flat: .5,
    rows: [
      '  ...  ',
      ' ..D.. ',
      '..DDD..',
      ' ..D.. ',
      '  ...  ',
    ],
  },
  extract: {
    label: 'Extraction', kind: 'extract', floor: '#90c7a2', flat: 1,
    rows: [
      '   bb===#####T ',
      '   bb........==',
      ' ===..........=',
      ' =............=',
      '==............=',
      'g.............=',
      'g.....XXX.....=',
      'g.....XXX.....g',
      'T.....XXX.....g',
      '=.............g',
      '=.............T',
      '=.............=',
      '==............=',
      ' =...........==',
      ' T===gggg===== ',
    ],
  },
  // The square building can house a supply stop. Leave a clear working
  // face on more than one side, without a screen of crates or boulders.
  poi_crates: {
    label: 'Stores', kind: 'poi', floor: '#a9a28c', flat: 1,
    rows: [
      '       ',
      '  .... ',
      ' .bb.. ',
      ' .bb.c ',
      ' ..... ',
      '  ..   ',
      '       ',
    ],
  },
  poi_pump: {
    label: 'Pump', kind: 'poi', floor: '#a9a28c', flat: 1,
    rows: [
      '       ',
      '    i  ',
      '  .... ',
      '  .bb. ',
      '  .bb. ',
      ' ...   ',
      ' .     ',
    ],
  },
  poi_watch: {
    label: 'Watch post', kind: 'poi', floor: '#a9a28c', flat: 1,
    rows: [
      '       ',
      ' T..   ',
      '  ...  ',
      '  .bb. ',
      '  .bb. ',
      '   ... ',
      '     . ',
    ],
  },
  poi_yard: {
    label: 'Yard', kind: 'poi', floor: '#a9a28c', flat: 1,
    rows: [
      '       ',
      '   bb  ',
      '  .bb. ',
      ' ..... ',
      '  .... ',
      '    .. ',
      '       ',
    ],
  },
  // A maintenance yard with an open service side and a staggered entrance.
  objective_yard: {
    label: 'Objective', kind: 'objective', floor: '#a8908a', flat: 1,
    rows: [
      '  T######T     ',
      '  #......###   ',
      '  #........##  ',
      'bb..........bbb',
      'bb..........bbb',
      '=.............=',
      'g.....OOO.....=',
      'g.....OOO.....g',
      'g.....OOO.....g',
      '=.............g',
      '=.............=',
      '==...........==',
      ' T...........= ',
      ' =.........=== ',
      ' ==gggg=====   ',
    ],
  },
  // A relay on a shoulder. Keep the long uphill side sheltered and
  // two separate bays looking down the slope.
  objective_shelf: {
    label: 'Objective', kind: 'objective', floor: '#a8908a', flat: 1,
    rows: [
      '      #######T ',
      '    ###......# ',
      '  ###........# ',
      '  #..........# ',
      '  #..........bb',
      'T##..........bb',
      'g.....OOO.....=',
      'g.....OOO.....=',
      'g.....OOO.....=',
      '=.............=',
      '=..........c..=',
      '==............=',
      ' =............=',
      ' ===.........==',
      '   ===gggg==== ',
    ],
  },
  crater: {
    label: 'Crater', kind: 'crater', floor: null, flat: 0.35,
    rows: [
      '   uuuuu   ',
      '  uuvvvuu  ',
      ' uuvvvvvuu ',
      'uuvvvvvvvuu',
      'uvvvvvvvvvu',
      'uvvvvvvvvvu',
      'uvvvvvvvvvu',
      'uuvvvvvvvuu',
      ' uuvvvvvuu ',
      '  uuvvvuu  ',
      '   uuuuu   ',
    ],
  },
};
for (const [k, t] of Object.entries(T)) {
  t.id = k;
  const w = t.rows[0].length;
  for (const r of t.rows) if (r.length !== w) throw new Error(`stamp ${k}: ragged row "${r}" (${r.length} != ${w})`);
  t.w = w; t.h = t.rows.length;
}
export const TEMPLATES = T;
export const OUTPOST_VARIANTS = ['outpost_workshop', 'outpost_pump', 'outpost_watch', 'outpost_depot'];
export const POI_VARIANTS = ['poi_crates', 'poi_pump', 'poi_watch', 'poi_yard'];
export function rotateRows(rows, quarter, mirror) {
  let g = rows.map(r => r.split(''));
  if (mirror) g = g.map(r => r.slice().reverse());
  for (let q = 0; q < quarter; q++) {
    const h = g.length, w = g[0].length; const n = [];
    for (let x = 0; x < w; x++) { const row = []; for (let y = h - 1; y >= 0; y--) row.push(g[y][x]); n.push(row); }
    g = n;
  }
  return g;
}

// Grade the very same rectangles that become solid objects in the field.
// Wall corners belong to one run. Keep the narrow wire in replaceable spans.
const RUNS = new Set([...SOLID].filter(c=>!"csi".includes(c)));
export function visitParts(s,block) {
  // Split the authored plan before turning it. A corner must belong to
  // the same wall (and foundation) regardless of world scan direction.
  const plan=(s.grade || s.wire) && (s.rows ?? TEMPLATES[s.type]?.rows);
  const grid=plan || s.grid, width=grid[0].length;
  const used=grid.map(()=>Array(width).fill(false));
  for (let j = 0; j < grid.length; j++) for (let i = 0; i < width; i++) {
    const ch = grid[j][i];
    if (used[j][i] || !SOLID.has(ch)) continue;
    let across = 1, along = 1;
    if (RUNS.has(ch)) {
      while (i + across < width && grid[j][i + across] === ch && !used[j][i + across]) across++;
      // Join solid rectangular cores in both directions. Wall corners
      // still belong to a single run. No entrance or aisle is spanned.
      if (across === 1 || (ch !== "=" && ch !== "#" && ch !== "J" && ch !== "S")) {
        while (j + along < grid.length) {
          let nx = 0;
          while (nx < across && grid[j + along][i + nx] === ch && !used[j + along][i + nx]) nx++;
          if (nx < across) break;
          along++;
        }
      }
    }
    for (let a = 0; a < across; a++) for (let b = 0; b < along; b++) used[j + b][i + a] = true;
    let x=plan && s.mirror ? width-i-across : i, y=j;
    if(plan) for(let k=0;k<s.quarter;k++) {
      const rows=k%2 ? width:grid.length;
      [x,y,across,along]=[rows-y-along,x,along,across];
    }
    block(ch, x, y, across, along);
  }
}
