// Weapon holds, written by the map editor's hold preview
// (tools/editor/hold-preview.js; ?edit=hold&weapon=<kind>): per weapon kind the
// body turn (rad, minus = to the holder's right), aimRaise (the share of the aim's raise it takes: 0 = held
// at the shoulder aimed or not; rules weapon-pose.js) and, on a GLB gun, the model's
// size and place, the firing hand's grip, the support hand's, the stock's end
// (long guns; the preview's stock fit) and the muzzle (metres on the held
// gun's node; the aim pose's), the elbows' sides, each hand's fit to the gun
// (hands, with wrist offset `palm`, joint bends `curl`, optional `thumb` spread
// and roll, `trigger` index travel in radians and `triggerRest` resting pad
// relative to the grip in weapon metres) and its stand / move / aim
// poses (view/actors/weapon-hold-poses.js). content/weapons.js lays these over the
// definitions; saved grips win over a GLB's Grip_R / Grip_L sockets. Edit in
// the preview and save; hand edits are kept as long as the shape stays.
export const WEAPON_HOLDS = {
  cannaCannon: {
    bodyTurn: -1.047,
    aimRaise: 1,
    scale: 1.4,
    at: [-0.11, -0.12, -0.13],
    grip: [-0.11, -0.12, -0.13],
    support: [-0.11, 0.123, 0.523],
    muzzle: [-0.11, -0.157, 1.606],
    poses: {
      stand: { at: [-0.2, 0.06, -0.25], turn: [-0.05, -0.45, 0], support: false, bodyTurn: -1.047 },
      move: { at: [-0.05, 0.12, -0.07], turn: [-0.65, -0.25, 0], support: false, bodyTurn: -1.047 },
      aim: { bodyTurn: -1.047, duck: 0.5, lean: 0.35, support: false },
    },
    hands: {
      R: { palm: [-0.014, 0.005, -0.111], aim: { fingers: [-0.592, -0.047, 0.806], palm: [0.738, -0.377, 0.562] }, thumb: { spread: -0.783, roll: -0.546 }, curl: { Thumb: [-0.089, 0.04, 0.025], Index: [0.04, 0.653, 0.137], Middle: [0.325, 0.459, 0.391], Ring: [0.46, 0.375, 0.377], Third: [0.402, 0.435, 0.336] }, trigger: [0.012, 0.065, 0.025], triggerRest: [-0.0735, 0.023, 0.05] },
    },
  },
  carbine: {
    bodyTurn: 0,
    scale: 0.756,
    at: [0.01, -0.17, -0.03],
    grip: [0.01, -0.17, -0.03],
    support: [0.01, -0.202, 0.078],
    stock: [0.01, -0.075, -0.299],
    elbows: {
      R: [-0.6, -1, -0.6],
      L: [0.2, -1, 0.1],
    },
    hands: {
      R: { palm: [-0.0217, -0.0038, -0.115], aim: { fingers: [-0.2254, -0.076, 0.9719], palm: [0.9585, -0.1529, 0.2445] }, thumb: { spread: -0.5286, roll: -0.7337 }, curl: { Thumb: [0.0772, 0.1373, 0.4114], Index: [0.3543, 0.4023, 1.105], Middle: [0.8288, 0.641, 0.6772], Ring: [0.926, 0.7717, 0.5606], Third: [0.8938, 0.681, 0.5752] }, trigger: [0.012, 0.065, 0.025], triggerRest: [-0.001, 0.0221, 0.0344] },
      L: { palm: [0.057, -0.041, -0.046], aim: { fingers: [-1.014, 0.116, 0.334], palm: [0.051, 0.998, -0.049] }, curl: { Thumb: [-0.51, 0.24, 0.22], Index: [0.79, 0.78, 0.35], Middle: [0.95, 0.84, 0.6], Third: [1.04, 1.18, 0.7], Ring: [0.99, 1.01, 0.65] } },
    },
    muzzle: [0.01, -0.087, 0.473],
    poses: {
      stand: { bodyTurn: -0.6, lean: 0.18, at: [-0.006, -0.097, 0.02], turn: [0.28, 0, 0] },
      move: { bodyTurn: -0.6, lean: 0.2, at: [-0.020, -0.110, 0.038], turn: [0.29, 0, 0] },
      aim: { bodyTurn: -0.785, lean: 0.185, duck: 0.13 },
    },
  },
  smg: {
    bodyTurn: 0,
    scale: 0.728,
    at: [-0.07, -0.04, -0.12],
    grip: [-0.07, -0.042, -0.093],
    support: [-0.07, -0.06, 0.064],
    stock: [-0.07, 0.006, -0.323],
    elbows: {
      R: [-0.6, -1, -0.3],
      L: [0.6, -1, -0.3],
    },
    muzzle: [-0.07, 0.04, 0.244],
    hands: {
      R: { palm: [-0.0159, -0.0155, -0.119], aim: { fingers: [-0.2468, -0.0806, 0.9666], palm: [0.9602, -0.0723, 0.2746] }, thumb: { spread: -0.5787, roll: -0.479 }, curl: { Thumb: [-0.0126, 0.3843, 0.429], Index: [0.2461, 0.3677, 1.105], Middle: [0.8349, 0.8289, 0.7461], Ring: [0.914, 0.8824, 0.6859], Third: [1.1609, 0.9234, 0.6826] }, trigger: [0.012, 0.065, 0.025], triggerRest: [-0.0076, 0.0128, 0.0356] },
      L: { palm: [0.051, -0.024, -0.058], aim: { fingers: [-1, 0.162, 0.572], palm: [0.173, 0.973, 0.159] }, curl: { Thumb: [-0.5, 0.28, 0.23], Index: [0.56, 0.64, 0.34], Middle: [0.77, 0.74, 0.58], Third: [1.25, 0.92, 0.53], Ring: [1.07, 0.91, 0.57] } },
    },
  },
  shotgun: {
    bodyTurn: 0,
    scale: 0.795,
    at: [-0.0462, -0.0484, -0.1044],
    grip: [-0.05, -0.043, -0.108],
    support: [-0.0462, -0.064, 0.01],
    stock: [-0.0462, -0.0015, -0.4446],
    elbows: {
      R: [-0.6, -1, -0.3],
      L: [0.4, -1, 0.3],
    },
    muzzle: [-0.0462, 0.0155, 0.4286],
    hands: {
      R: { palm: [-0.0545, 0.0022, -0.0823], aim: { fingers: [-0.0931, -0.0535, 0.9949], palm: [0.9796, -0.1707, 0.1169] }, thumb: { spread: -0.8498, roll: -0.1407 }, curl: { Thumb: [0.1306, 0.04, 0.0309], Index: [0.4174, 0.2639, 1.068], Middle: [0.4, 1.5745, 0.2], Ring: [1.3052, 0.5, 0.2], Third: [1.0056, 0.8421, 0.622] }, trigger: [0.012, 0.065, 0.025], triggerRest: [-0.0126, 0.0306, 0.0655] },
      L: { palm: [0.06, -0.043, -0.072], aim: { fingers: [-1.024, 0.032, 0.322], palm: [0.016, 0.995, 0.1] }, curl: { Thumb: [-0.53, 0.24, 0.22], Index: [0.79, 0.78, 0.35], Middle: [0.96, 0.85, 0.6], Third: [0.95, 1.13, 0.7], Ring: [0.95, 0.99, 0.65] } },
    },
  },
  marksman: {
    bodyTurn: 0,
    scale: 0.898,
    at: [-0.0677, -0.0275, -0.0998],
    grip: [-0.07, -0.015, -0.115],
    support: [-0.0677, -0.0168, -0.002],
    stock: [-0.0677, 0.0297, -0.459],
    elbows: {
      R: [-1, 0, -0.4],
      L: [1, -0.4, 0],
    },
    muzzle: [-0.0677, 0.071, 0.5827],
    hands: {
      R: { palm: [-0.0638, 0.0129, -0.0821], aim: { fingers: [0.0425, -0.1932, 0.9812], palm: [0.9743, -0.2246, -0.0522] }, thumb: { spread: -0.7373, roll: -1.0009 }, curl: { Thumb: [0.0847, 0.04, 0.025], Index: [0.0955, 0.79, 1.1044], Middle: [0.755, 0.47, 0.7417], Ring: [1.0978, 0.5661, 0.3891], Third: [1.1304, 0.6401, 0.507] }, trigger: [0.012, 0.065, 0.025], triggerRest: [-0.0071, 0.0176, 0.0546] },
      L: { palm: [0.058, -0.035, -0.066], aim: { fingers: [-1.018, 0.165, 0.301], palm: [0.127, 0.991, 0.046] }, curl: { Thumb: [-0.33, 0.48, 0.23], Index: [0.79, 0.78, 0.35], Middle: [0.96, 0.84, 0.6], Third: [0.95, 1.13, 0.7], Ring: [0.95, 0.98, 0.65] } },
    },
  },
  theExit: {
    bodyTurn: -0.785,
    scale: 0.935,
    at: [-0.07, -0.0184, -0.1182],
    grip: [-0.066, -0.034, -0.178],
    support: [-0.0654, -0.186, 0.024],
    stock: [-0.0643, 0.0081, -0.413],
    elbows: {
      R: [-1, -0.4, 0],
      L: [1, -0.4, 0],
    },
    muzzle: [-0.0631, 0.0288, 0.9434],
    poses: {
      stand: { bodyTurn: -0.524, at: [-0.05, -0.062, -0.23] },
      move: { bodyTurn: -0.524, at: [-0.05, -0.062, -0.23] },
      aim: { bodyTurn: -0.785 },
    },
    hands: {
      R: { palm: [-0.033, -0.0506, -0.1152], aim: { fingers: [-0.2048, 0.1585, 0.9667], palm: [0.9725, 0.049, 0.2322] }, thumb: { spread: -0.6896, roll: 0.0759 }, curl: { Thumb: [0.275, 0.3723, 0.025], Index: [0.816, 1.455, 0.4093], Middle: [1.4599, 0.8336, 0.2], Ring: [1.4028, 0.9969, 0.2], Third: [1.4009, 0.8995, 0.5903] }, trigger: [0.012, 0.065, 0.025], triggerRest: [-0.0039, 0.0036, -0.0298] },
      L: { palm: [0.068, -0.031, -0.1], aim: { fingers: [-1.105, -0.213, 0.43], palm: [-0.146, 0.982, 0.125] }, curl: { Thumb: [-0.44, 0.32, 0.23], Index: [0.79, 0.78, 0.35], Middle: [0.96, 0.85, 0.6], Third: [1.15, 1.1, 0.66], Ring: [1.05, 0.98, 0.63] } },
    },
  },
  polanMusket: {
    bodyTurn: -0.785,
    scale: 0.83,
    at: [-0.088, -0.0386, -0.0248],
    grip: [-0.09, -0.086, -0.052],
    support: [-0.088, -0.096, 0.149],
    stock: [-0.088, -0.0742, -0.3358],
    elbows: {
      R: [-1, 0, -0.4],
      L: [1, -0.4, 0],
    },
    muzzle: [-0.088, -0.0226, 0.7487],
    poses: {
      stand: { bodyTurn: -1.047, at: [-0.051, -0.033, -0.238] },
      move: { bodyTurn: -1.047, at: [-0.051, -0.013, -0.199] },
      aim: { bodyTurn: -0.785, duck: 0.3, lean: 0.35 },
    },
    hands: {
      R: { palm: [-0.0472, 0.0303, -0.1009], aim: { fingers: [-0.0855, -0.4311, 0.8997], palm: [0.9336, -0.3577, -0.0454] }, thumb: { spread: -0.7734, roll: -0.547 }, curl: { Thumb: [-0.4292, 0.6794, 0.025], Index: [0.2947, 0.0527, 1.105], Middle: [0.9727, 0.47, 0.2195], Ring: [0.9249, 0.5892, 0.4265], Third: [1.276, 0.7923, 0.6229] }, trigger: [0.012, 0.065, 0.025], triggerRest: [-0.0089, -0.0137, 0.0527] },
      L: { palm: [0.053, -0.028, -0.095], aim: { fingers: [-1.03, 0.195, 0.234], palm: [0.16, 0.983, 0.093] }, curl: { Thumb: [-0.55, 0.23, 0.22], Index: [0.79, 0.78, 0.35], Middle: [0.94, 0.84, 0.6], Third: [0.96, 1.13, 0.7], Ring: [0.95, 0.98, 0.65] } },
    },
  },
  pistol: {
    hands: {
      R: { palm: [-0.0443, -0.0146, -0.1288], aim: { fingers: [-0.07, -0.0484, 0.9989], palm: [0.9906, 0.0033, 0.1401] }, thumb: { spread: -1.1485, roll: -0.6998 }, curl: { Thumb: [-0.0907, 0.8216, 0.025], Index: [0.4633, 0, 0.9342], Middle: [0.6, 0.4914, 0.6331], Ring: [0.7629, 0.617, 0.4268], Third: [0.5274, 0.5836, 0.7666] }, trigger: [0.012, 0.03, 0.025], triggerRest: [-0.0099, 0.0232, 0.0278] },
      L: { palm: [0.032, -0.023, -0.042], aim: { fingers: [-0.21, 0.15, 1], palm: [-1, 0.19, 0.01] }, curl: { Thumb: [0.24, 0.26, 0.18], Index: [0.98, 1.15, 0.72], Middle: [1.01, 1.19, 0.75] } },
    },
  },
  tt33: {
    hands: {
      R: { palm: [-0.0315, -0.0117, -0.0886], aim: { fingers: [-0.1305, -0.1494, 0.9827], palm: [0.9533, -0.2586, 0.1589] }, thumb: { spread: -1.2609, roll: -1.0125 }, curl: { Thumb: [-0.58, 1.3199, 0.354], Index: [0.4194, 0.3261, 1.105], Middle: [0.9424, 0.8709, 0.6668], Ring: [1.0269, 0.8335, 0.6143], Third: [1.0442, 0.6424, 0.4476] }, trigger: [0.012, 0.065, 0.025], triggerRest: [0.0083, -0.0017, 0.0592] },
    },
  },
  coltCobra: {
    hands: {
      R: { palm: [-0.0256, -0.02, -0.1061], aim: { fingers: [-0.1265, -0.0075, 0.9945], palm: [0.9756, -0.1068, 0.1941] }, thumb: { spread: -0.806, roll: -0.4875 }, curl: { Thumb: [-0.5799, 1.2347, 0.3421], Index: [0.2482, 0.1397, 1.105], Middle: [0.714, 0.8446, 0.7671], Ring: [0.7948, 0.9047, 0.7056], Third: [0.7924, 0.6861, 0.6509] }, trigger: [0.012, 0.065, 0.025], triggerRest: [-0.0017, 0.017, 0.0513] },
    },
  },
  pm: {
    hands: {
      R: { palm: [-0.0173, -0.0108, -0.1121], aim: { fingers: [-0.2367, -0.1867, 0.9561], palm: [0.9392, -0.2235, 0.2625] }, thumb: { spread: -0.5039, roll: -0.4819 }, curl: { Thumb: [-0.1136, 0.3114, 0.3792], Index: [0.0431, 0.9621, 1.1046], Middle: [0.9564, 0.8988, 0.6249], Ring: [1.0092, 0.8622, 0.6179], Third: [1.1869, 1.188, 0.6257] }, trigger: [0.012, 0.065, 0.025], triggerRest: [-0.0017, -0.0044, 0.0303] },
    },
  },
};
