import { PAINT_STYLE } from "../../engine/core/scene-look.js";
import { MEADOW_PAINT, PAINTED_TURF } from "./gouache.js";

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
  vec2 c = textureLod(riverShield,gl_FragCoord.xy * riverScreen,0.).rg;
  // A filtered flag below one means a bank or an empty neighbour.
  // Keep near intersections, distant silhouettes and all foreground.
  if (c.y < .99999 || c.x > 90. || vViewPosition.z <= c.x + max(.16,.01*c.x)) return false;
  vec2 p = vEarth.xz;
  vec4 zones = textureLod(groundMask,.5 + p*inverseField,0.);
  vec2 wide = textureLod(groundNoise,p/154.,0.).rg - .5;
  vec2 local = textureLod(groundNoise,p/13.,0.).rg - .5;
  vec3 grass = meadowWash(p,wide,local);
  float sand = smoothstep(.13,.86,zones.g);
  vec3 bed = mix(grass,textureLod(tileBank,p*.2356,2.).rgb,sand);
  bed = mix(bed,fieldStone*.75,smoothstep(.16,.83,zones.r));
  #ifdef USE_COLOR
    bed *= mix(vColor.rgb,vec3(vColor.g),.88 * (1.-sand));
  #endif
  vec3 light = vec3(.03);
  #if NUM_DIR_LIGHTS > 0
    light += directionalLights[0].color * .34;
  #endif
  #if NUM_HEMI_LIGHTS > 0
    light += hemisphereLights[0].skyColor * .17;
  #endif
  bed *= light;
  gl_FragColor = linearToOutputTexel(vec4(bed,1.));
  return true;
}
#endif

vec3 fieldAlbedo() {
  vec2 p = vEarth.xz;
  // Two scales of continuous variation. Vary the boundary itself instead
  // of putting a fuzzy square around each painted metre.
  vec2 wide = texture2D(groundNoise, p / 154.0).rg - 0.5;
  vec2 local = texture2D(groundNoise, p / 13.0).rg - 0.5;
  // A raked, hand-length texture in world space. Warp the strokes with
  // the broad patches so the same group never marches across a clearing.
  vec2 ink = vec2(.79 * p.x + .61 * p.y, .79 * p.y - .61 * p.x);
  vec3 stroke = texture2D(fieldMarks, ink * .112 + wide * .23 + local * .043).rgb - .502;
  vec4 grain = texture2D(groundNoise, ink / vec2(4.5, 3.2) + local * .14) - .5;
  vec2 broken = grain.rg;
  vec2 shift = wide * 1.14 + local * .96 + broken * .54 + stroke.xy * .26;
  vec4 zones = texture2D(groundMask, vec2(0.5) + (p + shift) * inverseField);
  vec3 slope = abs(normalize(vTerrain.xyz));
  // Shade cliff faces vertically. The seams follow the facing of the
  // rock, so a metre of stone does not stretch up a whole escarpment.
  vec2 q = (p + shift * 0.48) * 0.19;
  vec3 rock = texture2D(tileRock, q).rgb;
  float cliff = 1.0 - smoothstep(0.62, 0.90, slope.y + 0.14 * wide.x + local.y * 0.12);
  #ifdef FIELD_PALETTE
  float bedding = .0;
  float ledge = .0;
  vec3 facet = normalize(cross(dFdx(vEarth), dFdy(vEarth)));
  #endif
  if (cliff > 0.001) {
    // Fold the strata with the rock instead of repeating horizontal bands.
    vec2 wall = vec2(0.62 * p.x - 0.79 * p.y, vEarth.y + 0.14 * p.x + 0.18 * p.y);
    vec2 strata = texture2D(groundNoise, wall / vec2(82.0, 39.0) + wide * 0.056).rg;
    vec3 xSide = texture2D(tileRock, vEarth.zy * vec2(0.17, 0.27)).rgb;
    vec3 zSide = texture2D(tileRock, vEarth.xy * vec2(0.17, 0.27)).rgb;
    vec3 wallColor = mix(zSide, xSide, smoothstep(0.25, 0.75, slope.x));
    float fold = strata.x * 0.69 + strata.y * 0.31 + local.x * 0.052;
    float vein = smoothstep(0.32, 0.36, fold) + smoothstep(0.61, 0.66, fold);
    rock = mix(rock, wallColor * (0.54 + 0.29 * vein + 0.22 * strata.y), cliff);
    #ifdef FIELD_PALETTE
    // Intersect the tilted beds with upright joints. Ground brush marks
    // stretched over a nearly vertical face used to read as long streaks.
    vec2 jointUV = vec2(p.x + .37 * p.y, p.y - .31 * p.x) + vEarth.y * vec2(.23, -.16);
    vec2 joint = texture2D(groundNoise, jointUV / 28. + strata * .06).rg - .5;
    joint += (strata.yx - .5) * vec2(.35,.2);
    float layer = fold + .16 * joint.y;
    float panel = smoothstep(-.075, -.04, joint.x) + smoothstep(.08, .12, joint.x);
    float seam = (1. - smoothstep(.0, .024, abs(layer - .46))) * smoothstep(-.21, .12, joint.y);
    bedding = .11 * panel + .13 * smoothstep(.37, .4, layer) + .1 * smoothstep(.58, .61, layer) - .095 * seam;
    // Keep a lit lip above each split, fading the fine strata in the distance.
    float bed = fract(wall.y * .39 + .83 * strata.y + .64 * joint.x - .22 * joint.y + .5) - .5;
    float lip = 1. - smoothstep(.02,.15,abs(bed+.105));
    float crack = 1. - smoothstep(.005,.04, min(abs(joint.x+.06),abs(joint.x-.10)));
    float cut = smoothstep(.38,.66,fold - .44 * joint.x + .21 * joint.y);
    ledge = cut * (lip - 1. + smoothstep(.01,.10,abs(bed))) - .64 * crack * smoothstep(.43,.72,strata.y);
    ledge *= 1. - smoothstep(50.,115.,vViewPosition.z);
    bedding += .19 * ledge + .17 * joint.y;
    bedding += .16 * abs(facet.y) - .06 * abs(facet.z);
    #endif
  }
  vec3 bank = texture2D(tileBank, q * 1.24).rgb;
  float clump = smoothstep(-.17, .21, local.x + .61 * wide.y);
  float blade = stroke.x * (.26 + .68 * clump);
  float sweep = stroke.y * (.89 + .54 * local.x - .38 * wide.y) + .24 * broken.x;
  float grit = max(0., -stroke.z) * smoothstep(-.21, .19, wide.y - .88 * local.x);
  float shade = vContact.x * (0.90 + 0.40 * local.y);
  float fringe = 1.33 * local.x + 1.18 * broken.y + .81 * stroke.x;
  float foot = smoothstep(.16, .94, vContact.y + fringe * vContact.y * (1. - vContact.y));
  foot *= .79 + .21 * clump;
  float track = zones.a * (1.0 + local.x * .43 + .39 * sweep);
  float worn = smoothstep(0.18, 0.83, track);
  float shoulder = max(foot, 1. - smoothstep(.38,.94, max(zones.b, worn)));
  float rim = smoothstep(.13,.81,zones.b + fringe * zones.b * (1. - zones.b));
  float stone = max(cliff, smoothstep(.16, .83, zones.r));
  rock *= vec3(0.91, 1.08, 1.38);
  vec3 color = vec3(0.);
  // The painted palette already supplies grass, yard and trail colours.
  // Skip the four original tile reads when that palette is active.
  #ifdef FIELD_PALETTE
  if (gouache) {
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
  #ifdef FIELD_PALETTE
  rock = mix(fieldStone * (.60 + .97 * rock.g), rock, .36);
  rock *= 1. + (.34 * sweep - .28 * grit) * (1. - cliff);
  if (cliff > .001) {
    vec3 limestone = mix(vec3(.56,.64,1.28), vec3(1.01,.89,1.15), smoothstep(.19,.61,bedding + slope.y * .54));
    vec3 faceStone = limestone * fieldStone * max(.23, .26 + bedding + .30 * slope.y + .45 * rock.g);
    float moss = smoothstep(.51,.86,slope.y + .23 * ledge + .19 * broken.y);
    rock = mix(rock, mix(faceStone, fieldMeadow * .80, moss), cliff);
  }
  #else
  rock *= 1. + .34 * sweep - .28 * grit;
  #endif
  bank *= 1. + .37 * sweep - .51 * grit;
  color = mix(color, bank, smoothstep(0.13, 0.86, zones.g));
  color = mix(color, rock, stone);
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
  #ifdef FIELD_PALETTE
  // The lightly pressed strip survives at a distance. Its tread fades
  // before one repetition is smaller than two pixels.
  float stride = (p.x + p.y) * 5.1;
  float detail = 1.-smoothstep(.16,.5,fwidth(stride));
  float lateral = (vContact.z-.5)*8. + .055 * local.x;
  float tire = abs(abs(lateral) - .83);
  float grooves = smoothstep(.16,.32,abs(fract(stride + .29 * lateral) - .5));
  float rut = (1.-smoothstep(.086,.17,tire)) * vContact.w;
  if (animeRealism) fieldHeight -= .032 * rut;
  vec3 packedSoil = animeRealism ? vec3(.1559, .1070, .0273) : fieldGrit;
  color = mix(color, packedSoil, rut*(.45+.22*grooves*detail+.26*stroke.y));
  color *= 1. - .31 * vContact.x * smoothstep(.15,.86,zones.b);
  #endif
  return color * (1.0 - .24 * foot) * (1.0 + wide.x * 0.18 + local.x * 0.16);
}`;
