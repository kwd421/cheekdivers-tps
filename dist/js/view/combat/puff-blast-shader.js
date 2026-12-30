import * as THREE from "three";
import { cloudField } from "../../engine/render/cloud-field.js";
import { animeRealism } from "../../engine/core/scene-look.js";
import { fogSkyUniforms } from "../../engine/core/fog.js";
import { ParticleBatch } from "../../engine/particles.js";
import { standInWorld } from "../core/world-marks.js";

const UP = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1), pitch = new THREE.Quaternion();
export const outCubic = x => 1 - (1 - x) ** 3;
export const easeOutBack = t => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;

// Loose soil launches in clumps. After the initial kick, air resistance
// slows the outward motion and gravity pulls the heaviest folds down.
function ejectDirt(fx, b, p, t, near) {
  const age = t / (.56 + .18 * b.weight + .55 * b.yield);
  // Only the largest ground bursts spend spare slots. Reserve every
  // ordinary fold for the remaining hits, even in a catch-up frame.
  const count = Math.min(fx.spare, Math.round(2 * b.yield));
  if (!count || age >= 1 || b.shared || b.at.y - b.groundY > .55) return;
  fx.spare -= count;
  const drive = 1 - Math.exp(-9 * age);
  const radius = b.size * near;
  for (let i = 0; i < count; i++) {
    const seed = p.seed + i * 2.34, turn = p.angle + i * .76;
    const tilt = .84 + .48 * Math.sin(seed) + .48 * age;
    const q = fx.rotation.setFromAxisAngle(UP, -turn).multiply(pitch.setFromAxisAngle(Z, -tilt)).premultiply(b.tilt);
    const h = radius * drive * (1.02 + .35 * Math.cos(1.8 * seed) + .4 * i);
    const w = radius * (.15 * drive + .27 * age) * (1.34 - .44 * i);
    const at = fx.position.copy(UP).applyQuaternion(q).multiplyScalar(h * (.91 + .8 * age)).add(b.at);
    at.y -= radius * .76 * age * age;
    fx.plume.add(at, q, fx.scale.set(w, h * (.55 - .24 * age), 1.26 * w), b.plane, b.offset, age, seed, .78 - 4 * age, 1.3);
  }
}

// Broken arcs of condensation at the same front that flattens the grass.
// Leave all ordinary smoke slots free when multiple hits land together.
export function pressureMist(fx, b, u, radius) {
  const bands = 8;
  if (fx.spare < bands || u > .84 || b.at.y - b.groundY > 1) return;
  fx.spare -= bands;
  // The humid air turns white behind the pressure front, then catches up
  // as the front slows down. Keep the core visible through the near side.
  const trail = radius * (.36 + .64 * u);
  const height = b.size * (.12 + .20 * Math.sin(u * Math.PI));
  for (let i = 0; i < bands; i++) {
    const a = b.hotTurn + i * (Math.PI * 2 / bands);
    const q = fx.rotation.setFromAxisAngle(UP, -a).premultiply(b.tilt);
    const h = height * (.91 + .21 * Math.sin(3 * a + 6 * u));
    const at = fx.position.set(trail, h * (.64 + .42 * u), 0).applyQuaternion(q).add(b.at);
    at.y += b.groundY - b.at.y;
    fx.plume.add(at, q, fx.scale.set(.18 * trail, h, .53 * trail), b.plane, b.offset, u / .84, a, b.yield, 1.65);
  }
}

// Analytic travel: an outward pressure front slows, then the hotter
// crown rises away. Offset by age instead of integrating frame steps.
export function drawBillow(fx, blast, p, seconds, near) {
  const age = seconds / p.life, h = p.layer.height;
  const { weight, size } = blast, { i, ring } = p.layer;
  const rim = h > .8, skirt = h < .2, dir = fx.rotation.identity();
  const front = outCubic(Math.min(1, seconds / (.21 - .047 * weight)));
  const up = .21 + .79 * easeOutBack(Math.min(1, seconds / (.22 - .042 * weight)));
  const span = p.size * up * near;
  if (!weight) {
    const reach = .25 + .75 * front + (rim ? .94 : skirt ? .67 : -.18) * age;
    const at = fx.position.copy(p.position).multiplyScalar(reach);
    at.y = p.position.y * (.26 + .74 * front);
    at.addScaledVector(p.velocity, age * (.72 + .28 * age)).add(blast.at);
    if (near < 1) at.lerp(blast.muffin.position, 1 - near);
    const w = span * (1 + (rim ? .28 : -.12) * age);
    fx.scale.set(w, w * (skirt ? .51 : rim ? .91 - .24 * age : 1.12 + .33 * age), w);
    fx.cloud.add(at, dir, fx.scale, p.color, 1, age, p.seed, h);
    return;
  }
  if (skirt) ejectDirt(fx, blast, p, seconds, near);
  const at = fx.position.copy(p.position);
  const spread = outCubic(Math.min(1, seconds / .55));
  const rise = outCubic(age), roll = outCubic(Math.min(1, seconds / 2.5));
  const wind = age * (.48 + .13 * Math.sin(p.seed) + .98 * age);
  let heat;
  if (skirt) {
    // Roll loose dirt along the slope, then lift it away from the
    // surface. Even the first fold needs depth when seen edge-on.
    const push = outCubic(Math.min(1, seconds / (.38 + .38 * blast.yield)));
    // Two opposite folds of heavier dust trail the fast leading edge.
    const slow = i % 2;
    at.multiplyScalar(.18 + .83 * front + (1.78 - 1.2 * slow) * push + (.59 - .6 * slow) * roll + .35 * age);
    at.y = p.position.y * (.33 + .55 * spread + .22 * Math.sin(p.seed));
    at.applyQuaternion(blast.tilt);
    at.y += span * (.05 * roll + .2 * age * age) + (blast.groundY - blast.at.y) / Math.max(near, .01);
    dir.setFromAxisAngle(UP, -p.angle).premultiply(blast.tilt);
    const w = span * (.74 + .38 * spread + (.29 + .28 * slow) * roll);
    fx.scale.set(w * (.81 + .39 * roll), span * (.36 + .071 * i + .32 * rise), w * (1.42 + .24 * Math.sin(p.seed)));
    heat = 1.03 - seconds * 2.26;
  } else {
    // Hot gas narrows at its root while the head rolls out over it.
    // Stagger each fold to avoid a single rigid silhouette changing colour.
    const curl = spread * (.61 + .18 * Math.sin(p.seed)) + .44 * roll + .56 * age;
    at.multiplyScalar(.23 + .62 * front + (rim ? 1.44 : .54) * curl);
    at.y = p.position.y * (.05 + .39 * front + (rim ? .59 : .19) * spread + .45 * rise
      + blast.yield * (rim ? .69 : .31) * roll);
    at.addScaledVector(p.velocity, .43 * roll + age * (.65 + .45 * age));
    dir.setFromAxisAngle(UP, -p.angle + age * (rim ? 1.2 : -.79));
    const w = span * (1 + .09 * roll - .24 * age * age);
    if (!ring) {
      // Once the cap has gone the trunk rolls with the wind. Let the
      // lower edge peel clear of the scar before the smoke thins out.
      const drift = blast.yield * THREE.MathUtils.smoothstep(seconds, 2.5, 8);
      at.y = at.y * (.49 + .32 * age) * (1 - .41 * blast.yield * roll) + .77 * drift * size;
      at.x += .54 * size * drift;
      dir.premultiply(pitch.setFromAxisAngle(Z, -.92 * drift));
      fx.scale.set(w * (1 - .18 * rise), w * (.61 + .68 * rise + .54 * blast.yield * roll - .89 * drift), w * (1 - .22 * rise));
    } else if (rim) {
      fx.scale.set(w * (.81 + .55 * curl), w * (.76 + .042 * i + .35 * rise), w * (.84 + .49 * curl));
    } else {
      fx.scale.set(w * (1.03 + .22 * rise), w * (.8 + .15 * i + .38 * rise), w * (.95 + .2 * rise));
    }
    heat = 1.04 + .09 * weight - seconds * (1.62 - .19 * weight - .47 * blast.yield) - (rim ? .12 + .14 * spread : .12 * spread)
      + .127 * Math.sin(p.seed) - .088 * Math.cos(p.angle) * spread;
  }
  at.x += size * wind * (skirt ? .51 : rim ? 1.58 : .72 - .38 * blast.yield);
  at.z -= size * wind * .41;
  if (!skirt && blast.ventAt >= 0) {
    const dt = blast.age - blast.ventAt;
    const curl = dt * dt / (.32 + dt * dt);
    const gust = Math.min(3, size) * curl;
    // The outer folds get the updraft first. The sheltered root
    // stretches behind them, rather than detaching as a second cloud.
    const face = (p.position.x * blast.ventX + p.position.z * blast.ventZ) / Math.max(.1, size);
    const travel = gust * ((rim ? 2.05 : ring ? 1.85 : 1.47) - .61 * face);
    at.x += blast.ventX * travel;
    at.z += blast.ventZ * travel;
    at.y += gust * ((ring ? 1.09 + 1.04 * h : .94) + 1.52 * face);
    fx.scale.x *= 1 - .18 * curl;
    fx.scale.z *= 1 - .18 * curl;
    if (!ring) fx.scale.y *= 1 + .5 * curl;
  }
  at.multiplyScalar(near).add(blast.at);
  // The plume palette is procedural. Its free RGBA carries the plane at impact.
  fx.plume.add(at, dir, fx.scale, blast.plane, blast.offset, age, p.seed, heat, skirt ? 1.5 : 2);
}

// One lobe per instance. Age, seed and height are attributes, so the
// six bombs of a crossing run can be in six different phases in one draw.
// The sky's tiling field supplies both soft coverage and cauliflower edges.
export function billowMaterial(soft = false) {
  return new THREE.ShaderMaterial({
    name: "Rising cream", toneMapped: false, vertexColors: true, transparent: soft, depthWrite: !soft,
    uniforms: { field: { value: cloudField().texture }, animeRealism, ...fogSkyUniforms() },
    vertexShader: /* glsl */ `
      attribute vec4 fxData;
      uniform vec4 fogSky;
      uniform vec3 fogSunDir;
      flat varying vec4 vPhase;
      flat varying vec3 vHot;
      varying vec3 vLocal;
      varying vec3 vShade;
      void main() {
        float age = fxData.x;
        vec3 p = position;
        float ripple = sin(5.7 * p.x + fxData.y) * sin(6.4 * p.z + 3.0 * age) * cos(4.6 * p.y - age * 5.0);
        p *= 1.0 + ripple * (0.105 + 0.15 * age);
        if (fxData.w > 1.25 && fxData.w < 2.5) {
          p = position * (1.14 + ripple * (.042 + .052 * age));
          float lift = .5 + .5 * p.y;
          if (fxData.w < 1.75) {
            // Roll over the rim and flatten onto the terrain.
            p.y *= 1.06 - .24 * p.x + .48 * ripple;
            p.y += lift * .18 * sin(8. * p.x + fxData.y - age * 6.);
            p.z += .14 * lift * cos(6. * p.x + age * 3.);
          } else {
            float wave = sin(4. * p.z + fxData.y + age * 4.) * sin(4.2 * p.y - age * 10.);
            p.xz *= .95 + .1 * lift + .094 * wave;
            p.x += lift * (.22 - .16 * age + .18 * wave);
            p.y += .095 * sin(fxData.y + 5. * p.z + age * 6.) * lift;
          }
        } else if (fxData.w > 2.5) {
          // The base clings to the hull. The narrow tip curls as it separates.
          float h = .5 + .5 * p.y;
          p.xz *= 1.14 - .57 * h + .22 * ripple;
          p.x += h * (.44 * sin(fxData.y + 4.2 * h - 6. * age) + .34 * h);
          p.z += h * .36 * cos(fxData.y - 3. * h + age * 5.);
        }
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.);
        mat3 basis = mat3(instanceMatrix);
        vec3 n = normalize(basis * normal);
        if (fxData.w > 1.25 && fxData.w < 2.5) {
          vec3 axes = vec3(dot(basis[0],basis[0]), dot(basis[1],basis[1]), dot(basis[2],basis[2]));
          n = normalize(basis * (normal / max(axes, vec3(.000001))));
        }
        vec3 sun = mix(vec3(-.46, .86, .22), fogSunDir, fogSky.x);
        vShade = vec3(dot(n, sun), dot(normalMatrix * n, -normalize(mv.xyz)), 1.);
        ${soft ? "vShade.z = dot(color, instanceMatrix * vec4(p, 1.));" : ""}
        vLocal = ${soft ? "position" : "p"};
        vHot = color.rgb;
        vPhase = fxData;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D field;
      uniform vec4 fogSky;
      uniform vec3 fogHorizon, fogZenith;
      uniform bool animeRealism;
      flat varying vec4 vPhase;
      flat varying vec3 vHot;
      varying vec3 vLocal;
      varying vec3 vShade;
      void main() {
        float age = vPhase.x;
        vec2 uv = .276 * (vLocal.xy + vec2(.42, -.36) * vLocal.z)
          + vec2(vPhase.y, vPhase.y * .327 - .18 * age);
        vec2 clouds, roll;
        const bool large = ${soft ? "true" : "false"};
        bool mist = large && vPhase.w > 1.6 && vPhase.w < 1.75;
        // Skip fragments that the soft edge and the ground plane will
        // make transparent before sampling the four noise projections.
        if (large && (vShade.y <= (vPhase.w > 1.75 ? .16 : .1)
          || vShade.z <= (vPhase.w > 1.75 ? -.36 : -.91))) discard;
        if (large || vPhase.w > .5) {
          // Independent projections keep the curls from stretching into
          // parallel stripes when seen edge-on or from the drop camera.
          vec3 p = vLocal * (large ? vec3(.43) : vec3(.46,.28,.46));
          if (large && vPhase.w < 1.4) p.y *= 2.15;
          p += vec3(vPhase.y, .27 * vPhase.y - age * .56, vPhase.y * .63);
          if (large) {
            // Carry little curls out and back over the top of each rising fold.
            vec2 curl = vPhase.w < 1.75 ? vec2(.17,-.04) : vec2(.12,.255) - .26 * vLocal.yx * vec2(-1.,1.);
            p.xy -= curl * age;
            p.z += .14 * age;
            // Three orthogonal projections. A projection seen end-on
            // carries no weight, even on a rolling or tilted plume.
            vec3 axis = vLocal * vLocal;
            axis /= max(.01, axis.x + axis.y + axis.z);
            vec2 wind = texture2D(field, p.zx * .90 - .39 * p.y).rg - .5;
            vec2 a = texture2D(field, p.yz * 1.94 + .14 * wind).rg;
            vec2 b = texture2D(field, p.zx * 1.97 - .19 * wind.gr).rg;
            vec2 c = texture2D(field, p.xy * 2.02 + .155 * wind.gr).rg;
            clouds = a * axis.x + b * axis.y + c * axis.z;
            roll = .5 + .51 * (clouds.gr - .5) + .72 * wind;
          } else {
            vec2 warp = texture2D(field, p.xz * .86 + .12 * p.y).rg - .5;
            clouds = texture2D(field, p.xy + warp * .22).rg;
            roll = texture2D(field, p.zy * 1.44 + .22 * (clouds.gr - .5)).gr;
            clouds = .69 * clouds + .31 * (warp + .5);
          }
        } else {
          clouds = texture2D(field, uv).rg;
          roll = texture2D(field, uv * 1.64 + vec2(clouds.x * .12, age * .11)).gr;
        }
        float rim = 1.0 - clamp(vShade.y, 0., 1.);
        float density = .34 * clouds.x + .44 * clouds.y + .22 * roll.x;
        // Holes start on the thin edge and travel up. The contours break
        // into curls before the last wisps clear the line of fire.
        float cut = smoothstep(.49, .995, age) * 1.15 - .16;
        float body = density + .15 * (roll.y - .5) - rim * rim * .29 + .095 * vLocal.y;
        if (!large && vPhase.w > 2.5) {
          float tongue = .55 * density + .25 * roll.y + .20 * roll.x;
          // Rising cells cut their own tips out of the mesh, leaving the
          // root unbroken even when a hot fragment tears away at the top.
          cut = max(cut, .18 + .39 * vLocal.y + rim * .13);
          body = tongue - rim * .1 - .06 * age;
        } else if (large) {
          float ground = vPhase.w < 1.75 ? 1. : 0.;
          body = density + .24 * (roll.y - .5) - .4 * rim + .024 * vLocal.y;
          cut = .026 + .18 * rim + .067 * age + smoothstep(.51,1.16,age) * .43;
          // Open holes at the root first. The prevailing wind combs the
          // thinning top into strips while the lower dust rolls outwards.
          cut += (1. - ground) * smoothstep(.19,.71,age) *
            (.12 * (1. - smoothstep(-.7,.41,vLocal.y)) + .15 * (clouds.g - roll.y));
          cut += ground * (.075 * vLocal.x + .086 * age + .06 * abs(vLocal.z));
          if (vPhase.w < 1.4) cut += .068 + .28 * (roll.x - .5) + age * .16;
          cut += (1. - ground) * (.08 * vLocal.y + .06 * (roll.x - .5) + .22 * smoothstep(.62, 1., rim));
        } else if (vPhase.w > .5) {
          cut = max(cut, .047 + .33 * rim + .18 * age);
        }
        if (body < cut) discard;
        float l = .42 + .34 * vShade.x + .78 * (density - .5) + .14 * (roll.x - .5);
        float light = .5 * smoothstep(.26, .35, l) + .3 * smoothstep(.58, .68, l) + .2 * l;
        vec3 tint;
        if (mist) {
          tint = mix(vec3(1.65,1.29,.74), vec3(.87,.93,1.), smoothstep(.0,.39,age));
          tint *= .88 + .24 * clamp(.53 * light + .47 * l + .40 * (roll.x - .5), 0., 1.);
        } else if (large) {
          float fuel = vPhase.z + 1.28 * (density - .51) + .77 * (roll.y - .5)
            - .41 * rim - .27 * vLocal.y;
          float lit = clamp(.53 * light + .47 * l + .40 * (roll.x - .5), 0., 1.);
          float sun = smoothstep(.44,.88,lit);
          float up = smoothstep(-.4, .83, vLocal.y);
          float scatter = animeRealism ? fogSky.x : 0.;
          vec3 smoke;
          if (vPhase.w < 1.75) {
            float edge = smoothstep(-.5, .9, vLocal.x);
            fuel -= edge * 1.2 + .48 * abs(vLocal.z);
            float dust = clamp(.03 + .37 * lit + edge * .34 + .37 * vLocal.y + .18 * (roll.y-.5), 0., 1.);
            smoke = mix(vec3(.047,.026,.032), vec3(.85,.63,.39), dust * (.45 + .55 * dust));
          } else {
            smoke = mix(vec3(.026,.016,.035),vec3(.35,.255,.217), .39 * lit + .61 * sun * lit);
            smoke += vec3(.068,.059,.080) * up * lit;
          }
          // The shaded silhouette picks up the sky, the outer curls catch sunlight,
          // and light from the core travels up through the cooler cap.
          smoke += scatter * (.17 * fogZenith * up * (.36 + rim) + .16 * fogHorizon * rim * sun);
          float core = (1. - up) * (1. - rim) * smoothstep(.08,.26,age);
          if (vPhase.w > 1.75) smoke *= 1. - .6 * core;
          smoke = mix(smoke, mix(vec3(.46,.42,.43),fogHorizon,.43 * scatter), .43 * smoothstep(.29,.97,age));
          smoke += vec3(.395,.054,.006) * smoothstep(-.34,.29,fuel) * (1.17 - .55 * up);
          vec3 fire = mix(vec3(.79,.034,.003), vec3(1.38,.32,.006),smoothstep(.21,.55,fuel));
          fire = mix(fire,vec3(1.78,1.35,.48),smoothstep(.52,.92,fuel));
          fire += vec3(.06,.25,.59) * smoothstep(.91,1.45,fuel);
          tint = mix(smoke,fire,smoothstep(.115,.30,fuel));
        } else if (vPhase.w > .5) {
          // Incandescent pockets cool from the outside. Light the underside
          // of the rolling soot from the burning fuel, its top from the sky.
          float fuel = vPhase.z + 1.33 * (density - .54) + .63 * (roll.y - .5)
            - .21 * rim - .16 * vLocal.y;
          if (vPhase.w > 2.5) fuel = max(.26, fuel - .34 * (1. - smoothstep(.0,.19,body - cut)));
          float hot = smoothstep(.21, .28, fuel);
          vec3 soot = mix(vec3(.012,.009,.02), vec3(.08,.128,.187), .2 * light + .8 * clamp(l,0.,1.));
          soot += vec3(.293,.045,.033) * smoothstep(-.17,.29,fuel) * (.64 + .36 * rim);
          vec3 ember = mix(vec3(.723,.029,.007), vec3(.966,.272,0.), smoothstep(.26,.43,fuel));
          ember = mix(ember, vec3(.983,.745,.001), smoothstep(.44,.54,fuel));
          ember *= 1. + .55 * smoothstep(.43,.76,fuel);
          ember = mix(ember, vec3(2.,1.46,.82), smoothstep(.78,.96,fuel));
          tint = mix(soot, ember, hot);
          tint += vec3(.08,.1,.13) * smoothstep(.73,.99,rim) * light;
        } else {
          float heat = 1.0 - smoothstep(.26, .66, age + .48 * (density - .48) + vLocal.y * .045);
          vec3 caramel = mix(vec3(.56, .017, .002), vHot, .24 + .66 * light);
          vec3 fire = mix(caramel, vec3(1., .88, .19), light * (.57 + .32 * vPhase.z));
          fire = mix(fire, vec3(1., .99, .82), .52 * (1.0 - smoothstep(.0, .13, age)));
          vec3 shade = mix(vec3(.125, .036, .045), vec3(.25, .212, .29), smoothstep(.4, .93, age));
          vec3 steam = mix(shade, vec3(.98, .75, .51), light);
          steam += vec3(.64, .16, .012) * max(0., -vLocal.y) * (1. - age);
          tint = mix(steam, fire, heat);
          float seam = 1.0 - smoothstep(.022, .06, abs(density - .41 + .09 * vLocal.y));
          tint = mix(tint, vec3(1., .85, .24), .49 * heat * seam);
          tint += .24 * vec3(1., .68, .37) * (1. - smoothstep(0., .055, body - cut));
          tint = mix(tint, vec3(1., .88, .53), smoothstep(.75, .98, rim) * smoothstep(.27, .8, l) * .9);
          tint *= 1.0 - .38 * smoothstep(.68, .96, rim) * (1.0 - light);
        }
        float alpha = 1.;
        if (large) {
          alpha = smoothstep(.0, .33 + .23 * age, body - cut) * (1. - smoothstep(.58,1.,age));
          alpha *= smoothstep(-.12, .92, vShade.z + .38 * (roll.y - .5) + (vPhase.w < 1.75 ? .55 : 0.));
          if (mist) {
            alpha *= .88 * vPhase.z * (1. - age) * smoothstep(.1,.34,vShade.y)
              * (1. - smoothstep(.55,1.,abs(vLocal.z)));
          } else if (vPhase.w > 1.75) alpha *= smoothstep(.16,.54,vShade.y);
          else alpha *= (vPhase.w < 1.4 ? 1. : .89) * smoothstep(.11,.49,vShade.y) * (1. - smoothstep(.37,.98,abs(vLocal.x)));
        }
        gl_FragColor = vec4(tint, alpha);
        #include <colorspace_fragment>
      }`,
  });
}

// One shared batch. The alpha channel carries erosion progress here.
// Heavy bursts start at 2 so the wrapper can ignite on the first frame.
export function muffinBatch(group, map, count, inWorld) {
  const m = new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, depthTest: false, toneMapped: false });
  m.name = "Muffin to cream";
  m.onBeforeCompile = shader => {
    shader.uniforms.field = { value: cloudField().texture };
    shader.fragmentShader = "uniform sampler2D field;\n" + shader.fragmentShader
      .replace("#include <color_fragment>", "").replace("#include <map_fragment>", /* glsl */ `
      bool heavy = vColor.a > 1.5;
      float phase = heavy ? vColor.a - 2. : vColor.a;
      vec2 p = vMapUv - vec2(.46, .69);
      vec2 cloud = texture2D(field, vMapUv * .71 - vec2(0., phase * .22)).rg;
      vec2 uv = vMapUv;
      float life = .47 * cloud.x + .43 * cloud.y - .53 * length(p) + .25 * vMapUv.y;
      float edge = life - mix(-.52, 1.25, phase);
      if (heavy) {
        // Let one side and the paper cup give way first. The mouth and
        // eyes are the last two dark marks visible in the hot gas.
        float mask = length(p * vec2(1.66,1.74));
        float peel = smoothstep(.16,.67,mask + .26 * phase);
        vec2 curl = texture2D(field, vMapUv * 1.39 + .21 * cloud.gr - vec2(.03,.38) * phase).rg - .5;
        // Rock as one piece under pressure. Keep the face intact while
        // the hot lip peels into the upward current on one side.
        float roll = .16 - .30 * smoothstep(.02,.58,phase);
        uv += vec2(p.y,-p.x) * roll + (cloud - .5 + .53 * curl) * (.025 + .23 * phase) * peel;
        edge = .97 - mask - .34 * p.x + (cloud.y - .5 + .52 * curl.y) * (.31 + .61 * peel)
          - 1.25 * phase * phase - .295 * phase;
      }
      diffuseColor *= texture2D(map, uv);
      diffuseColor.a *= smoothstep(.0, heavy ? .28 : .115, edge);
      diffuseColor.rgb = mix(heavy ? vec3(1.43,.43,.06) : vec3(1., .89, .43), diffuseColor.rgb, smoothstep(.04, .38, edge));
    `);
  };
  const batch = new ParticleBatch(group, m, count, { fixed: true, order: 4 });
  m.customProgramCacheKey = () => "muffin-erode-v4";
  if (inWorld) standInWorld(m, 0, .54);
  return batch;
}

// Four-point star for the sparkles, drawn once.
export function starTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 - Math.PI / 2, r = i % 2 ? 7 : 31;
    ctx.lineTo(32 + Math.cos(a) * r, 32 + Math.sin(a) * r);
  }
  ctx.fill();
  return new THREE.CanvasTexture(canvas);
}
// The flash's disc, and the scorch: soot in a ragged disc with a few cracks
// (white, tinted by the material).
function canvasTexture(paint) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  paint(canvas.getContext("2d"));
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
export const discTexture = () => canvasTexture((ctx) => {
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.55, "rgba(255,255,255,1)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
});
export const scorchTexture = () => canvasTexture((ctx) => {
  // Single heat mark for the whole pool. Taper ash in streaks away from
  // the point of contact, using the same breakup as the airborne plume.
  const raster = ctx.createImageData(128, 128), pixels = raster.data;
  const field = cloudField().texture.image;
  for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) {
    const a = Math.atan2(y - 64, x - 64), r = Math.hypot(x - 64, y - 64) / 64;
    const i = 4 * (128 * y + x), j = 4 * (field.width * y + x);
    const fine = field.data[j + 1] / 255 - .5;
    const ray = .52 + .29 * Math.cos(a * 29 + fine * 2) + .19 * Math.sin(a * 13 + r * 4);
    const char = r * (1.49 - .47 * ray) + .37 * fine;
    pixels[i] = 26 + 52 * r;
    pixels[i + 1] = 17 + 27 * r;
    pixels[i + 2] = 25 + 8 * r;
    pixels[i + 3] = 350 * Math.min(1, (1 - r) * 6) * Math.max(0, 1 - char * char);
  }
  ctx.putImageData(raster, 0, 0);
});
