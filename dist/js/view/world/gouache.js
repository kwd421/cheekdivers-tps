// Linear albedo for the ground and its rooted sprays. Their shared field
// is sampled in world metres so the brushwork stays in place on a pan.
export const MEADOW_PAINT = `
vec3 meadowWash(vec2 at, vec2 wide, vec2 local) {
  // Broad, continuous pools of colour. Most variation belongs to a
  // whole slope, with just a little mottling at the scale of a stride.
  float arc = sin(dot(at,vec2(.142,.307)) + 4.1 * wide.y - 2.9 * wide.x);
  float pool = .74 * wide.x + .395 * wide.y + .112 * local.y + .135 * arc;
  float cool = smoothstep(-.31, .024, pool);
  float sun = smoothstep(-.025, .238, pool);
  vec3 base = mix(vec3(.042,.159,.09),vec3(.129,.294,.102),cool);
  return mix(base,vec3(.369,.491,.162),sun);
}`;

// Use the shadow already sampled by the shared toon light. Blades on
// the lit side of a shadow can stand clear of a dark patch of ground.
export const MEADOW_LIGHT = `
  #if NUM_DIR_LIGHTS > 0
  if (gouache) {
    vec3 beam = directionalLights[0].color * RECIPROCAL_PI;
    float day = smoothstep(.16,.69,beam.r);
    float amber = smoothstep(.066,.235,beam.r - beam.g);
    float openSky = smoothstep(.35,.69,toonSunVisibility);
    float clear = smoothstep(.737,1.,toonSunVisibility);
    vec3 albedo = diffuseColor.rgb;
    // Colour the falloff through the canopy, preserving the blue sky
    // fill on the ground. Keep the longest shadows distinct at sunset.
    vec3 shade = reflectedLight.indirectDiffuse * vec3(.65,.58,.72);
    shade += albedo * vec3(.012,.026,.055);
    shade += amber * vec3(.048,.004,.096) * (.32 + albedo.g);
    vec3 light = beam * mix(vec3(.63,.75,.92),vec3(1.068,1.026,1.01),clear);
    light += vec3(.05,.062,.08);
    light *= 1. + amber * vec3(.67,.287,.215);
    vec3 sun = albedo * light + amber * vec3(.177,.037,.016) * (.48 + albedo.g);
    float facing = dot(normal,directionalLights[0].direction);
    sun *= .82 + .21 * smoothstep(-.1,.84,facing);
    #ifdef FIELD_PALETTE
      float amount = grassAmount;
    #else
      float amount = 1.;
    #endif
    vec3 meadow = mix(shade, sun, openSky);
    outgoingLight = mix(outgoingLight, meadow, day * amount);
  }
  #endif`;

// A second, broader stroke edge crosses the shorter tufts. The blade
// mask and the clumps stay registered through the distance fade.
export const PAINTED_TURF = `
    float mass = .84 * broken.x + .62 * local.x + .4 * wide.y;
    float edge = mass + .23 * stroke.x + .17 * stroke.y;
    float sweepLight = smoothstep(-.14,.15,edge);
    float density = smoothstep(.04,.67,vTerrain.w);
    float close = 1. - smoothstep(12., 58., vViewPosition.z);
    vec3 brush = texture2D(fieldMarks, ink * vec2(.35,.51) + local * .046 + wide * .42).rgb - .502;
    float bristle = brush.x * close + .81 * blade;
    vec3 grass = meadowWash(p,wide,local) * (.974 + .066 * sweepLight - .031 * density);
    grass *= 1. + .033 * sweep + .043 * brush.y * close;
    grass += vec3(.033,.042,.018) * smoothstep(.12,.28,bristle) * (.35 + .65 * clump);
    grass *= mix(vec3(1.),vec3(.68,.83,.97),shade);
    grassAmount = (1.-max(max(rim,worn),max(stone,smoothstep(.13,.86,zones.g)))) * (1.-.69*foot);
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

export const PAINTED_BARK = `
      if (gouache) {
        // Break the warm and cool planes with long grain in trunk space.
        float reed = grain.x - .48 * grain.y + .79 * ridge.x;
        float strip = smoothstep(.046,.091,reed) - .71 * smoothstep(.14,.22,-reed);
        float foot = 1. - smoothstep(.08,1.03,vBark.y + .37 * ridge.y + .57 * grain.y);
        float warmth = .39;
        #if NUM_DIR_LIGHTS > 0
          float facing = dot(normal,directionalLights[0].direction);
          warmth = smoothstep(.022,.27, facing + .14 * strip);
        #endif
        vec3 timber = mix(vec3(.068,.036,.053),vec3(.206,.103,.059),warmth);
        vec3 clay = mix(timber, diffuseColor.rgb, .24) * (.93 + .244 * strip);
        float crown = smoothstep(2.56,4.27,vBark.y + .23 * ridge.y);
        clay = mix(clay, vec3(.035,.041,.048) * (1. + .37 * strip), .71 * crown);
        diffuseColor.rgb = mix(clay,vec3(.039,.086,.045) * (1. + .72 * grain.y),.69 * foot);
      }`;

export const SPRAY_PAINT = `
${MEADOW_PAINT}
uniform sampler2D meadowNoise;
vec3 sprayPaint(vec2 station, float tip, float seed, float gust, float low) {
  vec2 wide = textureLod(meadowNoise, station / 154., 0.).rg - .5;
  vec2 local = textureLod(meadowNoise, station / 13., 0.).rg - .5;
  vec3 base = meadowWash(station, wide, local);
  float sunlight = smoothstep(-.12,.14,wide.x + .57 * local.y);
  vec3 root = base * vec3(.925,.95,.97);
  vec3 leaf = base * vec3(1.02,1.03,1.) + vec3(.037,.041,.019) * (.38 + .67 * sunlight + 1.19 * gust);
  return mix(mix(root,leaf,tip),base,low * .22) * (.972 + .056 * seed);
}
// One colour family per sweep, with cream flowers along its margins.
float petalFamily(float band, float curl, float seed) {
  float group = smoothstep(.48,1.14,abs(band));
  if (seed + .49 * group < .56) return 2.;
  return band > 0. ? 1. : (curl < -.2 ? 3. : 4.);
}`;

export const FLOWER_PAINT = `
vec3 flowerPaint(vec3 grass, vec3 ink, float family) {
  float fold = .972 + .061 * smoothstep(.32,.64,ink.r);
  vec3 dye = family < 1.5 ? vec3(.371,.165,.83) : vec3(.995,.921,.752);
  if (family > 2.5) dye = vec3(1.,.61,.063);
  if (family > 3.5) dye = vec3(.92,.347,.673);
  return mix(grass, mix(dye,vec3(1.,.439,.039),ink.b), ink.g) * fold;
}`;
