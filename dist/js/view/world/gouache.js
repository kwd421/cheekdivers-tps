// Linear albedo for the ground and its rooted sprays. Their shared field
// is sampled in world metres so the brushwork stays in place on a pan.
export const MEADOW_PAINT = `
vec3 meadowWash(vec2 wide, vec2 local) {
  float pool = wide.x + wide.y * .64 + local.y * .31;
  float cool = smoothstep(-.31, .035, pool);
  float sun = smoothstep(-.04, .34, pool);
  vec3 base = mix(vec3(.04,.151,.079), vec3(.086,.249,.082), cool);
  return mix(base, vec3(.246,.397,.111), sun) * (1. + .18 * local.x);
}`;

// A second, broader stroke edge crosses the shorter tufts. The blade
// mask and the clumps stay registered through the distance fade.
export const PAINTED_TURF = `
    float mass = .84 * broken.x + .62 * local.x + .4 * wide.y;
    float edge = mass + .23 * stroke.x + .17 * stroke.y;
    float sweepLight = smoothstep(-.06,.025,edge) + .7 * smoothstep(.16,.23,edge);
    float density = smoothstep(.04,.67,vTerrain.w);
    float close = 1. - smoothstep(12., 58., vViewPosition.z);
    vec3 brush = texture2D(fieldMarks, ink * vec2(.35,.51) + local * .046 + wide * .42).rgb - .502;
    float bristle = brush.x * close + .81 * blade;
    vec3 grass = meadowWash(wide,local) * (.91 + .135 * sweepLight - .085 * density);
    grass *= 1. + .075 * broken.x + .066 * sweep + .16 * brush.y * close;
    grass += vec3(.109,.115,.046) * smoothstep(.12,.27,bristle) * (.35 + .65 * clump);
    grass *= 1. - .15 * smoothstep(.17,.38,-bristle);
    grass *= mix(vec3(1.),vec3(.46,.68,1.05),shade);
    // Broken patches of earth and moss where props meet the slope.
    float scuff = smoothstep(.04,.23,edge + .29 * broken.y + .56 * bristle);
    vec3 soil = mix(fieldGrit, fieldEarth, .51 + .48 * local.x);
    vec3 earth = mix(soil, vec3(.156,.162,.099), .79) * (.71 + .37 * sweep);
    grass = mix(grass, earth, foot * (.13 + .39 * scuff));
    // Clear sand in the middle, small gravel and grass on either shoulder.
    float wash = .98 + .54 * sweep + .27 * brush.g * close - grit * (.31 + .57 * shoulder);
    vec3 path = mix(soil,vec3(.534,.412,.261),.52 + .35 * worn) * wash;
    vec3 yard = mix(soil,vec3(.34,.253,.174),.42 + .31 * scuff) * wash;
    color = mix(mix(grass, path, worn), yard, rim);
    color *= 1. + .64 * bristle * (1. - abs(2. * rim - 1.));`;

export const SPRAY_PAINT = `
${MEADOW_PAINT}
uniform sampler2D meadowNoise;
vec3 sprayPaint(vec2 station, float tip, float seed, float gust, float low) {
  vec2 wide = textureLod(meadowNoise, station / 154., 0.).rg - .5;
  vec2 local = textureLod(meadowNoise, station / 13., 0.).rg - .5;
  vec3 base = meadowWash(wide, local);
  float sunlight = smoothstep(-.12,.14,wide.x + .57 * local.y);
  vec3 root = base * vec3(.34,.57,.73);
  vec3 leaf = base * vec3(1.04,1.11,.95) + vec3(.13,.125,.044) * (.52 + .56 * sunlight + .43 * gust);
  return mix(mix(root,leaf,tip), base, low * .37) * (.87 + .2 * seed);
}
// One colour family per sweep, with cream flowers along its margins.
float petalFamily(float band, float curl, float seed) {
  float group = smoothstep(.48,1.14,abs(band));
  if (seed + .49 * group < .56) return 2.;
  return band > 0. ? 1. : (curl < -.2 ? 3. : 4.);
}`;

export const FLOWER_PAINT = `
vec3 flowerPaint(vec3 grass, vec3 ink, float family) {
  float fold = .82 + .28 * smoothstep(.32,.64,ink.r);
  vec3 dye = family < 1.5 ? vec3(.371,.165,.83) : vec3(.995,.921,.752);
  if (family > 2.5) dye = vec3(1.,.61,.063);
  if (family > 3.5) dye = vec3(.92,.347,.673);
  return mix(grass, mix(dye,vec3(1.,.439,.039),ink.b), ink.g) * fold;
}`;
