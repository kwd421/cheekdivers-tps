// The only sRGB swatches here are map data (also in the map export).
export const FIELD_PALETTE = {
  meadow: "#429f58", sunlight: "#c8f46e", stone: "#acc6b1",
  earth: "#ffcb6e", grit: "#c8883d", // ELF 11, 37
};

// Shader constants. RGB is linear sRGB and may exceed 1. Distances are m,
// durations s. Compiled into the shaders once, never uploaded as a palette.
export const MEADOW = {
  pool: [.142, .307], cool: [.042, .159, .09], middle: [.129, .294, .102], sun: [.369, .491, .162],
  wide: 154, local: 13, bristle: [.048, .057, .025], brushScale: [.35, .51],
  shade: [.68, .83, .97], earth: [.156, .162, .099], sand: [.534, .412, .261], yard: [.34, .253, .174],
  root: [.45, .61, .72], leaf: [1.04, 1.065, 1], tip: [.093, .103, .038],
  shadow: [.66, .765, .89], lip: [.49, .58, .70], sunEdge: [.13, .092, .026],
  fernShadow: [.021, .064, .066], fernBase: [.057, .134, .061],
  fernLight: [.147, .249, .051], fernTip: [.304, .392, .105],
  violet: [.371, .165, .83], cream: [.995, .921, .752], yellow: [1, .61, .063],
  pink: [.92, .347, .673], centre: [1, .439, .039],
};

export const MEADOW_LIGHTING = {
  shade: [.65, .58, .72], fill: [.012, .026, .055], afterglow: [.048, .004, .096],
  haze: [.63, .75, .92], clear: [1.068, 1.026, 1.01], sky: [.05, .062, .08],
  lowSun: [.67, .287, .215], amber: [.177, .037, .016],
};

export const WOODLAND = {
  trunk: [.068, .036, .053], warm: [.206, .103, .059], crown: [.035, .041, .048],
  moss: [.039, .086, .045], umber: [.214, .263, .54], fill: [.012, .006, .019],
  slate: [.131, .143, .179], ledge: [.352, .325, .286], mantle: [.81, .84, .94],
  low: [.022, .063, .091], mid: [.047, .151, .096], high: [.133, .305, .059], tip: [.38, .541, .102],
  bands: [.247, .518, .834], pine: [.65, .86, 1.14], pineFill: [.014, .019, .016],
  sprig: [.721, .762, .676, 1], gustCycles: 842, flutterCycles: 740, gust: .054, flutter: .023,
};

export const STREAM = {
  deep: [.012, .192, .294], pool: [.007, .099, .251], shallow: [.159, .616, .461], shoal: [.017, .395, .393],
  duskGain: [1.06, .48, .74], duskLift: [.083, .014, .095], night: [.041, .066, .142],
  shade: [.38, .56, .81], sun: [.62, .44, .19], caustic: [.138, .159, .083], mirror: [.75, .882, .982],
  pearl: [.87, 1, 1], gold: [1, .624, .276], darkFoam: [.022, .063, .148], foam: [.46, .728, .816],
  bank: [.037, .118, .103], slope: [.181, .29, .157], duskBank: [.186, .088, .116],
  shadow: [.014, .042, .073], timber: [.026, .105, .089], duskTrees: [.049, .031, .093],
  shallowsAlpha: .376, fullAlpha: .98, fullDepth: 1.24, edgeFade: .03, parallax: 9,
  swell: .021, current: [18, 21], broad: [.055, .128], shortWave: [.19, .42],
  largeStroke: 1.64, smallStroke: .72, streakPower: 19, glintPower: 125, foamRadius: .115,
};

// A scroll of 84 m is an integral number of 12, 21 and 2.1 m tiles,
// shared with the mill. Keep hours of elapsed time out of float32 UVs.
export const CURRENT = {
  period: 120, scroll: 84, contacts: 4, ringsPerContact: 2, lifetime: 1.06,
  wetMin: .012, wetMax: 1.65, footOffset: .137, sprint: 1.2, walk: .94, crouch: .64,
};

export const CONTACT_CAPACITY = CURRENT.contacts;
export const WAKE_CAPACITY = CONTACT_CAPACITY * CURRENT.ringsPerContact;

export const RIVER_PASSES = {
  mirror: [320, 176], border: .91, layer: [1024, 576], minAreaRatio: 2.5,
};
