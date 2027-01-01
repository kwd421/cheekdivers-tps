import { RAIN_GROUND } from "../../engine/render/sunbreak.js";
import { PAINT_STYLE } from "../../engine/core/scene-look.js";
import { MEADOW_PAINT, PAINTED_TURF, meadowLight } from "./gouache.js";
import { screenedBed, FIELD_PREP, FIELD_STONE, FIELD_TRACK } from "./ground-wash.js";

// Use the shadow already sampled by the shared toon light. Blades on
// the lit side of a shadow can stand clear of a dark patch of ground.
export const MEADOW_LIGHT = `
  #if NUM_DIR_LIGHTS > 0
  if (gouache) {
${meadowLight({
      beam: "directionalLights[0].color * RECIPROCAL_PI", albedo: "diffuseColor.rgb",
      indirect: "reflectedLight.indirectDiffuse", sun: "directionalLights[0].direction",
      amount: `    #ifdef FIELD_PALETTE
      float amount = grassAmount;
    #else
      float amount = 1.;
    #endif`,
    })}
  }
  #endif`;

// A field with a shared set of natural surfaces can shade them in its solid
// terrain pass. Four channels hold rock, shore, yard and trail weights. Other
// tiles painted in the editor still get their own sheet in groundPaint.
export const FIELD_SURFACES = `
varying vec3 vEarth;
varying vec4 vTerrain;
varying vec4 vContact;
uniform sampler2D groundMask, tileRock, tileBank, tileYard, tileTrail, groundNoise, fieldMarks;
uniform vec2 inverseField;
float fieldGloss = 0.;
#ifdef FIELD_PALETTE
${RAIN_GROUND}
${PAINT_STYLE}
float grassAmount = 0.;
${MEADOW_PAINT}
uniform sampler2D turfSheet;
uniform vec3 fieldMeadow, fieldSunlight, fieldStone, fieldEarth, fieldGrit;
float fieldHeight = 0.;
#else
vec2 fieldSlope = vec2(0.);
#endif

// The bed contributes at most 2% under deep paint. Keep the local
// meadow, sand, rock, vertex tint and sky/sun. Reserve fine marks,
// relief and per-pixel lighting for land and the visible shallows.
#ifdef RIVER_BED
uniform sampler2D riverShield;
uniform vec2 riverScreen;
bool belowWater() {
  if (riverScreen.x <= 0. || !gouache) return false;
${screenedBed("gl_FragCoord.xy", {
    sun: "directionalLights[0].color", sky: "hemisphereLights[0].skyColor",
    mask(term, code) {
      const condition = { tint: "ifdef USE_COLOR", sun: "if NUM_DIR_LIGHTS > 0", sky: "if NUM_HEMI_LIGHTS > 0" };
      return `  #${condition[term]}\n${code}\n  #endif`;
    },
  })}
  gl_FragColor = linearToOutputTexel(vec4(bed,1.));
  return true;
}
#endif

vec3 fieldAlbedo() {
${FIELD_PREP}
  // The painted palette already supplies grass, yard and trail colours.
  // Skip the four original tile reads when that palette is active.
  #ifdef FIELD_PALETTE
  if (gouache) {
    if (sunbreak) {
      float hollow = local.x + .48*wide.y + .42*broken.x + .14*stroke.y;
      wetSoil = rainMask(zones,slope.y,foot,hollow);
    }
    ${PAINTED_TURF}
  } else if (!animeRealism)
  #endif
  {
    vec3 soil = texture2D(tileYard, vec2(q.x + q.y, q.y - q.x) * 0.59).rgb;
    vec3 grass = texture2D(map, vMapUv + shift * 0.17).rgb;
    vec3 tuft = texture2D(map, vec2(q.x + q.y, q.y - q.x) * 0.43).rgb;
    grass = mix(grass, tuft, 0.42 + wide.x * 0.68);
    // The field has quiet patches between the fine strokes. Let the tips
    // catch yellow light and the troughs lean towards the cooler roots.
    float sunlit = smoothstep(-.24, .29, wide.x + wide.y * .64 + local.y * .31);
    #ifdef FIELD_PALETTE
    // Preserve the tile's brushwork without carrying its olive cast into
    // every surface. The large pools of colour still follow the hill folds.
    float tuftValue = clamp(grass.g * 3.24, .38, 1.22);
    grass = mix(fieldMeadow, fieldSunlight, .73 * sunlit * sunlit * sunlit) * (.79 + .27 * tuftValue);
    grass *= 1.0 + .13 * local.x + .19 * sweep + .10 * broken.y;
    soil = mix(fieldGrit, fieldEarth, .49 + .6 * local.x + .24 * soil.r);
    #else
    grass *= mix(vec3(0.63, 1.02, 1.95), vec3(1.65, 1.42, 1.03), sunlit);
    grass *= 1.0 + .19 * local.x + .17 * sweep;
    #endif
    grass *= 1.0 + vec3(.76, .48, .23) * blade;
    grass *= mix(vec3(1.), vec3(.52, .84, 1.27), shade);
    grass = mix(grass, soil * (.84 + .49 * sweep - .38 * grit), foot * .83);
    // Use the trail's own pale sand through the middle. Gravel shoulders,
    // small washed stones and broken clumps soften the edges of the track.
    vec3 trail = texture2D(tileTrail, vec2(q.x - q.y, q.y + q.x) * 0.63).rgb;
    vec3 gravel = mix(soil, bank, smoothstep(-0.23, 0.23, wide.x + local.y));
    vec3 path = mix(gravel, trail, smoothstep(.34, 1.07, track) * .91);
    path *= vec3(0.97, 1.07, 1.31) * (1.0 + .17 * local.y);
    vec3 yard = mix(gravel, rock, 0.61 + 0.42 * wide.y);
    yard = mix(yard, trail, 0.17 + 0.11 * local.x);
    #ifdef FIELD_PALETTE
    float compact = smoothstep(-.29, .32, wide.x + .64 * local.y + .31 * stroke.y + .34 * broken.y);
    yard = mix(fieldEarth, fieldGrit, .49 * compact) * (.88 + .43 * yard.r);
    path = mix(yard, path, .41);
    #endif
    // Scrapes run through the open centres. Broken gravel gathers towards
    // a shoulder, a bank or a prop, leaving worn sand clear for combat marks.
    float sand = 1. + .64 * sweep + .13 * local.x - grit * (.27 + .56 * shoulder);
    yard *= sand;
    path *= sand;
    color = mix(grass, path, worn);
    color = mix(color, yard, rim);
    color *= 1. + .5 * blade * (1. - abs(2. * rim - 1.));
  }
${FIELD_STONE}
  if (animeRealism) {
    float yardMask = max(worn, rim);
    float bare = max(yardMask, max(zones.g, stone));
    // Match meadowLight() at the roots of the instanced grass.
    float pool = smoothstep(-.24, .29, wide.x + .64 * wide.y + .31 * local.y);
    vec2 uv = ink * .61 + .14 * broken + .16 * local;
    // 1.6 m across, in the existing field sheets. Groups of finger-sized
    // ridges break the soil into gravel, strands and eroded shoulders.
    vec4 ridge = texture2D(groundNoise, uv) - .5;
    vec3 tuftMark = texture2D(fieldMarks, uv * .51).rgb - .502;
    float near = 1. - smoothstep(17., 54., vViewPosition.z);
    float speck = grain.b + .66 * grain.a + .5 * ridge.b;
    float rill = .63 * ridge.g + .34 * ridge.r + .13 * speck;
    float gravel = smoothstep(.09, .16, rill) * near;
    float pebbles = max(0., -tuftMark.b) * near;
    #ifdef FIELD_PALETTE
      // Understory: broad, connected swathes of low growth, with a parting
      // where roots and soil can show. Keep fine texture in metre space;
      // a high frequency UV warp makes the mip chain erase it at a tilt.
      vec2 sweepUV = ink * .315 + wide * .67 + local * .047;
      vec3 turf = texture2D(turfSheet, sweepUV).rgb;
      vec3 shortLeaves = texture2D(turfSheet, p * vec2(-.106,.139) + wide.yx * .44).rgb;
      vec3 grass = mix(turf, shortLeaves, .78 + .17 * clump - .49 * near) - .502;
      // Let the folds of the ground expose soil in connected patches.
      // A dark line on a leaf should not punch a hole through to the dirt.
      float stamp = .69 * grass.r + .69 * blade + .14 * tuftMark.r;
      float hollow = -.78 * local.x + .48 * broken.y - .84 * wide.y - .23 * stamp;
      // Carry the actual planted swathes past the last visible blades.
      // The foot of a near plant is cooler and darker than its exposed tips.
      float growth = smoothstep(.01,.79,vTerrain.w * (1. + .68 * broken.y + .31 * local.x));
      float earth = smoothstep(.18,.42,hollow) * (.53 + .27 * near) * (1. - .64 * growth);
      // Lift whole groups of roots. A little extra light reaches their
      // tips, and the sheltered hollows stay legible past the fine grass.
      float tuft = smoothstep(-.16,.29,broken.x + .45 * local.y + .41 * broken.y);
      float tip = smoothstep(.075,.22,stamp + .088 * (tuft - .5));
      vec3 meadow = mix(vec3(.078,.203,.055),vec3(.267,.34,.077),pool * (.5 + .5 * pool));
      meadow *= clamp(.75 + 1.34 * stamp + .36 * tuft, .42, 1.55);
      meadow = mix(meadow, mix(vec3(.223,.447,.098),vec3(.521,.575,.128),pool), .59 * tip);
      meadow *= 1. - growth * (vec3(.36,.18,.12) + .21 * near);
      // Short leaves reach into the shoulder, but a solid trail or yard
      // cell stays clear. Use the same edge for colour and relief.
      float edge = 4. * yardMask * (1. - yardMask);
      float drift = .45 * broken.x - .32 * local.y - 1.43 * stamp;
      float dirt = smoothstep(.15,.85,yardMask + edge * drift);
      float soil = max(foot, max(dirt, earth * (1. - tip)));
      bare = max(soil, max(zones.g, stone));
      // Stones stand proud in groups beside the path. The countersunk
      // dark rims and pale faces follow the same polygonal brush marks.
      float loose = max(foot, max(edge, smoothstep(.02,.29,local.y - broken.x)));
      float pebble = max(-stroke.b, -tuftMark.b) + .45 * grass.b;
      float chip = smoothstep(.11,.25,pebble) * near * (.34 + .66 * loose);
      float face = smoothstep(.24,.35,pebble) * chip;
      vec3 clay = mix(vec3(.3763,.2664,.1500), vec3(.4793,.3968,.3095),
        .61 * smoothstep(-.27,.37, wide.y + local.x + .32 * broken.y));
      clay *= .98 + .23 * local.y + .42 * sweep + .24 * tuftMark.y + grass.b * (.35 + .76 * loose);
      clay *= 1. - .45 * chip - .26 * (1. - dirt);
      vec3 paleStone = vec3(.445,.418,.364);
      clay = mix(clay, paleStone * (1.13 + grass.b), .83 * face);
      // Extend the rooted fringe onto packed earth at a footing. Keep
      // the open yard clear of turf and the compacted paths reflective.
      float fringeGrowth = smoothstep(.02,.34,growth + .16 * foot + .29 * stamp);
      clay = mix(clay, meadow, .71 * dirt * fringeGrowth * max(foot, growth));
      color = mix(meadow, clay, soil);
      color = mix(color, bank, smoothstep(.13,.86,zones.g));
      vec3 shale = mix(vec3(.119,.148,.183),paleStone,
        smoothstep(.03,.76,.42*abs(facet.y) + bedding + .24 * local.x));
      float moss = smoothstep(.49,.78,slope.y + .27 * ledge + .53 * broken.y) * cliff;
      shale *= .52 + .85 * rock.g + .33 * broken.y + .21 * ledge;
      color = mix(color, mix(shale,meadow * .78,moss), stone);
      float roots = .034 * stamp + .006 * grass.g + .008 * tip + .047 * tuft;
      float scree = .042 * grass.b + .028 * chip + .012 * face + .017 * sweep;
      fieldHeight = .096 * local.x + .048 * broken.y + near * (.006 + .015 * bare) * ridge.r;
      fieldHeight += mix(.19 * local.x + .058 * broken.y + roots, scree, soil);
      float crag = .083 * broken.y + .044 * ridge.g + .085 * local.x;
      fieldHeight = mix(fieldHeight, mix(crag, .12 * ledge, cliff), stone);
    #endif
    float scatter = .43 + .57 * max(foot, shoulder);
    float chips = (.27 * gravel + .91 * pebbles - .43 * grit) * scatter;
    color *= max(.36, 1. + near * (.11 * speck + .17 * rill) * (.23 + .77 * bare)
      + bare * (.58 * chips + .21 * broken.x));
    // The contact stencil reaches beyond the tree foot. Let sun shafts
    // break up deep shade there, keeping walls and stone contacts closed.
    fieldLeafLight = max(0., shade - 1.4 * foot) * (1. - bare) *
      smoothstep(.105,.21, broken.y + .47 * ridge.r + .19 * stroke.x - .21 * local.x);
    color *= (1. - .26 * shade) * (1. - .24 * foot);
    #ifndef FIELD_PALETTE
    fieldSlope = .41 * broken + .27 * stroke.xy + .15 * local;
    fieldSlope += (.37 + stone * .22) * ridge.rg + .18 * grain.ba + .23 * tuftMark.rg;
    fieldSlope *= (.44 + .56 * near) * (1. - .54 * cliff);
    #endif
    // Only the compacted patches and river bank catch a short reflection.
    fieldGloss = near * (.163 * bare + .23 * zones.g) *
      smoothstep(-.17,.18, local.y - .72 * broken.x + .21 * tuftMark.g) * (1. - gravel);
  }
${FIELD_TRACK}
}`;
