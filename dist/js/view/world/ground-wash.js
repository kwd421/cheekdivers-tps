// Common pieces of the ground pass. vEarth is world space in metres,
// vTerrain packs normal and growth, vContact holds prop and track masks.
import { MEADOW } from "../../content/look/paint.js";
import { glslValue } from "../../engine/render/shader-basics.js";

// The host supplies the tint, sun and hemisphere terms in linear space.
export function screenedBed(pixel, { sun, sky, mask = (_, code) => code }) {
  return `  vec2 c = textureLod(riverShield,${pixel} * riverScreen,0.).rg;
  // A filtered flag below one means a bank or an empty neighbour.
  // Keep near intersections, distant silhouettes and all foreground.
  if (c.y < .99999 || c.x > 90. || vViewPosition.z <= c.x + max(.16,.01*c.x)) return false;
  vec2 p = vEarth.xz;
  vec4 zones = textureLod(groundMask,.5 + p*inverseField,0.);
  vec2 wide = textureLod(groundNoise,p/${glslValue(MEADOW.wide)},0.).rg - .5;
  vec2 local = textureLod(groundNoise,p/${glslValue(MEADOW.local)},0.).rg - .5;
  vec3 grass = meadowWash(p,wide,local);
  float sand = smoothstep(.13,.86,zones.g);
  vec3 bed = mix(grass,textureLod(tileBank,p*.2356,2.).rgb,sand);
  bed = mix(bed,fieldStone*.75,smoothstep(.16,.83,zones.r));
${mask("tint", "    bed *= mix(vColor.rgb,vec3(vColor.g),.88 * (1.-sand));")}
  vec3 light = vec3(.03);
${mask("sun", `    light += ${sun} * .34;`)}
${mask("sky", `    light += ${sky} * .17;`)}
  bed *= light;`;
}

export const FIELD_PREP = `  vec2 p = vEarth.xz;
  // Two scales of continuous variation. Vary the boundary itself instead
  // of putting a fuzzy square around each painted metre.
  vec2 wide = texture2D(groundNoise, p / ${MEADOW.wide.toFixed(1)}).rg - 0.5;
  vec2 local = texture2D(groundNoise, p / ${MEADOW.local.toFixed(1)}).rg - 0.5;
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
  float cliff = 1.0 - smoothstep(0.62, 0.90, slope.y + 0.14 * wide.x + local.y * 0.12);
  #ifdef REED_PAINT
  // Take derivatives before the material branches. Most of the field
  // has no rock or beach contribution at all, even along a dirt path.
  vec2 dx = dFdx(q), dy = dFdy(q);
  vec3 rock = vec3(0.), bank = vec3(0.);
  if (cliff > 0. || zones.r > .16) rock = textureGrad(tileRock,q,dx,dy).rgb;
  if (zones.g > .13) bank = textureGrad(tileBank,q*1.24,dx*1.24,dy*1.24).rgb;
  #else
  vec3 rock = texture2D(tileRock, q).rgb;
  vec3 bank = texture2D(tileBank, q * 1.24).rgb;
  #endif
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
  vec3 color = vec3(0.);`;

export const FIELD_STONE = `  #ifdef FIELD_PALETTE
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
  color = mix(color, rock, stone);`;

export const FIELD_TRACK = `  #ifdef FIELD_PALETTE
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
  return color * (1.0 - .24 * foot) * (1.0 + wide.x * 0.18 + local.x * 0.16);`;
