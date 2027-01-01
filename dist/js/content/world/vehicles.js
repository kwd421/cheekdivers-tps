// Vehicles: a model prop with `vehicle` (content/world/model-props.js) gets
// the same rules (rules/game/vehicle-*.js) and the same rig on screen
// (view/world/vehicle-rig.js), whoever moves it: the player driving, or an
// enemy pattern's hazard (content/ai/patterns.js) running it along a lane.
// Model frame: metres, origin on the ground at the middle, front +z, the
// driver's side +x. Node names are the GLB's (tools/props/vehicle_split.py).
//
//   w, d, height   the body box: inertia, driving footprint, ram reach
//   hulls          optional physical surface, convex panels in local metres
//   drivable       F gets in (else it only rolls when something moves it)
//   mass           kg: its body in physics (rules/game/vehicle-body.js: the
//                  numbers below are what it must do, the physics how)
//   speed, reverse top speeds m/s; accel, brake m/s²
//   gears          accel share in each forward gear; shift: s with no drive
//                  while the box changes gear
//   arcade         road, braking and powered slide tuning
//   handbrake      m/s² (Space); slide: not read on Jolt (the rear locks
//                  and the tyres slide as they will)
//   sit            { slope deg, bumps m, points, floor m }: ground a call may
//                  land it on (rules/combat/support-cover.js SIT; optional)
//   upright        { after s, tipped rad, rate rad/s, lift m/s }:
//                  stuck on its side that long, it rolls itself back onto
//                  its wheels (rules/game/vehicle-drive.js UPRIGHT; optional)
//   steer          { max (rad at the front wheels), rate (rad/s), fall (m/s
//                  past which the lock shrinks as 1/speed), turn: rad/s the
//                  body itself turns at full lock instead of its wheels (a
//                  creature: in place too; no fall) }
//   body           the node that shakes on the starter and on impact
//   wheels         [{ node, at: [x, y, z] hub, radius, steer }]; one with no
//                  node is not drawn (it only carries the body in physics)
//   spokes         how many times its rim's pattern repeats round (holes,
//                  lugs): the drawn wheel never turns more than a share of
//                  that a frame, so it never seems to stand still or turn
//                  back (view/world/vehicle-rig.js SPOKE_STEP; none: no cap)
//   doors          [{ node, open (rad about y), seconds, exitZ (m along the nose) }] (the first is the driver's);
//                  the GLB has the frame and a dark cabin behind it
//   seats          [driver, ...passengers] in third person. Local metres:
//                  at is the occupant's feet, entry the boarding marker.
//                  door is a doors index. An open bed needs no door.
//                  steering names the model's wheel with driver and grip sockets.
//   lamps          { head: [[x, y, z]], tail: [[x, y, z]], beam: the head lamps'
//                  light from each lamp { length m, spread rad each side,
//                  peak m ahead where it settles on the ground, strength } }
//   start          s of the starter turning the engine (the body shakes)
//   hp             bullets (and crashes) take it; at 0 it is broken
//   vision         { range m, angle degrees (whole cone), feather: [m, cosine] }
//                  while occupied, independent of lamps/engine
//   blast          grenade explosion { radius m, damage, height m above ground } on breaking once
//   ram            { from: m/s, damage: per m/s over it, tier } on a character it runs into;
//                  tier: armour it pierces (Helldivers 2's scale, rules/combat/damage.js;
//                  none: the rules' default, which bounced off leaders: user 2026-12-19)
//   runOver        { from: closing m/s, down: s } above this speed the
//                  moving body throws a character, then they lie down s
//   crash          { from: m/s, damage: hp per m/s of impact } into walls
//   horn           { radius: m enemies hear it }; engine: radius m while it runs
//   sounds         its set in content/audio/vehicle-sounds.js VEHICLE_SOUNDS
//   prompt         its text keys at the wheel: <prompt>.hp, <prompt>.broken (content/base-pack.js)
// One with legs instead of wheels, ridden in view (each optional):
//   gait           [{ clip, from: m/s it takes over, stride: m/s the clip
//                  covers at rate 1 as drawn }] the GLB's clips by speed; a
//                  clip with a stride plays at speed / stride (no sliding feet)
//   rider          { socket: the GLB node her hips sit on, pose: her pose
//                  there, hip: m from her feet to her hips in it } she is
//                  seen riding (else hidden inside)
//   saddle         { morph, nodes } the GLB's morph at 1 and nodes shown
//                  while someone rides it, else 0 and hidden
// No gears: one ratio, no shifts.
// One with a gun on it:
//   sentry         a sentry riding it, as a call's (content/calls.js cover.sentry;
//                  rules/combat/support-sentries.js): its fields there, `at` in
//                  the vehicle's frame, its model `look` (view/combat/support-
//                  deployable-models.js) standing on `floor` m.
//
// trial: every value marked so is invented (Duckov has no cars).
const HULL_BLAST = { radius: 6.5, weight: 1, damage: 120, height: 1, look: "wreck", muffin: false };
// Holding Space with steer engages a slide, otherwise it brakes.
const ROAD = { front: 2.4, rear: 2.5 };
export const DRIFT_FROM = 5.5; // m/s, about 20 km/h
const ARCADE = { engage: .1, reverseDelay: .3, shift: .14, fall: 9, response: 18, driftFrom: DRIFT_FROM,
  slideAngle: .60, yawLimit: 2.3, driftRelease: .65, road: ROAD, stop: { ...ROAD, brake: 1.5, longitudinal: 2.2 },
  drift: { front: 2, rear: .73 } };
// Each row is [z, y, half-width] across the closed GLB, in metres.
const section = (...rows) => rows.flatMap(([z, y, w]) => [-w, y, z, w, y, z]);
const panel = (x, w, rear, front, base, top) =>
  section([rear, base, w], [front, base, w], [rear, top, w], [front, top, w])
    .map((n, i) => i % 3 ? n : n + x);
const PORTER_CAB = [
  { role: "driver", at: [0, 0, 0], entry: [.88, 1.15, 1.42], door: 0, steering: "steering" },
  { role: "window", at: [-1.09, .45, 1.42], entry: [-.88, 1.15, 1.42], door: 1 },
];
export const VEHICLES = {
  // 1세대 그랜저 (1986-1992). Real: 4,865 × 1,725 × 1,430 mm, wheelbase
  // 2,690 mm, 195/70 R14 tyres (Ø 0.63 m) (auto-data.net, "Hyundai Grandeur I (L)
  // 2.0i automatic"; tirewheelguide.com "1986 Hyundai Grandeur"). The box,
  // hubs and lamps below are measured on the GLB, which is drawn at the
  // real length: body sides ±0.86 m (mirrors 0.94), hubs ±1.335 m (2.67 m),
  // tyres Ø 0.67-0.68 m.
  grandeur: {
    w: 1.74, d: 4.86, height: 1.45, drivable: true, body: "grandeur_body",
    hulls: [
      section([-2.43,.3,.87], [2.43,.3,.87], [-2.43,.62,.85], [-2.2,.98,.82],
        [-1.6,1.04,.77], [1.1,1.02,.78], [2.22,.91,.82], [2.43,.61,.85]),
      section([-1.62,1,.73], [1.14,1,.73], [-1.1,1.44,.54], [0,1.47,.54], [.4,1.45,.54]),
    ],
    mass: 1400, // the prototype's (a 2.0 L saloon of the time, trial)
    speed: 41.6, reverse: 5, accel: 9.1, brake: 14, // trial (2026-11-12; speed, accel ×1.3 user 2026-11-14; speed ×2 2026-12-19)
    gears: [1, 0.75, 0.55, 0.4], shift: 0.45, // trial
    arcade: ARCADE, handbrake: 9, slide: 1.8, // trial
    steer: { max: 0.6, rate: 2.2, fall: 5 }, // trial
    spokes: 5, // its rim's five lugs
    wheels: [
      { node: "wheel_fl", at: [0.75, 0.345, 1.335], radius: 0.34, steer: true },
      { node: "wheel_fr", at: [-0.75, 0.345, 1.335], radius: 0.34, steer: true },
      { node: "wheel_rl", at: [0.75, 0.335, -1.34], radius: 0.335 },
      { node: "wheel_rr", at: [-0.75, 0.335, -1.34], radius: 0.335 },
    ],
    // At x=1.47 m the door sweeps across z=0. Step behind its trailing edge.
    doors: [
      { node: "door_l", open: -1, seconds: .35, exitZ: -.1 },
      { node: "door_r", open: 1, seconds: .35, exitZ: -.1 },
      { node: "door_rl", open: -1, seconds: .35, exitZ: -1.1 },
      { node: "door_rr", open: 1, seconds: .35, exitZ: -1.1 },
    ],
    seats: [
      { role: "driver", at: [0, 0, 0], entry: [.87, .94, .26], door: 0, steering: "steering" },
      { role: "window", at: [-1.09, .16, .16], entry: [-.87, .94, .26], door: 1 },
      { role: "window", at: [1.09, .16, -.69], entry: [.87, .94, -.76], door: 2 },
      { role: "window", at: [-1.09, .16, -.69], entry: [-.87, .94, -.76], door: 3 },
    ],
    lamps: { head: [[0.58, 0.73, 2.29], [-0.58, 0.73, 2.29]], tail: [[0.6, 0.8, -2.36], [-0.6, 0.8, -2.36]],
      beam: { length: 10, spread: Math.PI / 6, peak: 4, strength: 0.3 } }, // trial
    start: 0.7, // the starter and catch in sfx/car-start.mp3 (cut to match, user 2026-11-14)
    hp: 800,
    vision: { range: 10, angle: 60, feather: [0.5, 0.025] }, // trial (user 2026-11-14)
    blast: HULL_BLAST,
    ram: { from: 4, damage: 3, tier: 4 }, // trial
    runOver: { from: 4, down: 0.5 }, // trial (down: the boss car's, user 2026-11-14)
    crash: { from: 5, damage: 4 }, // trial
    horn: { radius: 30 }, engine: 12, // trial
    sounds: "car", prompt: "vehicle",
  },
  // 포터2 슈퍼캡 (the feed truck). Real: 5,170 × 1,740 mm, wheelbase
  // 2,640 mm, tyres 195/70 R15 front (Ø 0.65 m), 145 R13 twin rear (Ø 0.57 m)
  // (carnoon.co.kr 포터2 제원). The GLB's hubs sit 2.9 m apart (its own
  // proportions); the rig follows the GLB.
  porter2: {
    w: 1.76, d: 5.15, height: 1.9, drivable: true, body: "porter2_body",
    hulls: [
      section([.36,.3,.87], [2.575,.3,.87], [.36,1.54,.77], [.4,1.88,.62],
        [.8,1.89,.62], [1.5,1.83,.62], [1.7,1.77,.62], [2,1.52,.73],
        [2.4,1.06,.81], [2.575,.69,.84]),
      panel(0,.88,-2.575,.36,.30,.72), // bed, sides and tailgate
      ...[-.84,.84].map(x => panel(x,.04,-2.54,.36,.72,1.10)),
      panel(0,.88,-2.575,-2.53,.72,1.10), panel(0,.81,.31,.36,.72,1.10),
    ],
    mass: 1900, // empty about 1,700 (trial: laden a little)
    // From the Grandeur's, made a laden diesel truck's: slower, heavier
    // to start and stop, a wider turn.
    speed: 33.8, reverse: 4, accel: 7.15, brake: 12, // trial (speed, accel ×1.3 user 2026-11-14; speed ×2 2026-12-19)
    gears: [1, 0.75, 0.55, 0.4], shift: 0.55, // trial
    arcade: ARCADE, handbrake: 8, slide: 1.4, // trial
    steer: { max: 0.55, rate: 2, fall: 4.5 }, // trial
    spokes: 6, // its rim's six holes
    wheels: [
      { node: "wheel_fl", at: [0.715, 0.315, 1.555], radius: 0.315, steer: true },
      { node: "wheel_fr", at: [-0.715, 0.315, 1.555], radius: 0.315, steer: true },
      { node: "wheel_rl", at: [0.7, 0.29, -1.35], radius: 0.29 },
      { node: "wheel_rr", at: [-0.7, 0.29, -1.35], radius: 0.29 },
    ],
    doors: [{ node: "door_l", open: -1, seconds: .35, exitZ: .8 }, { node: "door_r", open: 1, seconds: .35, exitZ: .8 }],
    seats: [
      ...PORTER_CAB,
      // Board from the sides behind the cab. The tail remains a loading
      // point even with both riders standing on the front metre of deck.
      { role: "bed", at: [.48, .7, -.24], entry: [.88, 1.05, -.10] },
      { role: "bed", at: [-.48, .7, -.24], entry: [-.88, 1.05, -.10] },
    ],
    // Measured on the GLB in Blender (2026-11-14): head lamps' lens centres
    // from an orthographic front render (lamp outlines x ±0.50-0.74, y
    // 0.73-1.07), their z by a ray cast onto the lens at that x/y; tail
    // lamps the area centroid of the red faces (palette red), z by ray cast.
    lamps: { head: [[0.62, 0.9, 2.4], [-0.62, 0.9, 2.4]], tail: [[0.61, 0.6, -2.58], [-0.61, 0.6, -2.58]],
      beam: { length: 10, spread: Math.PI / 6, peak: 4, strength: 0.3 } }, // beam: trial (the Grandeur's)
    start: 0.7, // the Grandeur's (trial)
    hp: 800,
    vision: { range: 10, angle: 60, feather: [0.5, 0.025] }, // trial (user 2026-11-14)
    blast: HULL_BLAST,
    ram: { from: 4, damage: 3.5, tier: 4 }, // trial
    runOver: { from: 4, down: 0.5 }, // trial
    crash: { from: 5, damage: 3 }, // trial
    horn: { radius: 30 }, engine: 14, // trial
    sounds: "car", prompt: "vehicle",
  },
  // Palm (Wrist_L), seat (Pilot) and gate are part of one rig. The wheel
  // contacts are under its planted feet, as for the other walking mount.
  bigwood: {
    w: 3.72, d: 2.12, height: 3.86, cameraHeight: 4.90, drivable: true, mass: 2550,
    wheels: [1, -1].flatMap(side => [.69, -.69].map(z => ({ at: [side * .85, .31, z], radius:.31 }))),
    speed: 4.15, reverse: 3, accel: 17, brake: 21, handbrake: 0,
    walker: { turn: 4.7, side: 3.4, readySpeed: .8, sideStride: 1.34, shoulder: 2.47, back: 6.1,
      gestures: [
        { id:"emoteLaugh", clip:"Grin", label:"히죽", seconds:3.6 },
        { id:"emoteSalute", clip:"Systems", label:"관절 점검", seconds:94/30 },
        { id:"emoteCheer", clip:"Knuckle", label:"섀도복싱", seconds:56/30 },
        { id:"emoteProud", clip:"Grove", label:"경계 태세", seconds:83/30 },
        { id:"emoteBird", clip:"Bird", label:"뽀큐!", seconds:67/30 },
      ] },
    sentry: { gun:"carbine", launchSound:"apple", label:"사과머신건", ammo:300, interval:60/500,
      round:{ damage:50, projectileSpeed:112, projectileLook:"apple" }, at:[0,1.45,.58], barrel:1.20,
      rest:0, elevation:{min:-38,max:42}, scatter:.55, recoil:{kick:.08,settle:.32},
      draw:32/60, linger:.42, arc:.46 },
    gait: [{ clip:"Idle" }, { clip:"Stomp", from:.12, stride:2.166 }],
    seats: [{ role:"driver", label:"빅우드", at:[0, 2.25, .08], entry:[.72, .98, 2.48], entryDepth:2.9, exit:[0, 3.57] }],
    rider: { socket:"Pilot", pose:"crouch", hip:.75, palm:"Wrist_L",
      contact:.666, scoop:.89, latch:1.94, lift:2.7, launch:.73, land:1.55, leap:2 },
    hp: 800, ram: { from:1.85, damage:5, tier:3 }, runOver: { from:2.6, down:.5 },
    crash: { from:3, damage:2 }, engine:6, sounds:"bigwood", prompt:"vehicle",
  },
  // 스피키 (트릭컬 밈), ridden as Metal Slug's camel. The GLB (Speaki_Mount,
  // README in the work folder) is 0.68 × 0.85 m, 0.861 m tall, drawn ×2
  // (content/world/model-props.js); her clips are in place, the rules move
  // her. Strides: the README's 0.1094 / 0.2042 m/s at ×1, doubled.
  speaki: {
    w: 1.3, d: 1.7, height: 1.4, drivable: true, // the drawn bounds, the veil lowered
    mass: 300, // trial
    // Wheels nobody sees under her middle (user 2026-12-18: drive her as the
    // cars on the same physics, and see how she walks); trial.
    wheels: [
      { at: [0.45, 0.2, 0.4], radius: 0.2 }, { at: [-0.45, 0.2, 0.4], radius: 0.2 },
      { at: [0.45, 0.2, -0.4], radius: 0.2 }, { at: [-0.45, 0.2, -0.4], radius: 0.2 },
    ],
    speed: 9, reverse: 1.2, accel: 6, brake: 10, // trial (speed ×2 user 2026-12-19)
    handbrake: 8, slide: 0, // trial
    steer: { max: 0.9, rate: 3, turn: 3.8 }, // trial; turn: she turns as a creature, not a car (user 2026-12-19)
    gait: [{ clip: "Idle" }, { clip: "Crawl", from: 0.1, stride: 0.2188 }, // from: trial
      { clip: "Crawl_Fast", from: 1.8, stride: 0.4084 }],
    rider: { socket: "RiderSocket", pose: "crouch", hip: 0.38 }, // hip: Butter's hips 0.5 m, 0.12 lower crouched
    saddle: { morph: "Mounted_Clearance", nodes: ["SeatPad", "SeatTrim"] },
    hp: 1000, // trial (user 2026-12-19)
    ram: { from: 2.5, damage: 2, tier: 3 }, // trial
    runOver: { from: 3, down: 0.5 }, // trial
    crash: { from: 3, damage: 3 }, // trial
    horn: { radius: 20 }, engine: 6, // trial: her voice; her crawling
    sounds: "speaki", prompt: "speaki",
  },
};
// The feed truck with a crew-served gun on its bed, called in from the air
// (content/calls.js truckDrop). The body is the
// porter's, measured on its GLB (2026-12-18, draco decoded, 0.2 m bins): bed
// floor 0.70, its sides 1.04-1.10 m; cab roof 1.88-1.93 m from z 0.4 to 1.8,
// the windscreen falling to 1.54 at z 2.0 and 1.31 at 2.4, the nose at 2.58.
// The trunnion is 1.66 m above the bed. The footboard turns with the yoke.
// The two grips (+x left, -x right) are relative to the trunnion before
// elevation. Only model.at, muzzle and eject use the original GLB frame.
// The selected base, head and gun parts of the existing sentry keep the
// candy feed, enamel and user's panel. Move the panel onto the ammo box.
// muzzle and eject (the receiver's side away from the feed): points
// on the gun, in the GLB; ejectDir: which way a spent wrapper flies, on the gun;
// round: the parts in its round's wrapper colour (the belt's candies); feed: the belt's
// pieces and its links, moved one link toward the gun each shot. Its rounds: the carbine's in this game (45, 900 m/s),
// tier 2 (light armour: whole on none, 60% on light, off medium and up).
// Every number ours (trial).
const gunnerFeet = [0, 1.29, -1.45];
// Keep the feed attached to the receiver when the box clears the right spade.
const beltFit = { scale: [1.29,1,1], move: [-.035,0,0] };
VEHICLES.porter2Turret = {
  ...VEHICLES.porter2,
  hulls: [...VEHICLES.porter2.hulls, panel(0, .10, -.89, -.67, .72, 2.49)],
  seats: [
    ...PORTER_CAB,
    { role: "gunner", at: gunnerFeet, entry: [.88, 1.15, -.78] },
    { role: "bed", at: [-.46, .7, -2.15], entry: [-.46, 1.05, -2.56], rear: true },
  ],
  sentry: { look: "gunTurret", floor: 0.7, at: [0, 2.36, -.78], barrel: 1.144, gun: "carbine", round: { tier: 2 },
    model: { id: "sentryTurret", at: [0, 1.845, 0], muzzle: [0, 1.845, 1.144], eject: [0.1, 1.84, 0.08], ejectDir: [1, 0.9, -0.35],
      grips: [[.288,-.14,-.334],[-.288,-.14,-.334]],
      pintle: { feet: gunnerFeet, steel: "Pedestal_Column", light: "Turret_Yoke", dark: "Gun_Receiver", accent: "Ammo_Box" },
      base: ["Base_Plate", "Base_Bolts", "Pedestal_Base"],
      fit: {
        Turret_Yoke: { scale: [1,1,.64] },
        Ammo_Box: { move: [-.118,0,.113] },
        Ammo_Bracket: { scale: [4,1,1], move: [-.06,0,.1] },
        Ammo_Belt_Cartridges: beltFit, Ammo_Belt_Wrappers: beltFit, Ammo_Belt_Links: beltFit,
        Symbol_Panel_Flat: { scale: [.5,.84,.8], move: [-.309,-.285,.178] },
      },
      head: ["Elevation_Pivot", "Turret_Yoke", "Symbol_Panel_Flat", "Ammo_Box", "Ammo_Bracket",
        "Ammo_Belt_Cartridges", "Ammo_Belt_Wrappers", "Ammo_Belt_Links"],
      gun: ["Gun_Receiver", "Gun_Barrel"], round: ["Ammo_Belt_Cartridges"],
      feed: { parts: ["Ammo_Belt_Cartridges", "Ammo_Belt_Wrappers", "Ammo_Belt_Links"], links: 8 } },
    interval: 60 / 600, rest: 0,
    elevation: { min: -48, max: 45 }, scatter: 0.5, recoil: { kick: 0.08, settle: 0.32 },
    clear: [{ x: [-0.9, 0.9], z: [0.35, 1.9], top: 1.93 }, { x: [-0.97, 0.97], z: [1.9, 2.1], top: 1.6 },
      { x: [-0.97, 0.97], z: [2.1, 2.6], top: 1.42 }, { x: [-0.9, 0.9], z: [-2.6, 0.35], top: 1.1 }],
    margin: 0.1 },
};
