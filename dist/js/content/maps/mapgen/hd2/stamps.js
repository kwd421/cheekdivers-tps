// The user's Helldivers-2-style map generator v10.1 (helldivers-mapgen-v10.1-for-claude.zip,
// web/src/stamps.js), adapted to field-sized collision and entry lanes.
// Hand-authored "stamps": small prefab templates (1 char = 2 m x 2 m).
// Legend:  # wall  = parapet  T tower  c crate  b bunker  s sandbag  i silo  O objective core
//          . floor  a ammo pack  g gate (floor)  D drop marker  X extraction marker
//          u crater rim (raised)  v crater bowl (lowered)  ' ' = untouched terrain
export const STAMP_CELL = 2;
export const SOLID = new Set(['#', '=', 'T', 'c', 'b', 's', 'i', 'O', 'q', 'p', 'l', 'w']);
export const FLOOR = new Set(['.', 'g', 'D', 'X', 'a']);

// One footprint per built object. q = sleeping quarters, p = gate booth,
// l = strapped loads on a skid, w = maintenance bay. Corners left to the
// terrain retain meadow, hillside and tree roots instead of paved squares.
function yard(w,h,parts) {
  const grid=Array.from({length:h},(_,z)=>Array.from({length:w},(_,x)=>{
    const corner=Math.min(x,w-1-x)+Math.min(z,h-1-z);
    return corner < Math.min(w,h)*.21 ? ' ' : '.';
  }));
  for (const [part,x,z,width=1,depth=1] of parts)
    for (let j=z;j<z+depth;j++) for (let i=x;i<x+width;i++) {
      if (![' ','.'].includes(grid[j][i])) throw new Error('overlapping yard plots '+[part,i,j]);
      grid[j][i]=part;
    }
  return grid.map(row=>row.join(''));
}

const T = {
  outpost_fort: {
    label: 'Outpost', kind: 'outpost', floor: '#9b9a92', flat: 1,
    rows: [
      'T####.g.####T',
      '#...........#',
      '#..c.....c..#',
      '#...........#',
      '#....bbb....#',
      'g....bbb....g',
      'g...........g',
      'g..c........g',
      '#...........#',
      '#....s.s....#',
      '#...........#',
      '#...........#',
      'T####.g.####T',
    ],
  },
  // Small patrol stops keep two sides open. "=" is see-through wire here.
  outpost_workshop: {
    label: '정비소', shelf: 3.6, tier: 1, kind: 'outpost', floor: '#a59473', flat: 1, wire: true,
    rows: yard(16,13,[
      ['=',2,0,6],['w',3,1,5,3],['p',11,2,2,2],['c',10,3],
      ['=',0,2,1,4],['g',0,6,1,3],['l',5,5,2],['l',10,7,1,2],
      ['=',14,5,1,5],['l',2,10,2],['g',6,12,4],['=',10,11,4],
    ]),
  },
  outpost_pump: {
    label: '펌프장', shelf: 3.7, tier: 1, kind: 'outpost', floor: '#a59473', flat: 1, wire: true,
    rows: yard(15,13,[
      ['=',3,0,9],['i',2,3],['i',3,2],['i',4,3],['q',7,2,5,3],
      ['=',13,2,1,4],['g',14,6,1,3],['l',8,6,2],['c',9,7],
      ['=',1,6,1,4],['p',3,8,2,2],['l',11,9,1,2],['g',6,12,4],
    ]),
  },
  outpost_watch: {
    label: '관측소', shelf: 2.1, tier: 0, kind: 'outpost', floor: '#a59473', flat: 1, wire: true,
    rows: yard(11,9,[
      ['=',3,0,5],['T',7,2],['p',3,2,2,2],['l',6,5,2],['c',2,6],
      ['=',1,3,1,3],['g',10,4,1,3],['g',3,8,3],
    ]),
  },
  outpost_depot: {
    label: '적재장', shelf: 3.6, tier: 1, kind: 'outpost', floor: '#a59473', flat: 1, wire: true,
    rows: yard(16,13,[
      ['=',4,0,7],['q',3,2,5,3],['l',10,3,2],['c',11,4],
      ['g',0,6,1,3],['l',5,6,1,2],['l',6,7,2],['=',14,4,1,6],
      ['w',10,8,3,2],['p',2,9,2,2],['g',6,12,4],['=',10,11,3],
    ]),
  },
  // Two different roadside stops, one off the shoulder and the other
  // with supplies under the awning. Neither spans the through road.
  sentry: {
    label: '간이 초소', kind: 'outpost', tier: 0, shelf: 1.4, floor: '#a59473', flat: 1, wire: true,
    rows: yard(7,6,[['p',1,1,2,2],['l',4,2,2],['s',1,4],['g',3,5,3]]),
  },
  weighbridge: {
    label: '검문소', kind: 'outpost', tier: 0, shelf: 1.8, floor: '#a59473', flat: 1, wire: true,
    rows: yard(8,6,[['p',4,1,2,2],['c',3,1],['s',1,3],['s',2,3],['l',6,3,1,2],['g',3,5,3]]),
  },
  // Upper barracks and a lower loading apron across a short patrol beat.
  motor_pool: {
    label: '차량 정비대', kind: 'outpost', tier: 2, shelf: 3.9, floor: '#a59473', flat: 1, wire: true,
    rows: yard(22,18,[
      ['q',4,1,6,3],['=',11,1,6],['w',14,3,5,3],['i',19,4],['i',19,5],
      ['p',1,4,2,2],['=',1,7,1,3],['g',0,10,1,4],['s',4,9],['s',5,9],
      ['l',7,6,3],['l',9,7,1,2],['c',8,7],['T',19,8],['=',20,7,1,5],
      ['w',3,13,4,2],['l',14,11,1,3],['c',15,12],['l',8,13,2],
      ['g',9,17,4],['p',15,14,2,2],['=',17,15,3],['=',6,16,3],
    ]),
  },
  // The upper end is a service ridge. A loading cut separates two occupied
  // terraces. The truck and foot traffic share the southern bend.
  citadel: {
    label: '본거지', kind: 'outpost', floor: '#ac997f', flat: 1, rise: 2.8, keep: 3.6,
    // Three wide entries and four paths into the separate courts.
    // High works in the northwest, service lane and low barracks to the east.
    lanes: [
      [[12,44],[11,35],[6,29],[1,24],[-2,15],[0,8]],
      [[-48,-15],[-34,-15],[-30,-11],[-29,-4],[-21,1],[-15,6]],
      [[48,9],[35,9],[27,9],[15,9]],
      [[-32,-14],[-31,-19],[-27,-20],[-25,-25],[-25,-27]],
      [[-23,0],[-18,5],[-15,8],[-12,15],[-8,20],[0,22]],
      [[28,9],[28,14],[28,22]],
      [[27,8],[27,-3],[27,-8],[24,-13],[22,-14]],
    ],
    rows: yard(48,44,[
      ['#',10,1,10],['#',24,2,8],['i',28,3],['i',30,3],['T',34,3,4,4],
      ['q',6,4,6,3],['l',24,7,3],['w',37,7,5,3],['#',42,7,1,5],['b',17,8,6,3],
      ['c',24,8],['p',3,9,2,2],['T',13,9,3,3],['#',5,10,4],['g',0,12,1,5],
      ['l',36,12,4],['q',11,13,3,6],['c',18,13],['l',30,13,3],['s',33,13],
      ['c',38,13],['l',39,13],['i',40,14],['i',41,14],['#',44,16,1,7],
      ['#',34,17,1,5],['a',40,17],['p',4,18,2,2],['c',42,18],['l',6,19,1,3],
      ['l',40,19,3],['#',3,20,1,6],['w',40,20,2,4],['p',42,21,2,2],['l',5,23,2],
      ['s',9,24],['g',47,24,1,5],['a',7,25],['s',9,25],['c',8,27],
      ['c',14,27],['w',10,28,3,4],['l',13,28,2],['l',33,28,2],['s',41,28],
      ['c',34,29],['#',42,29,3],['s',28,30],['s',29,30],['q',40,30,3,6],
      ['#',43,30,1,5],['b',32,31,3,2],['l',14,32,2],['l',17,32,1,3],['#',28,32,4],
      ['l',16,34],['#',7,37,10],['w',11,38,5,3],['p',24,39,2,2],['p',33,39,2,2],
      ['#',35,39,4],['g',27,43,6],
    ]),
  },
  compound: {
    label: '외곽 시설', kind: 'objective', floor: '#aa9679', flat: 1, rise: 1.8, shelf: 2.4, wire: true,
    rows: yard(32,28,[
      ['=',4,0,10],['=',20,1,6],['q',3,2,5,3],['i',28,3],['=',1,4,1,3],
      ['l',9,4,2],['i',28,4],['l',19,5,3],['=',30,5,1,6],['g',0,7,1,4],
      ['w',26,7,2,4],['p',2,11,2,2],['p',28,12,2,2],['=',1,13,1,7],['s',25,13],
      ['g',31,15,1,4],['a',3,16],['w',4,18,3,4],['l',25,18,1,2],['c',27,19],
      ['=',30,19,1,4],['c',8,22],['T',4,23],['=',6,26,5],['=',19,26,7],
      ['g',11,27,6],
    ]),
  },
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
  const w = t.rows[0].length;
  for (const r of t.rows) if (r.length !== w) throw new Error(`stamp ${k}: ragged row "${r}" (${r.length} != ${w})`);
  t.id = k; t.w = w; t.h = t.rows.length;
}
export const TEMPLATES = T;
export const POI_VARIANTS = ['poi_crates', 'poi_pump', 'poi_watch', 'poi_yard'];
export const OUTPOST_VARIANTS = ['outpost_workshop', 'outpost_pump', 'outpost_watch', 'outpost_depot'];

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
const RUNS = new Set(["#", "=", "T", "b", "O", "q", "p", "l", "w"]);
export function visitParts(s,block) {
  const used=s.grid.map(row=>row.map(()=>false));
  for (let j = 0; j < s.h; j++) for (let i = 0; i < s.w; i++) {
    const ch = s.grid[j][i];
    if (used[j][i] || !SOLID.has(ch)) continue;
    let across = 1, along = 1;
    if (RUNS.has(ch)) {
      while (i + across < s.w && s.grid[j][i + across] === ch && !used[j][i + across]) across++;
      // Join solid rectangular cores in both directions. Wall corners
      // still belong to a single run. No entrance or aisle is spanned.
      if (across === 1 || (ch !== "=" && ch !== "#")) {
        while (j + along < s.h) {
          let nx = 0;
          while (nx < across && s.grid[j + along][i + nx] === ch && !used[j + along][i + nx]) nx++;
          if (nx < across) break;
          along++;
        }
      }
    }
    for (let a = 0; a < across; a++) for (let b = 0; b < along; b++) used[j + b][i + a] = true;
    block(ch, i, j, across, along);
  }
}
