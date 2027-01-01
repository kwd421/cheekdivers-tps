import { MEADOW, MEADOW_LIGHTING, WOODLAND } from "../../content/look/paint.js";
import { glslValue } from "../../engine/render/shader-basics.js";

// Linear albedo for the ground and its rooted sprays. Their shared field
// is sampled in world metres so the brushwork stays in place on a pan.
export const MEADOW_PAINT = `
vec3 meadowWash(vec2 at, vec2 wide, vec2 local) {
  // Broad, continuous pools of colour. Most variation belongs to a
  // whole slope, with just a little mottling at the scale of a stride.
  float arc = sin(dot(at,${glslValue(MEADOW.pool)}) + 4.1 * wide.y - 2.9 * wide.x);
  float pool = .74 * wide.x + .395 * wide.y + .112 * local.y + .135 * arc;
  float cool = smoothstep(-.31, .024, pool);
  float sun = smoothstep(-.025, .238, pool);
  vec3 base = mix(${glslValue(MEADOW.cool)},${glslValue(MEADOW.middle)},cool);
  return mix(base,${glslValue(MEADOW.sun)},sun);
}`;

// Use the existing sun visibility. No second shadow lookup.
export function meadowLight({ beam, albedo, indirect, sun, amount }) {
  return `    vec3 beam = ${beam};
    float day = smoothstep(.16,.69,beam.r);
    float amber = smoothstep(.066,.235,beam.r - beam.g);
    float openSky = smoothstep(.35,.69,toonSunVisibility);
    float clear = smoothstep(.737,1.,toonSunVisibility);
    vec3 albedo = ${albedo};
    // Colour the falloff through the canopy, preserving the blue sky
    // fill on the ground. Keep the longest shadows distinct at sunset.
    vec3 shade = ${indirect} * ${glslValue(MEADOW_LIGHTING.shade)};
    shade += albedo * ${glslValue(MEADOW_LIGHTING.fill)};
    shade += amber * ${glslValue(MEADOW_LIGHTING.afterglow)} * (.32 + albedo.g);
    vec3 light = beam * mix(${glslValue(MEADOW_LIGHTING.haze)},${glslValue(MEADOW_LIGHTING.clear)},clear);
    light += ${glslValue(MEADOW_LIGHTING.sky)};
    light *= 1. + amber * ${glslValue(MEADOW_LIGHTING.lowSun)};
    vec3 sun = albedo * light + amber * ${glslValue(MEADOW_LIGHTING.amber)} * (.48 + albedo.g);
    float facing = dot(normal,${sun});
    sun *= .82 + .21 * smoothstep(-.1,.84,facing);
${amount}
    vec3 meadow = mix(shade, sun, openSky);
    outgoingLight = mix(outgoingLight, meadow, day * amount);`;
}

export function groundTint(color) {
  return `mix(${color}.rgb, vec3(${color}.g), .88 * grassAmount)`;
}

// A second, broader stroke edge crosses the shorter tufts. The blade
// mask and the clumps stay registered through the distance fade.
export const PAINTED_TURF = `
    float mass = .84 * broken.x + .62 * local.x + .4 * wide.y;
    float edge = mass + .23 * stroke.x + .17 * stroke.y;
    float sweepLight = smoothstep(-.14,.15,edge);
    float density = smoothstep(.04,.67,vTerrain.w);
    float close = 1. - smoothstep(12., 58., vViewPosition.z);
    vec3 brush = texture2D(fieldMarks, ink * ${glslValue(MEADOW.brushScale)} + local * .046 + wide * .42).rgb - .502;
    // Within a drift the close brush breaks into short tufts and
    // their shadows. Keep the long strokes when individual blades fade.
    float bristle = brush.x * close + .81 * blade;
    float under = .43 * density + .57 * smoothstep(.17,.39,-edge - .18 * broken.y);
    float tuft = .63 * blade + .37 * brush.x * close;
    vec3 grass = meadowWash(p,wide,local) * mix(vec3(.93,.97,.98),${glslValue(MEADOW.shadow)},under);
    grass *= 1. + .235 * sweep + .21 * brush.g * close + .57 * tuft;
    grass += ${glslValue(MEADOW.bristle)} * smoothstep(.11,.28,bristle) * (.5 + .72 * clump);
    grass *= 1. + ${glslValue(MEADOW.sunEdge)} * sweepLight;
    grass *= mix(vec3(1.),${glslValue(MEADOW.shade)},shade);
    float bare = max(rim,worn);
    grassAmount = (1.-max(bare,max(stone,smoothstep(.13,.86,zones.g)))) * (1.-.69*foot);
    // Broken patches of earth and moss where props meet the slope.
    float scuff = smoothstep(.04,.23,edge + .29 * broken.y + .56 * bristle);
    vec3 soil = mix(fieldGrit, fieldEarth, .51 + .48 * local.x);
    vec3 earth = mix(soil, ${glslValue(MEADOW.earth)}, .79) * (.71 + .37 * sweep);
    grass = mix(grass, earth, foot * (.13 + .39 * scuff));
    color = grass;
    if (bare > 0.) {
      // Warm clay and the light-facing lips of gravel on packed earth.
      float wash = .98 + .67 * sweep + .27 * brush.g * close - grit * (.31 + .57 * shoulder);
      vec3 path = mix(soil,${glslValue(MEADOW.sand)},.52 + .35 * worn);
      vec3 yard = mix(soil,${glslValue(MEADOW.yard)},.42 + .31 * scuff);
      float gravel = max(-stroke.b,-brush.b * close);
      float clay = smoothstep(.05,.15,.43 * broken.x - .30 * local.x + .56 * stroke.g);
      vec3 dirt = mix(vec3(.91,.88,.84),vec3(1.1,1.08,1.03),clay);
      dirt *= wash * (1. + .18 * close * (grain.z + .52 * grain.w));
      dirt += ${glslValue(MEADOW.lip)} * smoothstep(.24,.36,gravel) - .29 * smoothstep(.063,.22,gravel);
      color = mix(mix(grass,path*dirt,worn),yard*dirt,rim);
      color *= 1. + .64 * bristle * (1. - abs(2. * rim - 1.));
      float margin = 4. * bare * (1. - bare);
      color = mix(color,grass,margin * smoothstep(.07,.21,tuft+.24*broken.y) * .87);
    }`;

export const SPRAY_SWEEP = `          // Long drifts of colour with open stretches of meadow between them.
          float curl = sin(dot(patchAt.xz,vec2(-.16,.27)));
          float band = sin(dot(patchAt.xz,vec2(.38,.14)) + 1.07 * curl) + .67 * curl;`;

export const SPRAY_TILE = `            float cover = gouache ? .39 * smoothstep(.64,1.32,abs(band)) : .35 * smoothstep(.72,1.34,abs(band));
            float flower = turf ? 0. : step(1. - cover, seed);
            float tile = 2. * flower + step(.5, fract(seed * 7.13));
            float tint = tile < 2.5 ? 2. : band > 0. ? 1. : 3.;
            if (gouache && flower > .5) tint = petalFamily(band, curl, fract(seed * 7.13));
            if (gouache) {
              float dotted = (1. - flower) * step(.85,fract(14.34 * seed + .43 * curl));
              tile += 6. + 4. * dotted;
            }`;

export const SPRAY_INK = `uniform sampler2D meadowNoise;
vec3 sprayPaint(vec2 station, float tip, float seed, float gust, float low) {
  vec2 wide = textureLod(meadowNoise, station / ${glslValue(MEADOW.wide)}, 0.).rg - .5;
  vec2 local = textureLod(meadowNoise, station / ${glslValue(MEADOW.local)}, 0.).rg - .5;
  vec3 base = meadowWash(station, wide, local);
  float sunlight = smoothstep(-.12,.14,wide.x + .57 * local.y);
  vec3 root = base * ${glslValue(MEADOW.root)};
  vec3 leaf = base * ${glslValue(MEADOW.leaf)} + ${glslValue(MEADOW.tip)} * (.50 + .71 * sunlight + 1.09 * gust);
  leaf += base * ${glslValue(MEADOW.sunEdge)} * (seed + sunlight);
  return mix(mix(root,leaf,tip),base,low * .18) * (.85 + .26 * seed);
}
// One colour family per sweep, with cream flowers along its margins.
float petalFamily(float band, float curl, float seed) {
  float group = smoothstep(.48,1.14,abs(band));
  if (seed + .49 * group < .56) return 2.;
  return band > 0. ? 1. : (curl < -.2 ? 3. : 4.);
}`;

export const SPRAY_PAINT = `
${MEADOW_PAINT}
${SPRAY_INK}`;

export const FLOWER_PAINT = `
vec3 flowerPaint(vec3 grass, vec3 ink, float family) {
  float fold = 1. + (.91 * ink.r - .49) * (1. - ink.g);
  vec3 dye = family < 1.5 ? ${glslValue(MEADOW.violet)} : ${glslValue(MEADOW.cream)};
  if (family > 2.5) dye = ${glslValue(MEADOW.yellow)};
  if (family > 3.5) dye = ${glslValue(MEADOW.pink)};
  return mix(grass, mix(dye,${glslValue(MEADOW.centre)},ink.b), ink.g) * fold;
}`;

export function woodGrain(color) {
  return `      vec2 split = vec2(dot(vBark.xz, vec2(1., .72)), vBark.y);
      vec2 ridge = texture2D(barkNoise, split * vec2(.83, .079)).rg - .5;
      vec2 flute = vec2(dot(vBark.xz, vec2(-.72, 1.)), vBark.y);
      vec4 sampleWood = texture2D(barkNoise, flute * vec2(1.94, .12) + .14 * ridge) - .5;
      vec2 grain = sampleWood.rg;
      float line = smoothstep(.13, .21, grain.x + .58 * ridge.y);
      float flake = smoothstep(.12, .19, ridge.x + grain.y * .56);
      float lichen = 1.0 - smoothstep(.14, .54, vBark.y + ridge.x * .86 + grain.y * .45);
      vec3 wood = mix(vec3(.82,.85,1.04), vec3(1.44,1.28,1.11), flake);
      wood *= (1.0 - .24 * line) * (1.03 + grain.y * .31 + ridge.y * .2);
      ${color} *= mix(wood, vec3(.68, 1.12, .67) * (1.13 + grain.y), lichen * .84);`;
}

export function barkFacing(direction) {
  return `          float facing = dot(normal,${direction});
          warmth = smoothstep(.022,.27, facing + .14 * strip);`;
}

export function barkPaint(color, facing) {
  return `        // Break the warm and cool planes with long grain in trunk space.
        float reed = grain.x - .48 * grain.y + .79 * ridge.x;
        float strip = smoothstep(.046,.091,reed) - .71 * smoothstep(.14,.22,-reed);
        float foot = 1. - smoothstep(.08,1.03,vBark.y + .37 * ridge.y + .57 * grain.y);
        float warmth = .39;
${facing}
        vec3 timber = mix(${glslValue(WOODLAND.trunk)},${glslValue(WOODLAND.warm)},warmth);
        vec3 clay = mix(timber, ${color}, .24) * (.93 + .244 * strip);
        float crown = smoothstep(2.56,4.27,vBark.y + .23 * ridge.y);
        clay = mix(clay, ${glslValue(WOODLAND.crown)} * (1. + .37 * strip), .71 * crown);
        ${color} = mix(clay,${glslValue(WOODLAND.moss)} * (1. + .72 * grain.y),.69 * foot);`;
}

export function trunkShade(sunRed) {
  return `          float day = smoothstep(.64,2.36,${sunRed});
          float shade = 1. - smoothstep(.26,.73,toonSunVisibility);
          vec3 umber = outgoingLight * ${glslValue(WOODLAND.umber)} + ${glslValue(WOODLAND.fill)};
          outgoingLight = mix(outgoingLight, umber, shade * day);`;
}

export function stonePaint(color) {
  return `      vec2 face = vStone.xz + vStone.y * vec2(-.56, .83);
      vec2 chip = texture2D(stoneNoise, face * .47).rg - .5;
      vec2 slab = texture2D(stoneNoise, face * .071 + .03 * chip).rg - .5;
      vec2 plane = vec2(dot(vStone.xz, vec2(-.46, .89)), vStone.y + dot(vStone.xz, vec2(.19, -.12)));
      vec2 grain = texture2D(stoneNoise, plane * vec2(.05, .31) + slab * .10).rg;
      float stratum = grain.x * .77 + grain.y * .23 + .062 * chip.x;
      float fracture = smoothstep(.24, .28, stratum) + smoothstep(.62, .65, stratum);
      float shelf = smoothstep(.13, .53, axis.y + chip.x * .31);
      float talus = .65 + .19 * fracture + .23 * shelf + .26 * slab.x + .10 * chip.y;
      float rim = smoothstep(.18, .25, chip.y + .57 * slab.y) * shelf;
      vec3 slate = ${color} * mix(vec3(.81,.94,1.12), vec3(1.15,1.16,1.20), shelf);
      float moss = smoothstep(.50, .66, axis.y * .66 + slab.x + chip.x * .21 + grain.y * .12);
      vec3 mantle = stoneGrowth * (.86 + .49 * chip.x + slab.y);
      if (!gouache) {
        ${color} = mix(slate * talus * (1.0 + .28 * rim), mantle, moss * .77);
      } else {
        float cut = smoothstep(.12,.19,slab.x + .27 * chip.y + .19 * grain.y);
        float top = smoothstep(.32,.51,axis.y + .28 * slab.y);
        vec3 stone = mix(${glslValue(WOODLAND.slate)},${glslValue(WOODLAND.ledge)},top);
        vec3 strokes = stone * (.80 + .22 * fracture + .19 * cut + .18 * rim + .31 * slab.y + .22 * chip.x);
        // Interrupted bedding. Lose the fine joints before they shimmer.
        float layer = .92*plane.y + .47*slab.y + .23*grain.y + .062*chip.y;
        float bed = fract(layer+.5)-.5;
        float split = smoothstep(.13,.61,grain.x+.41*chip.y);
        float joint = abs(slab.x+.18*chip.x-.03);
        float soft = min(.32,.5*fwidth(layer));
        float fissure = split*(1.-smoothstep(.008,.049+soft,abs(bed)));
        float lip = split*(1.-smoothstep(.012,.119+soft,abs(bed-.087)));
        float seam = (1.-smoothstep(.004,.021,joint))*smoothstep(.26,.58,grain.y);
        float tilt = smoothstep(.13,.48,grain.y+.26*chip.x-.48*slab.y);
        float chipFace = smoothstep(.02,.19,chip.x+.36*slab.x);
        vec3 planeLight = mix(vec3(.74,.83,.99),vec3(1.08,1.055,1.03),tilt);
        vec3 rock = strokes * planeLight * (.93+.17*chipFace);
        rock += vec3(.056,.042,.034) * (lip + .16*chipFace);
        rock *= 1. - (.43*fissure + .28*seam)*(1.-smoothstep(.05,.31,soft));
        ${color} = mix(rock, mantle * ${glslValue(WOODLAND.mantle)}, .83 * smoothstep(.38,.69,moss));
      }`;
}

export function sprayLeaf(color) {
  return `          float wash = ${color}.r + .22 * ${color}.b + .17 * ${color}.g + .36 * ink.r;
          vec3 dark = mix(${glslValue(MEADOW.fernShadow)},${glslValue(MEADOW.fernBase)},smoothstep(.31,.54,wash));
          vec3 light = mix(${glslValue(MEADOW.fernLight)},${glslValue(MEADOW.fernTip)},smoothstep(.78,1.1,wash));
          ${color}.rgb = mix(dark,light,smoothstep(.573,.639,wash)) * (.63 + .46 * ink.r);`;
}

// Keep the shoreline in mist but separate inland crests and the towers.
// Depth and elevation in metres. Work per vertex for the broad veils.
export const RIDGE_DEPTH = `
        if (gouache) {
          float away = smoothstep(193.,702.,depth);
          float spur = 4.1 * sin(dot(position.xz,vec2(.076,.039)));
          float crest = vRidge.y + spur;
          float hollow = 1.-smoothstep(-8.,33.,crest);
          float sheet = .42 + .43*away + .23*hollow + .60*(1.-smoothstep(-12.,11.,crest));
          vFogDepth = min(vFogDepth, mix(fogNear, fogFar, sheet));
        }`;

// Reuse the cloud field on a vertical plane for coarse strata.
export const RIDGE_PAINT = `
      if (gouache && vRidge.x > .5) {
        vec2 wall = vec2(dot(vCloudShadowXZ,vec2(.61,.81)), vRidge.y + dot(vCloudShadowXZ,vec2(-.25,.18)));
        vec2 fold = texture2D(cloudShadowMap,wall*vec2(.0051,.0044)).rg-.5;
        vec3 face = normalize(cross(dFdx(-vViewPosition),dFdy(-vViewPosition)));
        vec3 hill = normalize(mix(normal,face,.56));
        float up = dot(hill,viewMatrix[1].xyz);
        float crag = smoothstep(.17,.41,1.-up+.42*fold.y+.0021*vRidge.y);
        float rib = smoothstep(-.13,.047,fold.x+.67*fold.y);
        vec3 tree = mix(vec3(.029,.096,.124),vec3(.116,.264,.221),rib);
        vec3 cliff = mix(vec3(.108,.162,.283),vec3(.378,.399,.493),rib);
        diffuseColor.rgb = mix(tree,cliff,crag)*(1.+.62*fold.y);
        normal = hill;
        diffuseColor.rgb *= .97 + .36 * fold.x;
      }`;
