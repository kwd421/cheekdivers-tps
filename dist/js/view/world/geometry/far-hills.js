import * as THREE from "three";
import { gouache } from "../../../engine/core/scene-look.js";
import { RIDGE_DEPTH, RIDGE_PAINT } from "../gouache.js";
import { material } from "../../../engine/world/materials.js";
import { mesh } from "../../../engine/world/geometry/primitives.js";
import { random } from "../../../engine/lib/math/scalar.js";
import { noise2 } from "../../../content/maps/mapgen/field-kit.js";
import { niloToon } from "../../../engine/render/actors/nilo-toon.js";

// The far hills of a field's terrain record (`terrain.farHills`,
// content/maps/mapgen/field-edge.js addFarHills): one faceted ring sheet in
// the terrain's colour, one draw. A ring's height across it is a rounded
// bump, along it a crest line of a few waves from its seed; the sheet stands
// where the highest ring is. Its inner edge goes down under the base (no gap
// at the field's corners). No shadows, no ground flags (nothing walks, casts
// or is picked on it).
const STEP_DEG = 2, STEP_M = 12;

// The towers and ridges share a draw. Incise the skyline of a ridge,
// keeping its original bounds. Vertical beds and rock faces use the same
// sun, air and noise field as the terrain in front of them.
function ridgeMaterial(seaLevel) {
  const m = new THREE.MeshToonMaterial({ vertexColors: true });
  m.customProgramCacheKey = () => "field-ridge";
  m.onBeforeCompile = shader => {
    shader.uniforms.gouache = gouache;
    shader.uniforms.shelfY = { value: seaLevel ?? -10000 };
    const varying = "uniform bool gouache; varying vec3 vRidge;\nuniform float shelfY;\n";
    shader.vertexShader = varying + "uniform bool animeRealism;\nuniform float fogFar;\n" +
      shader.vertexShader.replace("#include <begin_vertex>", `
        #include <begin_vertex>
        // The batch retains vertex colours. Its opaque alpha channel
        // tags ridges, glazing and solid trim in the same draw.
        vRidge = vec3(vColor.a,position.y,position.y-shelfY);
        vColor.a = 1.;
        float valley = 0.;
        if (animeRealism && vRidge.x > .5) {
          float rise = smoothstep(5.,43.,position.y);
          float spur = sin(dot(position.xz, vec2(.061,.084))) + .42 * sin(dot(position.xz,vec2(-.173,.153)));
          float terrace = (position.y + 3.4 * spur) / 13.;
          valley = 8. * spur;
          transformed.y += (1. - rise) * smoothstep(-6.,13.,position.y) * 3.2 * spur;
          transformed.y -= rise * (3. + 6. * smoothstep(-.28,.61,spur)
            + 10. * (fract(terrace) - smoothstep(.18,.84,fract(terrace))));
          vRidge.y = transformed.y;
        }
        if (vRidge.x > .5) {
          vRidge.z = transformed.y - shelfY;
          transformed.y = max(transformed.y, shelfY - .15);
        }`);
    shader.fragmentShader = varying + shader.fragmentShader.replace("#include <normal_fragment_begin>", `
      #include <normal_fragment_begin>
${RIDGE_PAINT}
      if (animeRealism && vRidge.x > .5) {
        vec2 wall = vec2(dot(vCloudShadowXZ,vec2(.83,.62)), vRidge.y - dot(vCloudShadowXZ,vec2(.12,-.18)));
        vec2 fold = texture2D(cloudShadowMap, wall * vec2(.0041,.0067)).rg - .5;
        // Recover the slope after cutting the terrace. Rock faces break
        // sharply while the thin band of grass on each ledge stays soft.
        vec3 plane = normalize(cross(dFdx(-vViewPosition),dFdy(-vViewPosition)));
        normal = normalize(mix(normal,plane,.81));
        float slope = 1. - saturate(dot(normal,viewMatrix[1].xyz));
        float exposed = smoothstep(.09,.38, slope + .004 * vRidge.y + .48 * fold.x);
        float face = smoothstep(-.15,.11, fold.y - .74 * slope + .29 * fold.x);
        vec3 stone = mix(vec3(.071,.132,.205),vec3(.50,.51,.47),face);
        vec3 turf = mix(vec3(.033,.149,.123), vec3(.238,.401,.115), smoothstep(-.16,.24,fold.y));
        diffuseColor.rgb = mix(turf, stone, exposed) * (1. + .93 * fold.x);
      } else if ((animeRealism || gouache) && vRidge.x > .1 && vRidge.x < .5) {
        // Sunlit returns at the concrete piers and cool, recessed glazing.
        // Average the bays as soon as a pixel covers a storey.
        vec3 wall = normalize(cross(dFdx(-vViewPosition),dFdy(-vViewPosition)));
        normal = normalize(mix(normal, wall, .88));
        vec2 bays = vec2(vCloudShadowXZ.x + vCloudShadowXZ.y, vRidge.y) / vec2(4.5, 4.1);
        vec2 aa = clamp(fwidth(bays), .015, 1.);
        vec2 field = abs(fract(bays) - .5);
        vec2 pane = mix(1. - smoothstep(vec2(.41,.32)-.5*aa, vec2(.41,.32)+.5*aa, field),
                        vec2(.82,.64), smoothstep(.32,.92,aa));
        float lit = smoothstep(.2,.81, .5 + .5*sin(.053 * (vCloudShadowXZ.x - vCloudShadowXZ.y) + .08 * vRidge.y));
        vec3 paint = diffuseColor.rgb;
        vec3 glass = paint * mix(vec3(.29,.39,.52), vec3(.70,.87,.95), lit);
        diffuseColor.rgb = mix(mix(paint,vec3(.86,.85,.78),.46),glass,pane.x*pane.y);
      }`);
    // The shelf shares the hills' draw. Use the signed height below the
    // surface for the shallows instead of simulating waves past the map.
    shader.fragmentShader = shader.fragmentShader.replace("#include <fog_fragment>", `
      #include <fog_fragment>
      #ifdef USE_FOG
        if (shelfY > -9999. && cameraPosition.y > 30. && vRidge.x > .5) {
          vec2 tide = texture2D(cloudShadowMap, vCloudShadowXZ * vec2(.012,.019)).gr - .5;
          float depth = -vRidge.z + dot(tide,vec2(3.7, 2.3));
          vec3 water = mix(vec3(.60,.88,.84),vec3(.37,.67,.78),smoothstep(-1.,13.,depth));
          float glint = 1. - smoothstep(.15, 1.3 + .25 * fwidth(depth), abs(depth));
          water = mix(water,vec3(.99,.97,.89),(.62 + .83 * tide.x) * glint);
          vec3 horizon = reedlineFogColour(fogColor,vFogDir,1.);
          vec3 shelf = horizon * mix(water * (1. + .07*tide.y),vec3(1.),fogFactor);
          gl_FragColor.rgb = mix(gl_FragColor.rgb,shelf,smoothstep(-2.1,.25,depth) * smoothstep(30.,110.,cameraPosition.y));
        }
      #endif`);
    shader.vertexShader = shader.vertexShader.replace("#include <fog_vertex>", `
      #include <fog_vertex>
      #ifdef USE_FOG
        float range = vFogDepth;
        float depth = length(mvPosition.xyz);
${RIDGE_DEPTH}
        if (animeRealism) {
          // The off-map sheet is entirely beyond the gameplay fog. Keep
          // successive ranges distinct as they sink into the valley mist.
          float layer = depth / (depth + fogFar);
          float foot = 1. - smoothstep(-8.,32.,vRidge.y + valley);
          float air = .19 + .52 * layer + .21 * foot;
          air += .49 * (1. - smoothstep(-18.,9.,vRidge.y + valley * .4));
          vFogDepth = min(vFogDepth, fogFar * air);
        }
        // Ground fog is cleared on descent. Keep successive islands legible,
        // but lose the last ring before it reaches the far clip plane.
        if (shelfY > -9999. && cameraPosition.y > 37.) {
          float above = smoothstep(37.,159.,cameraPosition.y);
          float seaMist = .17 + .57 * smoothstep(335.,760.,length(position.xz));
          seaMist += .87 * smoothstep(560.,904.,depth);
          float air = max(.98 * range, mix(fogNear, fogFar, seaMist));
          vFogDepth = mix(vFogDepth, air, above);
        }
      #endif`);
  };
  return niloToon(m);
}

// A line of offset ridges with overlapping spurs and sharper high points.
// Sample in whole turns to make the first and last columns agree. The
// same sheet and the same draw carry the grassy foothills and exposed rock.
function ridge(seed, r, h, w) {
  const rng = random(seed);
  const [p, q, l, t, k, b, v] = Array.from({ length: 7 }, () => rng() * Math.PI * 2);
  const folds = 3 + Math.floor(rng() * 5);
  return (d, a) => {
    const u = (d - r) / w + .17 * Math.sin(a * folds + q) + .08 * Math.sin(a * 17 + p);
    if (Math.abs(u) >= 1) return 0;
    // Broad hanging valleys, offset ribs and a shallow saddle between
    // neighbouring peaks. Short folds taper into the gentler foothills.
    const angle = a + .047 * u + .012 * Math.sin(a * 9 + t);
    const arch = .61 + .16 * Math.sin(folds * angle + p) + .12 * Math.sin(3 * angle + b);
    const ridge = .13 * Math.cos(13 * angle + l) + .073 * Math.sin(25 * angle + k);
    const spine = .043 * Math.abs(Math.sin(31 * angle + v)) + .018 * Math.cos(74 * angle + b);
    const slope = 1 - u * u;
    return h * (arch + ridge * slope + spine * slope * slope) * slope * slope;
  };
}
// Beyond the playing field, append only broad faces and skyline breaks to
// the same sheet. ELF 11 glass and steel, 37 cool concrete and red bands.
// Vertical fog fades each base into the foot of the ridge in front of it.
function skyline(blocks, base, position, colors, index) {
  const wall = new THREE.Color();
  for (const { kind, x, z, width, top, facade } of blocks) {
    const round = kind !== "tower", count = round ? 16 : 4;
    const glazing = facade === "spire" || width % 2 ? "#40cae7" : "#8db4c2";
    const level = (y, radius, paint, dx, dz) => {
      const k = position.length / 3;
      wall.set(paint);
      for (let i = 0; i < count; i++) {
        const a = Math.PI * 2 * (i + .5) / count, r = width * radius * (round ? .5 : Math.SQRT1_2);
        position.push(x + dx + r * Math.cos(a), y, z + dz + r * Math.sin(a));
        const value = .61 + .39 * THREE.MathUtils.smoothstep(y, 0, top);
        colors.push(wall.r * value, wall.g * value, wall.b * value, !round && paint === glazing ? .25 : 0);
      }
      return k;
    };
    const section = (bottom, top, r0, r1, paint, dx = 0, dz = 0, edge = paint) => {
      const low = level(bottom, r0, paint, dx, dz), high = level(top, r1, edge, dx, dz);
      for (let i = 0; i < count; i++) {
        const j = (i + 1) % count;
        index.push(low+i, high+i, low+j, low+j, high+i, high+j);
      }
      return high;
    };
    const lid = rim => {
      for (let j = 1; j < count - 1; j++) index.push(rim, rim+j+1, rim+j);
    };
    let rim;
    if (kind === "cooler") {
      const neck = top * .73;
      section(base, top * .47, 1.22, .78, "#537387", 0, 0, "#8bb1c3");
      section(top * .47, neck, .78, .69, "#8bb1c3", 0, 0, "#a9bfce");
      section(neck, top - 3, .69, .79, "#a9bfce", 0, 0, "#86a6b8");
      section(top - 3, top, .84, .84, "#507689", 0, 0, "#f7fefe");
      // The cooling towers have open throats, especially visible on descent.
      section(top, top - .8, .84, .73, "#d9e5df", 0, 0, "#8da6af");
      rim = section(top - .8, neck + 1, .73, .61, "#577686", 0, 0, "#233649");
    } else if (kind === "stack") {
      section(base, top - 40, 1.32, .97, "#8bb4c1");
      for (let i = 0; i < 5; i++) rim = section(top-40+i*8, top-32+i*8, .97, .97, i%2 ? "#cb787f" : "#d3e8f1");
    } else {
      let y = base;
      const tier = (end, r0, r1, paint) => {
        rim = section(y, end, r0, r1, paint);
        lid(rim);
        y = end;
      };
      // A low waterfront block and a roof garden step down towards the bay.
      // Stagger both storeys so the podiums never share a coplanar surface.
      const d = Math.hypot(x, z) || 1, off = .34 * width / d;
      const deck = 10 + .08 * top + .017 * width + .0002 * x;
      lid(section(base, deck, 1.52, 1.33, glazing, -x * off, -z * off, "#8aabad"));
      lid(section(deck, deck + 1.5, 1.38, 1.38, "#bdd9da", -x * off, -z * off, "#95b8a7"));
      if (facade === "spire" || facade === "slab") {
        tier(top * .66, 1.1, .85, glazing);
        tier(y + 2, .89, .89, "#d5faf7");
        tier(top, .84, .69, glazing);
        tier(top+2, .73, .73, "#99b7bf");
        if (facade === "spire") {
          tier(top+6, .59, .59, "#addadd");
          tier(top+19, .067, .03, "#d3e8f1");
        }
      } else if (facade === "fins") {
        tier(top, 1, 1, glazing);
        tier(top+2, 1.04, 1.04, "#95afc1");
        for (const side of [-1,1]) for (let i = -2; i <= 2; i++) {
          const p = width * .193 * i, f = width * .49 * side;
          section(base, top, .06, .06, "#d5faf7", p, f);
          section(base, top, .06, .06, "#d5faf7", f, p);
        }
      } else {
        tier(top - 40, 1, 1, glazing);
        for (let i = 0; i < 8; i++) {
          tier(y+1.24, 1.023, 1.023, "#d5faf7");
          tier(y+3.76, 1, 1, glazing);
        }
        tier(top+2, 1.04, 1.04, "#f6fcfe");
        tier(top+6, .63, .63, "#91acc3");
      }
      if (facade !== "spire") {
        const u = facade === "terrace" ? .58 : facade === "slab" ? .67 : .95;
        const r = u * width;
        lid(section(y, y+3, u*.44, u*.44, "#345677", -.18*r, .18*r, "#6a8d9b"));
        lid(section(y+3, y+4, u*.48, u*.48, "#97b9ca", -.18*r, .18*r, "#deeeeb"));
        lid(section(y, y+1, u*.27, u*.27, "#243953", .23*r, -.21*r, "#486583"));
      }
    }
    if (round) lid(rim);
  }
}

export function farHills(parent, { base, inner, rings, rock, skyline: blocks }, color, seaLevel) {
  const crests = rings.map(([r, h, w, seed]) => {
    if (rock) return { r, h, w, sample: ridge(seed, r, h - base, w) };
    const rng = random(seed), waves = [1, 2, 3].map((k) => [3 + k * 2 + Math.floor(rng() * 4), rng() * 6.283, 0.5 / k]);
    return { r, h, w, line: (a) => 0.62 + 0.38 * waves.reduce((s, [n, p, k]) => s + k * Math.sin(a * n + p), 0) / 0.9167 };
  });
  const shelf = rock && Number.isFinite(seaLevel) ? noise2(rings[0][3]) : null;
  const edge = shelf ? inner * .74 : inner;
  const outer = Math.max(...crests.map(({ r, w }) => r + w)) + (shelf ? 155 : 0);
  const A = shelf ? 352 : rock ? 640 : Math.round(360 / STEP_DEG);
  const R = Math.ceil((outer - edge) / (shelf ? 16 : STEP_M));
  const heightAt = (d, a) => crests.reduce((y, { r, h, w, line, sample }) => {
    if (sample) return Math.max(y, sample(d, a));
    const t = (d - r) / w;
    return Math.max(y, Math.abs(t) < 1 ? (h * line(a) - base) * (1 - t * t) ** 1.5 : 0);
  }, 0);
  const position = [], colors = [], low = new THREE.Color(color), high = new THREE.Color(rock ?? color);
  const tint = new THREE.Color();
  for (let i = 0; i < (rock ? A : A + 1); i++) for (let j = 0; j <= R; j++) {
    const a = ((i + (shelf && j%2 ? .43 : 0)) / A) * Math.PI * 2;
    const t = j / R, d = edge + (shelf ? t * (.62 + .38*t) : t) * (outer - edge);
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    let y = base + (j ? heightAt(d, a) : -10);
    if (shelf) {
      // Offset the spurs across the contour. Low ridges emerge as broken
      // chains with tidal cuts, not a second circular rim around the coast.
      const inlet = shelf((x + .47*z) / 102, z / 63, 3);
      const swell = shelf(x/183, z/173, 2);
      const spur = heightAt(d + inlet*123, a);
      const island = seaLevel - 7 + 76*inlet + 41*swell;
      const rockY = Math.max(island, base + spur - 8 + 38*swell);
      y = THREE.MathUtils.lerp(seaLevel - 16, rockY, THREE.MathUtils.smoothstep(d,edge+9,edge+67));
      if (blocks && Math.abs(d - inner - 60) < 117) {
        let pad = 1, town = 0;
        for (const b of blocks) {
          const urban = b.kind === "tower";
          const r = b.width + (urban ? 28 : 6);
          const dst = (x-b.x)**2 + (z-b.z)**2;
          const t = THREE.MathUtils.smoothstep(dst, r*r, (r+37)**2);
          pad = Math.min(pad, t);
          if (urban) town = Math.max(town, 1 - t);
        }
        // A continuous bank under the staggered waterfront, above the surf.
        const bed = THREE.MathUtils.lerp(seaLevel + 5 + 3*swell, 7 + 3*swell, town);
        y = THREE.MathUtils.lerp(bed, y, pad);
      }
    }
    position.push(x, y, z);
    if (rock) {
      const height = THREE.MathUtils.smoothstep(y + 6 * Math.sin(a * 47), 18, 64);
      const far = THREE.MathUtils.smoothstep(d, inner, outer);
      tint.copy(low).lerp(high, Math.min(1, .32 + height * .62 + far * .24));
      tint.multiplyScalar(.77 + .29 * far + .16 * height);
      colors.push(tint.r, tint.g, tint.b, 1);
    }
  }
  const index = [];
  for (let i = 0; i < A; i++) for (let j = 0; j < R; j++) {
    const k = i * (R + 1) + j, n = rock && i === A - 1 ? j : k + R + 1;
    index.push(k, n, k + 1, n, n + 1, k + 1); // facing up
  }
  if (rock && blocks?.length) skyline(blocks, base, position, colors, index);
  let geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  if (rock) geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 4));
  geometry.setIndex(index);
  if (!rock) geometry = geometry.toNonIndexed();
  geometry.computeVertexNormals();
  const hills = mesh(geometry, rock ? ridgeMaterial(seaLevel) : material(color), parent);
  hills.name = "Far hills";
  // Keep the ring behind the field and its hulls in the opaque queue.
  hills.renderOrder = 1;
  hills.castShadow = hills.receiveShadow = false;
  return hills;
}
