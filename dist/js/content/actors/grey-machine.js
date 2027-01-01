import { FLOOR_LIFT } from "../../engine/world/world-query-rules.js";

// Own placeholder shapes for the machine faction (grey boxes and tubes, no
// likeness to the source game's art). Families read apart at a glance: upright
// walkers are boxy with tubes, the sawers hunch with discs, the carrier and
// the colossus ride on tracks. Format and units: content/actors/grey-models.js.
const PI2 = Math.PI / 2;
const CUTTER_FALL = Object.freeze({ animated: true, floorOffset: 0 });
const LIGHT = "#b8b8b8", MID = "#8c8c8c", DARK = "#5f5f5f";
// Eye height capped at 3 m: sight only reaches 4 m of level difference.
const eye = height => Math.min(height * 0.88, 3);
// One fixed gun mount, its breech a little behind the muzzle.
const gun = (x, y, z) => [{ muzzle: [x, y, z], breech: [x, y, z - 0.3] }];
// A leg pair: boxes under the hips that rock against each other.
const legs = (x, hip, width, depth, color = DARK, amp = 0.6) => [-1, 1].map(side => ({
  shape: "box", size: [width, hip, depth], at: [side * x, hip / 2, 0], color, swing: { pivot: [side * x, hip, 0], amp: -side * amp } }));
const part = (shape, size, at, color, rot) => ({ shape, size, at, color, ...(rot && { rot }) });
// As drawn (grey-models.js `drawn`): the trunk under the head, and the head a
// weak point standing out of it.
const drawnAs = (trunk, head) => [trunk, { ...head, head: true }];

// Reinforcement aperture. Dimensions in the approved front elevation,
// converted to metres at the root. One casing, three pairs of inset chevrons.
export const DROP_GATE = {
  radius: 5.65, rim: 516, bore: 453, seats: [90, 210, 330],
  shell: "#696577", shoulder: "#957892", joint: "#513a56", trim: "#937690",
};

export const MACHINE_GREY = {
  // Slim walker with an arm gun.
  trooper: {
    height: 1.45, radius: 0.35, eye: eye(1.45), volume: { center: [0, 0.72, 0], radii: [0.28, 0.72, 0.26] }, fixedWeapons: gun(0.3, 0.95, 0.55),
    parts: [...legs(0.1, 0.6, 0.14, 0.16), part("box", [0.46, 0.55, 0.3], [0, 0.88, 0], MID),
      part("box", [0.3, 0.26, 0.3], [0, 1.3, 0], LIGHT), part("cylinder", [0.04, 0.04, 0.55], [0.3, 0.95, 0.27], DARK, [PI2, 0, 0])],
  },
  // Trooper build with a mast and a shoulder tube.
  signaller: {
    height: 1.9, radius: 0.38, eye: eye(1.9), volume: { center: [0, 0.85, 0], radii: [0.3, 0.85, 0.28] }, fixedWeapons: gun(0.32, 1.15, 0.55),
    parts: [...legs(0.11, 0.65, 0.15, 0.18), part("box", [0.5, 0.6, 0.32], [0, 0.97, 0], MID),
      part("box", [0.3, 0.26, 0.3], [0, 1.4, 0], LIGHT), part("cylinder", [0.075, 0.075, 0.6], [0.32, 1.15, 0.22], DARK, [PI2, 0, 0]),
      part("cylinder", [0.02, 0.02, 0.6], [-0.2, 1.8, -0.12], DARK), part("cone", [0.07, 0.22], [-0.2, 2.1, -0.12], LIGHT)],
  },
  // Broad walker with a heavy shoulder tube.
  cannoneer: {
    height: 1.75, radius: 0.42, eye: eye(1.75), volume: { center: [0, 0.85, 0], radii: [0.36, 0.85, 0.3] }, fixedWeapons: gun(0.32, 1.4, 0.8),
    parts: [...legs(0.15, 0.65, 0.2, 0.22), part("box", [0.64, 0.7, 0.4], [0, 1.0, 0], MID),
      part("box", [0.3, 0.22, 0.3], [0, 1.47, 0], LIGHT), part("cylinder", [0.1, 0.1, 0.9], [0.32, 1.4, 0.35], DARK, [PI2, 0, 0]),
      part("box", [0.06, 0.55, 0.1], [-0.4, 0.85, 0.2], LIGHT)],
  },
  // Huge: wide shoulders, a barrel on one side and a block hammer on the other.
  overseer: {
    height: 2.75, radius: 0.9, eye: eye(2.75), volume: { center: [0, 1.35, 0], radii: [0.7, 1.35, 0.55] }, fixedWeapons: gun(0.75, 1.9, 1.3),
    parts: [...legs(0.38, 1.1, 0.42, 0.46), part("box", [1.2, 1.1, 0.75], [0, 1.7, 0], MID),
      part("box", [0.5, 0.32, 0.45], [0, 2.46, 0.05], LIGHT), part("cylinder", [0.12, 0.12, 1.4], [0.75, 1.9, 0.6], DARK, [PI2, 0, 0]),
      part("cylinder", [0.05, 0.05, 1.2], [-0.8, 1.5, 0.5], DARK, [PI2, 0, 0]), part("box", [0.5, 0.5, 0.9], [-0.8, 1.5, 1.2], DARK)],
  },
  // Low four-legged runner: a long body, a head forward and two leg pairs.
  hound: {
    height: 0.8, radius: 0.35, eye: eye(0.8), volume: { center: [0, 0.45, 0], radii: [0.25, 0.35, 0.5] },
    parts: [...[0.3, -0.3].flatMap(z => legs(0.15, 0.35, 0.1, 0.12, DARK, 0.8).map(leg => ({ ...leg,
      at: [leg.at[0], leg.at[1], z], swing: { ...leg.swing, pivot: [leg.swing.pivot[0], leg.swing.pivot[1], z] } }))),
      part("box", [0.4, 0.3, 0.9], [0, 0.5, 0], MID), part("box", [0.26, 0.22, 0.3], [0, 0.66, 0.55], LIGHT)],
  },
  // Hunched runner: forward-leaning body and two upright discs on the arms.
  sawer: {
    deathPose: CUTTER_FALL,
    height: 1.55, radius: 0.45, eye: eye(1.55), volume: { center: [0, 0.78, 0.05], radii: [0.4, 0.78, 0.38] },
    drawn: drawnAs({ center: [0, 0.62, 0.05], radii: [0.4, 0.62, 0.38] }, { center: [0, 1.28, 0.28], radii: [0.16, 0.16, 0.16] }),
    parts: [...legs(0.15, 0.55, 0.18, 0.2, DARK, 0.8), part("box", [0.55, 0.62, 0.4], [0, 0.92, 0.05], MID, [0.35, 0, 0]),
      part("sphere", [0.15, 0.15, 0.15], [0, 1.28, 0.28], LIGHT), part("cylinder", [0.4, 0.4, 0.07], [0.42, 0.8, 0.45], LIGHT, [0, 0, PI2]),
      part("cylinder", [0.4, 0.4, 0.07], [-0.42, 0.8, 0.45], LIGHT, [0, 0, PI2])],
  },
  // Large sawer: four discs stacked on two shoulder posts.
  shredder: {
    deathPose: CUTTER_FALL,
    height: 2.4, radius: 0.85, eye: eye(2.4), volume: { center: [0, 1.2, 0], radii: [0.8, 1.2, 0.6] },
    drawn: drawnAs({ center: [0, 1.0, 0], radii: [0.8, 1.0, 0.6] }, { center: [0, 2.2, 0.08], radii: [0.22, 0.17, 0.22] }),
    parts: [...legs(0.32, 1.0, 0.4, 0.44, DARK, 0.5), part("box", [1.0, 0.95, 0.65], [0, 1.5, 0], MID),
      part("box", [0.4, 0.3, 0.4], [0, 2.2, 0.08], LIGHT),
      ...[-1, 1].flatMap(side => [part("cylinder", [0.5, 0.5, 0.08], [side * 0.85, 1.7, 0.45], LIGHT, [0, 0, PI2]),
        part("cylinder", [0.5, 0.5, 0.08], [side * 0.85, 1.15, 0.45], LIGHT, [0, 0, PI2])])],
  },
  // Low, fast, many-clawed: a crouched lump with cones forward.
  clawer: {
    height: 1.05, radius: 0.4, eye: eye(1.05), volume: { center: [0, 0.5, 0.05], radii: [0.34, 0.5, 0.4] },
    drawn: drawnAs({ center: [0, 0.5, 0.05], radii: [0.34, 0.5, 0.4] }, { center: [0, 0.78, 0.38], radii: [0.16, 0.15, 0.16] }),
    parts: [...legs(0.18, 0.3, 0.14, 0.18, DARK, 0.9), part("sphere", [0.3, 0.275, 0.375], [0, 0.55, 0], MID),
      part("sphere", [0.15, 0.14, 0.15], [0, 0.78, 0.38], LIGHT),
      ...[-1, 1].map(side => ({ ...part("cone", [0.05, 0.4], [side * 0.24, 0.45, 0.6], LIGHT, [PI2, 0, 0]),
        strike: [side * .24, .45, .4, -.58, -side * .46, 0] }))],
  },
  // Trooper build with a tank on its back and a nozzle on the arm.
  burner: {
    height: 1.55, radius: 0.38, eye: eye(1.55), volume: { center: [0, 0.76, 0], radii: [0.3, 0.76, 0.3] }, fixedWeapons: gun(0.28, 0.9, 0.7),
    drawn: drawnAs({ center: [0, 0.62, 0], radii: [0.3, 0.62, 0.3] }, { center: [0, 1.36, 0], radii: [0.17, 0.16, 0.17] }),
    parts: [...legs(0.11, 0.62, 0.15, 0.18), part("box", [0.48, 0.58, 0.3], [0, 0.92, 0], MID),
      part("box", [0.3, 0.26, 0.3], [0, 1.34, 0], LIGHT), part("cylinder", [0.13, 0.13, 0.65], [0, 1.0, -0.3], DARK),
      part("cone", [0.1, 0.4], [0.28, 0.9, 0.5], DARK, [PI2, 0, 0])],
  },
  // Trooper build behind a tall slab, a short tube above it.
  shieldbearer: {
    height: 1.7, radius: 0.55, eye: eye(1.7), volume: { center: [0, 0.85, 0.1], radii: [0.5, 0.85, 0.3] }, fixedWeapons: gun(0.2, 1.5, 0.55),
    parts: [...legs(0.12, 0.62, 0.16, 0.2), part("box", [0.48, 0.58, 0.3], [0, 0.95, 0], MID),
      part("box", [0.3, 0.26, 0.3], [0, 1.38, 0], LIGHT), part("box", [0.95, 1.15, 0.09], [0, 0.95, 0.42], DARK),
      part("cylinder", [0.07, 0.07, 0.5], [0.2, 1.5, 0.2], DARK, [PI2, 0, 0])],
  },
  // Wide walker: a slab on one arm, a bundle of barrels on the other.
  bulwark: {
    height: 2.4, radius: 0.85, eye: eye(2.4), volume: { center: [0, 1.2, 0], radii: [0.7, 1.2, 0.5] }, fixedWeapons: gun(0.6, 1.5, 1.15),
    drawn: drawnAs({ center: [0, 1.0, 0], radii: [0.7, 1.0, 0.5] }, { center: [0, 2.2, 0.06], radii: [0.23, 0.17, 0.22] }),
    parts: [...legs(0.3, 1.0, 0.38, 0.42, DARK, 0.5), part("box", [1.0, 0.95, 0.65], [0, 1.55, 0], MID),
      part("box", [0.42, 0.3, 0.4], [0, 2.2, 0.06], LIGHT),
      { ...part("box", [0.14, 1.3, 0.85], [-0.7, 1.45, 0.4], DARK), strike: [-.7, 1.45, 0, .1, .81, 0] },
      ...[-0.07, 0.07].flatMap(dy => [part("cylinder", [0.04, 0.04, 0.85], [0.6, 1.5 + dy, 0.75], DARK, [PI2, 0, 0])])],
  },
  // Tracked box with a turret and a rear door.
  carrier: {
    height: 1.75, radius: 1.3, eye: eye(1.75), volume: { center: [0, 0.85, 0], radii: [1.0, 0.85, 1.65] }, fixedWeapons: gun(0, 1.4, 2.1), turret: [0, 0.2],
    parts: [...[-1, 1].map(side => part("box", [0.42, 0.6, 3.3], [side * 1.0, 0.3, 0], DARK)),
      part("box", [1.8, 0.8, 3.1], [0, 0.82, 0], MID), part("box", [1.4, 0.6, 0.06], [0, 0.85, -1.58], LIGHT),
      { ...part("cylinder", [0.5, 0.5, 0.35], [0, 1.4, 0.2], LIGHT), turret: true },
      { ...part("cylinder", [0.1, 0.1, 1.6], [0, 1.42, 1.25], DARK, [PI2, 0, 0]), turret: true }],
  },
  // Huge tracked walker: arms with tubes, a block cockpit.
  colossus: {
    height: 5.2, radius: 2.2, eye: eye(5.2), volume: { center: [0, 2.4, 0], radii: [2.0, 2.4, 1.9] }, fixedWeapons: gun(1.7, 3.0, 2.4),
    parts: [...[-1, 1].map(side => part("box", [0.9, 1.0, 3.8], [side * 1.7, 0.5, 0], DARK)),
      part("box", [2.6, 1.0, 3.0], [0, 1.2, 0], MID), part("box", [2.4, 2.0, 2.0], [0, 2.7, 0], MID),
      part("box", [1.2, 0.8, 1.0], [0, 4.1, 0.25], LIGHT),
      part("cylinder", [0.3, 0.3, 2.3], [1.7, 3.0, 1.2], DARK, [PI2, 0, 0]), part("cylinder", [0.3, 0.3, 2.3], [-1.7, 3.0, 1.2], DARK, [PI2, 0, 0])],
  },
};

// The shoulder game's R41 uses the same painted carrier. Dimensions below
// are in the skin's metres, measured from the track soles. On bare terrain
// the simulation origin sits FLOOR_LIFT above them.
const ring = [0, -.833], scale = 1.08, size = n => n * scale;
const hinge = [0, 1.4, .234];
const suspension = {
  offset: .511, wheels: Array.from({ length: 12 }, (_, i) => -1.408 + i*.231),
  compression: .094, droop: .10, response: .058,
};
const point = ([x, y, z]) => [size(x), size(y) - FLOOR_LIFT, size(z)];
const carrier = MACHINE_GREY.carrier, turret = ring.map(size);
export const R41_CHASSIS = { w: size(1.548), d: size(3.814), offset: size(-.045), height: size(.99) };
// Shared by the sloped casting and the projectile volumes. +v goes up
// the rear wall, +depth out of it. z in the skin is relative to the hull.
const slope = Math.atan(.29/.584), ventX = -.202;
const grille = (u, v, depth) => [ventX+u, 1.36+v*Math.cos(slope)+depth*Math.sin(slope),
  -1.74+v*Math.sin(slope)-depth*Math.cos(slope)];
export const R41_BODY = {
  modelScale: scale, radius: size(carrier.radius), height: size(carrier.height),
  eyeHeight: size(carrier.eye) - FLOOR_LIFT, aimHeight: size(.85) - FLOOR_LIFT, turret,
  gunHinge: hinge.map(size),
  trackBed: { ...suspension, offset: size(suspension.offset), wheels: suspension.wheels.map(size),
    compression: size(suspension.compression), droop: size(suspension.droop) },
  fixedWeapons: carrier.fixedWeapons.map(({ muzzle }) => ({ muzzle: point(muzzle), breech: point(hinge) })),
  // The hull, thin nose plate and both skirts use the existing ellipsoids.
  // Only the upper armour swings with the gun. The barrel stays clear.
  hitVolumes: [
    ...[[-1.37, .53, .46, .582], [-.045, .5, .49, 1.65], [1.06, .49, .49, .802],
      [1.848, .54, .099, .014]].map(([z, y, ry, rz]) =>
      ({ anchor: "root", center: point([0, y, z]), radii: [R41_CHASSIS.w / 2, size(ry), size(rz)] })),
    ...[-1, 1].flatMap(side => [
      [.665, .625, -.895, .14, .36, 1.057], [.665, .625, .8, .14, .36, 1.062],
      [.475, .49, -1.79, .32, .28, .162], [.475, .5, 1.73, .32, .227, .132],
    ].map(([x, y, z, rx, ry, rz]) => ({ anchor: "root", center: point([side*x, y, z]), radii: [rx, ry, rz].map(size) }))),
    ...[[-.645, .27], [-.26, .61], [.19, .615], [.653, .307]].map(([z, rz]) =>
      ({ anchor: "root", turret, part: "turret", center: point([0, 1.35, z]), radii: [.727, .349, rz].map(size) })),
    ...[-.123, 0, .123].map(v => {
      const [x,y,z] = grille(0,v,.074);
      return { anchor: "root", turret, part: "exhaust",
        center: point([x,y,z-ring[1]]), radii: [.382,.105,.076].map(size) };
    }),
  ],
};

// R41 equipment colours from docs/level-design/tps-field-reference.md §9.
const iron = "#222222", track = "#30313a", tread = "#49585a", rim = "#717e77";
const hull = "#4d4d4d", edge = "#a6a6a6", cast = "#616161", shade = "#373636", shadow = "#1f1f1f";
const shell = "#5f5f5f", tail = "#b85e62", optic = "#ff5ae6", rubber = "#313131";
const violet = "#a34bbb", white = "#f8f5f5", field = "#e351ce";

// Kubinka Maus silhouette, +z forward. Adapted marking positions as above.
// Running gear from ELF 3, 10 and 35. View only.
// The bodies above supply the gun and hit tests for each game.
function trackedCarrier(finishes) {
  const parts = [];
  const paint = (at, size, color, rot) => parts.push(part("plane", size, at, color, rot));
  const plate = (at, size, color, rot) => parts.push(part("box", size, at, color, rot));
  const drum = (at, size, color, rot) => parts.push(part("cylinder", size, at, color, rot));
  const section = (at, points, width, color, taper = 0) => parts.push(part("profile", [points,width,taper], at, color));
  // The museum hull is 9.034 by 3.670, exclusive of the gun. The profile
  // bevel adds 5 mm on each face, giving this skin 3.814 by 1.548 (2.46:1).
  const bow = [[-1.947,.417],[-1.718,.985],[1.135,.985],[1.828,.634],
    [1.857,.447],[1.466,.301],[-1.861,.301]];
  // The return path from the last contact behind to the first in front.
  // The road wheels fill in the lower run as they move with the terrain.
  const belt = [[-1.517,.047],[-1.795,.208],[-1.825,.272],[-1.814,.371],
    [-1.641,.509],[1.506,.509],[1.702,.431],[1.733,.372],[1.708,.307],[1.292,.047]];
  section([0,0,0],bow,1.437,hull);
  section([0,0,0],[[-1.91,.369],[-1.642,.708],[1.779,.619],[1.833,.457],[1.383,.17],[-1.506,.17]],.592,shade);
  // Recognition band across the glacis, turning down each forward skirt.
  // The strokes share the armour's baked surface and move with the hull.
  const slope = Math.atan(.351/.693);
  for (const [z, width, color] of [[1.168,.034,white],[1.228,.086,violet],[1.288,.034,white]]) {
    const y = .985 - (z-1.135)*Math.tan(slope);
    paint([0,y+.01,z],[1.414,width/Math.cos(slope)],color,[slope-PI2,0,0]);
    const top = y - width*.5*Math.tan(slope);
    for (const s of [-1,1]) paint([s*.778,(top+.305)/2,z],[width,top-.305],color,[0,s*PI2,0]);
  }
  const hub = (x,r,length,color) => part("cylinder", [r,r,length], [x,0,0], color, [0,0,PI2]);
  const tracks = {
    ...suspension, path: belt, links: 54, wheelY: .193, radius: .114,
    // One visible row per side. Its centre and three holes rotate as a unit.
    wheel: [hub(.014,.114,.414,iron),hub(.222,.094,.025,tread),hub(.236,.047,.024,rim),
      ...Array.from({length:3}, (_,i) => {
        const a = i*2*Math.PI/3;
        return part("box",[.012,.024,.041],[.232,.069*Math.cos(a),.069*Math.sin(a)],shadow,[a,0,0]);
      })],
    // Unit length in z. Positive y points outwards on both runs.
    shoe: [part("box",[.438,.062,1.004],[0,-.002,0],rubber),
      part("box",[.457,.029,.68],[0,.032,0],tread)],
  };
  for (const s of [-1,1]) {
    const x = s*tracks.offset;
    section([s*.751,0,0],bow,.036,hull);
    // Keep the belly above full bump. Only the road wheels change height.
    section([x,0,0],[[-1.72,.32],[-1.62,.47],[1.55,.47],[1.60,.36],[1.26,.239],[-1.50,.239]],.372,track);
    for (const [z,y,r] of [[-1.652,.30,.13],[1.536,.361,.105]]) {
      drum([x,y,z],[r,r,.415],iron,[0,0,PI2]);
      drum([s*.722,y,z],[r*.7,r*.7,.023],tread,[0,0,PI2]);
    }
    // Grilles either side of the driver's lid. The open deck between
    // the curved turret front and the glacis is deliberate.
    plate([x,.989,.624],[.331,.021,.853],iron);
    for (let i=0;i<10;i++) plate([x,1.006,.24+i*.085],[.332,.024,.036],shade);
    plate([s*.728,.994,-.29],[.043,.018,2.79],edge);
    plate([s*.727,.822,1.461],[.043,.027,.762],edge,[.469,0,0]);
    for (const z of [-1.708,1.479]) drum([s*.774,.45,z],[.047,.047,.022],shadow,[0,0,PI2]);
    for (const z of [-1.562,1.059]) drum([s*.774,.869,z],[.021,.021,.021],shade,[0,0,PI2]);
    for (const z of [-1.906,1.841]) {
      plate([s*.414,.527,z],[.049,.18,.071],shade,[z>0 ? -.16 : .384,0,0]);
      drum([s*.414,.531,z],[.037,.037,.106],cast,[0,0,PI2]);
    }
    drum([s*.603,.813,-1.794],[.045,.045,.055],shade,[PI2,0,0]);
    // The container reference's folded lips and clasps. Set into the
    // skirt so the wheels can still travel below.
    for (const z of [-1.23,-.54,.15,.84]) {
      plate([s*.775,.733,z],[.008,.49,.037],iron);
      plate([s*.781,.743,z+.021],[.016,.437,.018],cast);
      plate([s*.787,.926,z],[.024,.063,.118],cast);
      plate([s*.787,.556,z],[.024,.038,.076],shade);
    }
    plate([s*.777,.508,-.19],[.024,.052,2.67],violet);
    plate([s*.776,.474,-.19],[.021,.018,2.67],cast);
    plate([s*.779,.727,-.901],[.017,.235,.41],shade);
    for (let i=0;i<3;i++) plate([s*.796,.668+i*.06,-.901],[.024,.028,.327],iron,[0,0,-s*.35]);
    // Headlamp and raised rim on the slope.
    plate([s*.546,.891,1.361],[.224,.095,.085],shade,[.469,0,0]);
    plate([s*.546,.897,1.408],[.168,.034,.018],optic,[.469,0,0]);
    plate([s*.506,.768,-1.835],[.246,.068,.032],iron,[.383,0,0]);
    plate([s*.506,.768,-1.855],[.166,.026,.014],tail,[.383,0,0]);
  }
  // Keep the original 3:2 insignia between the lamps, on the R41 field.
  const flag = { size: [.39,.26], at: [0,.829,1.49], rot: [slope-PI2,0,0], stencil: .91 };
  plate([0,.816,1.484],[...flag.size,.019],field,flag.rot);
  drum([0,.998,.817],[.166,.173,.03],shade);
  drum([0,1.017,.817],[.132,.146,.019],hull);
  plate([0,1.044,.894],[.148,.052,.051,.012],iron);
  parts.push(part("torus",[.071,.019],[0,.492,1.893],shade,[PI2,0,0]));
  drum([0,.48,1.825],[.082,.103,.105],shadow,[PI2,0,0]);
  // Aft turret, sloping roof cheeks and one continuously curved front.
  const bearing = ring;
  drum([bearing[0],1.008,bearing[1]],[.561,.581,.049],iron);
  const axle = parts.length;
  const turret = [[-1.878,0],[-1.879,.046],[-1.589,.63],[-1.548,.642],
    [-.169,.642],[-.068,.623],[.026,.565],[.091,.473],[.126,.363],
    [.125,.232],[.099,.113],[.044,.024],[0,0]];
  const taper = .238, tilt = Math.atan(taper);
  section([0,1.035,0],turret,1.45,shell,taper);
  section([0,1.032,0],[[-1.878,0],[-1.868,.043],[.063,.043],[.008,0]],1.452,violet,taper);
  const number41 = stroke => {
    stroke(-.195,.075,.069,.248,-.59);
    stroke(-.139,-.047,.296,.065);
    stroke(-.076,-.041,.071,.292);
    stroke(.137,-.004,.074,.364);
    stroke(.081,.127,.062,.118,-.94);
    stroke(.137,-.154,.219,.064);
  };
  // Carry the violet band over the roof, behind the hatch covers.
  paint([0,1.686,-1.391],[1.145,.236],violet,[-PI2,0,0]);
  for (const s of [-1,1]) {
    // +u is the viewer's right on either cheek. Keep 41 legible as the
    // turret turns, 4 mm clear of the sloping side, including its bevel.
    const cheek = (z,y,w,h,color,angle=0) => paint(
      [s*(.734-taper*(y-1.035)),y,z], [w,h],color,[s*angle,s*PI2,s*tilt,"ZXY"]);
    cheek(-1.391,1.378,.236,.594/Math.cos(tilt),violet);
    number41((u,v,w,h,a) => cheek(-.776-s*u,1.38+v*Math.cos(tilt),w,h,white,a));
  }
  // Smaller repeat beside the rear access plug.
  const rear = slope, k = .61;
  number41((u,v,w,h,a=0) => paint([.354-k*u,1.38+k*v*Math.cos(rear),-1.741+k*v*Math.sin(rear)],
    [k*w,k*h],white,[rear,Math.PI,a]));
  // At zero yaw the tube ends at the original socket in local coordinates.
  const mantlet = parts.length;
  section([-.092,1.4,0],[[.02,-.158],[.148,-.151],[.205,-.111],[.235,-.063],
    [.238,.062],[.21,.111],[.154,.147],[.026,.151]],.519,shade);
  drum([0,1.4,.234],[.114,.133,.151],hull,[PI2,0,0]);
  drum([0,1.4,.409],[.082,.102,.23],shade,[PI2,0,0]);
  drum([0,1.4,.926],[.063,.082,.821],hull,[PI2,0,0]);
  drum([0,1.4,1.716],[.053,.063,.764],shade,[PI2,0,0]);
  drum([0,1.4,1.35],[.077,.077,.096],violet,[PI2,0,0]);
  drum([0,1.4,2.042],[.061,.067,.106],cast,[PI2,0,0]);
  drum([0,1.4,2.097],[.039,.039,.006],iron,[PI2,0,0]);
  drum([-.227,1.4,.269],[.067,.071,.123],hull,[PI2,0,0]);
  drum([-.227,1.4,.589],[.034,.041,.539],hull,[PI2,0,0]);
  drum([-.227,1.4,.858],[.024,.024,.006],iron,[PI2,0,0]);
  for(const x of [-.292,-.168,.129]) for(const y of [1.316,1.483])
    drum([x,y,.21],[.024,.025,.044],cast,[PI2,0,0]);
  for (let i = mantlet; i < parts.length; i++) parts[i].barrel = true;
  for(const s of [-1,1]) {
    drum([s*.288,1.678,-1.064],[.158,.167,.014],shade);
    drum([s*.288,1.687,-1.064],[.136,.147,.012],cast);
    plate([s*.288,1.714,-1.022],[.104,.052,.061],shade);
    // Recessed sensors afford a front cue without signalling a new hitbox.
    plate([s*.446,1.415,.134],[.201,.116,.049],rubber);
    plate([s*.446,1.435,.16],[.157,.043,.01],hull);
    plate([s*.446,1.452,.165],[.119,.012,.004],optic);
  }
  // A discoloured mounting flange, exposed bolts and a recessed hot core
  // behind the two banks of louvres. Retain the small number on the right.
  const r = [slope,0,0];
  plate(grille(0,0,.027),[.789,.495,.082,.036],shade,r);
  plate(grille(0,0,.065),[.761,.467,.035,.016],"#955340",r);
  plate(grille(0,0,.083),[.692,.411,.024],shadow,r);
  for (let i=-2; i<=2; i++) {
    const h=i*.076;
    plate(grille(0,h,.096),[.658,.053,.015],Math.abs(i)<2 ? "#ffae47" : "#fa5528",r);
    plate(grille(0,h-.012,.105),[.622,.027,.006],i ? "#ffc152" : "#fff1a5",r);
    plate(grille(0,h+.032,.116),[.689,.016,.051],i===2 ? rim : iron,[slope+.32,0,0]);
  }
  for (const side of [-1,1]) {
    plate(grille(side*.341,0,.114),[.027,.41,.069],cast,r);
    for (const v of [-.189,.189]) drum(grille(side*.368,v,.091),[.012,.016,.025],edge,[-PI2+slope,0,0]);
  }
  plate(grille(0,0,.123),[.029,.426,.073],iron,r);
  for(let i = axle; i < parts.length; i++) parts[i].turret = true;
  // The hull settles on its suspension. The broken turret slips sideways
  // on the ring, leaving one cheek low and the gun resting on the deck.
  const wreck = { ring: 1.008, shift: -.13, roll: .245, pitch: .145, drop: .045, settle: .045 };
  return { ink: iron, parts, tracks, turret: bearing, hinge, finishes, flag, wreck };
}

// Use the existing hips, head target and blade mounts for both cutter sizes.
// Each blade, gear housing and arm share a single shoulder pivot.
function cutter(model, finishes, fall) {
  const [left, right, chest, , ...saws] = model.parts;
  const [w,h,d] = chest.size, [,cy,cz] = chest.at;
  const { center: [,y,z], radii: [rx,ry,rz] } = model.drawn[1];
  const heel = -.63*left.size[2], toe = .99*left.size[2];
  const parts = [left,right].map(leg => {
    const [a,b,c] = leg.size;
    const boot = [[heel,0],[-.57*c,.46*b],[-.71*c,.69*b],[-.48*c,b],
      [.47*c,b],[.62*c,.63*b],[.44*c,.39*b],[1.04*c,.22*b],[toe,0]];
    return { ...part("profile", [boot,a,0,0], [leg.at[0],0,0], track), swing: leg.swing };
  });
  const plate = (at, size, color, rot) => parts.push(part("box",size,at,color,rot));
  const casing = [[-.34,-.5],[-.51,-.25],[-.47,.46],[.32,.5],[.52,.24],[.45,-.22],[.32,-.5]];
  parts.push(part("profile",[casing.map(([u,v])=>[d*u,h*v]),w,-.075,0],chest.at,hull,chest.rot));
  plate([0,cy-.46*h,cz-.1*d], [.88*w,.36*h,.82*d], rubber);
  plate([0,cy+.24*h,cz-.51*d], [.72*w,.72*h,.48*d], shade);
  plate([0,cy+.47*h,cz-.69*d], [.75*w,.16*h,.21*d], violet,[.18,0,0]);
  for (const a of [0,.14,.28]) plate([0,cy+a*h,cz-.76*d], [.49*w,.061*h,.08*d], shadow);
  plate([0,cy+.05*h,cz+.48*d], [.54*w,.53*h,.23*d], iron);
  for (const s of [-1,1]) {
    plate([s*.26*w,cy+.18*h,cz+.48*d], [.47*w,.23*h,.27*d], white,[0,0,s*.46]);
    plate([s*.37*w,cy-.14*h,cz+.39*d], [.19*w,.35*h,.28*d], violet);
  }
  plate([0,cy-.06*h,cz+.61*d], [.25*w,.074*h,.036*d], field);
  plate([0,y-.87*ry,z-.51*rz], [1.5*rx,1.52*ry,1.18*rz], iron);
  plate([0,y,z], [2.08*rx,1.86*ry,1.84*rz,.56*ry], white);
  plate([0,y,z+.74*rz], [1.97*rx,1.03*ry,.52*rz,.23*ry], shadow);
  for (const s of [-1,1]) plate([s*.43*rx,y,z+rz], [.55*rx,.23*ry,.05*rz],optic,[0,0,s*.25]);
  const arms = [];
  for (const {at:[mount,ay,az],size:[r,,b]} of saws) {
    // The lower pair runs outboard of the upper pair on longer axles.
    const s = Math.sign(mount), top = ay === saws[0].at[1];
    const x = mount + (top ? 0 : s*b*1.7), first = parts.length;
    if (top) arms.push({ side:s, pivot:[mount*.65,ay,0] });
    const teeth = Array.from({length:20}, (_,i) => {
      const a = (i + (i%2)*.6)*Math.PI/10, radius = i%2 ? .78*r : r;
      return [radius*Math.cos(a),radius*Math.sin(a)];
    });
    // Toe the cutters in to expose the edge head-on.
    const yaw = -.39*s, rot = [0,yaw,PI2], c = Math.cos(yaw), q = Math.sin(yaw);
    parts.push(part("profile",[teeth,b*.59,0,0],[x,ay,az],edge,[0,yaw,0]));
    parts.push(part("cylinder",[r*.57,r*.57,b],[x,ay,az],shade,rot));
    parts.push(part("cylinder",[r*.32,r*.32,b*1.32],[x,ay,az],violet,rot));
    plate([x+s*b*.7*c,ay,az-s*b*.7*q], [b*.25,.27*r,.27*r],white,[.78,yaw,0,"YXZ"]);
    plate([mount-s*b,ay,.5*az], [b, .42*r,az+.05],iron);
    if (!top) plate([(mount-s*b+x)*.5,ay,az], [b*2.7,.16*r,.16*r],iron);
    plate([mount*.65,ay,0], [Math.abs(mount)*.69,.6*r,.64*r],shell);
    if (top) {
      const lip = [[-.91,.52],[-.32,1.01],[.33,1.01],[.73,.76],[.32,.68],[-.54,.19]];
      parts.push(part("profile",[lip.map(([u,v])=>[r*u,r*v]),b*1.86,0,0],[x,ay,az],violet,[0,yaw,0]));
      plate([x+q*.18*r,ay+r*1.02,az+c*.18*r], [b*1.9,b*.16,r*.14], white,[0,yaw,0]);
    }
    for (let j = first; j < parts.length; j++) parts[j].arm = s;
  }
  return { parts, arms, ink: iron, finishes, fall: { ...fall, heel, toe } };
}

// Neither worker needs the painted parts. Keep the model property reads
// and material lookup together so the bundler can drop the whole assembly.
function machineSkins() {
  const finishes = { [hull]: "cast", [shade]: "blued", [cast]: "steel", [iron]: "iron",
    [track]: "iron", [tread]: "blued", [rim]: "cast", [edge]: "steel",
    [optic]: "glass", [rubber]: "rubber", [shadow]: "trim", [tail]: "glass" };
  return {
    carrier: trackedCarrier(finishes),
    // Rest angles (radians) put the casing and single or stacked axles on
    // the ground together. Drop is a fraction of the leg length.
    sawer: cutter(MACHINE_GREY.sawer, finishes, {
      rate: 1,
      front: { pitch: 1.45, drop: .35, knee: 1.28, fold: 1.25, spread: .5 },
      back: { pitch: -1.7, drop: .35, knee: 1.16, fold: 1.4, spread: .6 },
    }),
    shredder: cutter(MACHINE_GREY.shredder, finishes, {
      rate: .91,
      front: { pitch: 1.8, drop: .4, knee: 1.424, fold: 1.25, spread: 1.36 },
      back: { pitch: -1.7, drop: .35, knee: 1.187, fold: .56, spread: .6 },
    }),
  };
}
export const MACHINE_SKINS = /* @__PURE__ */ machineSkins();
