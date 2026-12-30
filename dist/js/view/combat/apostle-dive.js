import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { random, smooth } from "../../engine/lib/math/scalar.js";
import { diveHeight, diveOffset } from "../../content/combat/support-pod.js";
import { APOSTLE_LOOK } from "../../content/fx/reinforce-pod.js";
import { cloudField } from "../../engine/render/cloud-field.js";
import { animeRealism } from "../../engine/core/scene-look.js";
import { settings } from "../../rules/settings/settings.js";
import { jetExhaust } from "./flyover-view.js";
import { fillModelSlots } from "../../engine/world/model-slots.js";
import { cylinder, box } from "../../engine/world/geometry/primitives.js";
import { assembly } from "../world/geometry/props.js";
import { STEEL, INSET, SIGNAL, EDGE, DEEP, LAMP } from "../world/geometry/factory-paint.js";
import { celShade } from "../actors/sd-toon.js";

// One torn patch of earth, in the landing tangent plane. The two high
// points are under the actual hands. Beyond them the bank breaks into
// short cuts and scattered chips instead of following a circular crest.
const palmX = .372, palmZ = .276;
function dirtRim() {
  const p = [], colors = [], index = [], next = random(1317);
  const [shadow, earth, sun] = APOSTLE_LOOK.rim.map(c => new THREE.Color(c));
  const soil = shadow.clone().lerp(earth, .37), broken = earth.clone().lerp(sun, .24);
  const add = (x, y, z, color) => {
    p.push(x, y, z);
    color.toArray(colors, colors.length);
  };
  const turn = 2 * Math.PI;
  const count = 48;
  add(0, .012, 0, shadow);
  for (let i = 0; i < count; i++) {
    const a = (i + next() * .43) * turn / count, x = Math.sin(a), z = Math.cos(a);
    const cut = .026 * Math.sin(3 * a) + .044 * (next() - .5);
    const lip = .396 + cut, edge = .51 + cut + next() * .155;
    const lift = .023 + next() * .053;
    const b = 1 + i * 4, c = 1 + ((i + 1) % count) * 4;
    add(x * .27, .012, z * .27, shadow);
    add(x * lip, lift, z * lip, soil);
    add(x * (lip + .052), lift * .84, z * (lip + .052), next() < .4 ? soil : earth);
    add(x * edge, -.029, z * edge, soil);
    index.push(0, b, c);
    for (let j = 0; j < 3; j++) index.push(b+j, b+j+1, c+j+1, c+j+1, c+j, b+j);
  }
  // Broken sod has a broad tilted fracture face and a buried, darker foot.
  // All blocks and crumbs share the bank's geometry, palette and shadows.
  function chip(x, z, rx, rz, height, lean, light) {
    const side = 5 + Math.floor(next() * 3), angle = next() * turn;
    const top = p.length / 3, slope = (next() - .5) * .54;
    add(x, height, z, light);
    for (let i = 0; i < side; i++) {
      const a = angle + turn * (i + next() * .34) / side;
      const s = Math.sin(a), c = Math.cos(a), radius = .72 + next() * .54;
      const u = s * rx * radius, v = c * rz * radius;
      const b = top + 1 + i * 2, n = top + 1 + ((i + 1) % side) * 2;
      const bevel = .54 + next() * .21;
      add(x + u * bevel, height * (.68 + slope*s + lean*c), z + v * bevel, light);
      add(x + u*1.22, -.012, z + v*1.22, soil);
      index.push(top, b, n, b, b+1, n+1, n+1, n, b);
    }
  }
  for (const side of [-1, 1]) chip(side*palmX, palmZ, .136, .114, .126, .02, earth);
  for (let i = 0; i < 15; i++) {
    const a = (i + next() * .9) * turn / 15, s = Math.sin(a), c = Math.cos(a);
    const r = .398 + .112 * next(), size = .044 + next() * .099;
    if (c < .25 || c > .84) chip(s*r, c*r, size*1.1, size*(.57+next()*.52),
      .041 + next() * .046, next()*.36-.18, next() < .3 ? broken : earth);
    // A few short sprays of grit, leaving open ground between them.
    const run = 1 + Math.floor(next() * 4);
    for (let j = 0; j < run; j++) {
      const reach = .52 + .085*j + .13*next(), spread = (next()-.5)*.24;
      const width = (.023 + .062*next())/(1 + .33*j);
      chip(s*reach + c*spread, c*reach - s*spread, width, width*(.49+next()*.78),
        width*(.28+next()*.44), .19, next() < .65 ? soil : earth);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }));
  celShade(mesh);
  mesh.receiveShadow = true;
  return mesh;
}

// A rounded bow with a torn, tapered wake, revolved about the flight axis.
// Radial UVs stay on the model. The lens affects the light at grazing
// angles but never changes a vertex, the length of the wake or its bearing.
function wakeHull() {
  const profile = [[0,-.78],[.2,-.764],[.43,-.716],[.64,-.625],[.81,-.483],[.955,-.285],
    [1.04,-.06],[1.083,.24],[1.092,.58],[1.085,.92],[1.076,1.26],[1.063,1.62],[1.057,1.93],[1.05,2.18]];
  for (let i = 1; i <= 26; i++) {
    const t = i / 26;
    profile.push([1.05 - .54 * t, 2.18 + 7.1 * t + 5.7 * t * t]);
  }
  const hull = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 36);
  // Short arcs peel away from the pressure front. An arc has a fixed azimuth
  // and its own firing phase, so its flash travels with it around the body.
  const strips = [hull], next = random(871);
  hull.setAttribute("jet", new THREE.BufferAttribute(new Float32Array(hull.attributes.position.count * 2), 2));
  for (let i = 0; i < 14; ++i) {
    const phase = 1 + next() * 6, reach = 3.6 + 2.8*next();
    const start = (i + .5*next())/14, width = .032 + .046*next();
    const arc = new THREE.LatheGeometry(profile.slice(4, 8).concat(
      Array.from({length: 14}, (_, k) => [1.095 + .022*k, .48 + reach*(k/14)**1.5])
    ).map(([r,y]) => new THREE.Vector2(r,y)), 3, start*2*Math.PI, width*2*Math.PI);
    const uv = arc.attributes.uv, jet = new Float32Array(uv.count * 2);
    for (let j = 0; j < uv.count; j++) {
      jet[2*j] = phase;
      jet[2*j+1] = 2*uv.getX(j)-1;
      uv.setX(j, start+width*uv.getX(j));
    }
    arc.setAttribute("jet", new THREE.BufferAttribute(jet, 2));
    strips.push(arc);
  }
  return mergeGeometries(strips);
}
export function comet(geometry = wakeHull()) {
  const m = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, transparent: true, depthWrite: false, forceSinglePass: true,
    uniforms: { tint: { value: new THREE.Color() }, travel: { value: 0 }, drive: { value: 0 },
      intensity: { value: 1 }, field: { value: cloudField().texture }, animeRealism },
    vertexShader: `
      attribute vec2 jet;
      uniform float drive, travel;
      varying vec2 flow;
      varying vec3 burn;
      varying vec3 eye, outward;
      void main(){
        float y = position.y, a = uv.x * 6.2831853;
        float age = smoothstep(.32, 3.9, y);
        float peel = smoothstep(.25, 2.7, y);
        float turn = .063*y + peel*.055*sin(.82*y-3.6*travel);
        float angle = a + turn;
        vec2 radial = vec2(sin(angle), cos(angle));
        float lobe = .7 * sin(4.*a+.52*y-2.61*travel) + .3 * cos(7.*a+.94*y-5.17*travel);
        float radius = length(position.xz) * (.975+.05*drive+(.015 + .18*age)*lobe);
        vec2 sway = age * vec2(.081*sin(1.12*y-2.74*travel), .066*cos(1.4*y-3.*travel));
        // Fast packets of heat, driven by distance fallen, shear backwards.
        float burst = 0.;
        if (jet.x > 0.) {
          float slip = sin(jet.x*3.54);
          float clock = travel*(16.8+2.7*slip) - y*(1.58+.38*slip) + 1.71*jet.x;
          clock += 1.03*sin(travel*5.2 + 2.5*jet.x);
          burst = .68*sin(clock) + .32*sin(1.61*clock + 2.71*jet.x);
          float flare = smoothstep(-.54, 1.85, y);
          radius += .034 + flare*(.235+.145*burst+.14*sin(2.7*jet.x));
          float bend = (.025 + .054*age)*cos(.72*y - 6.3*travel + jet.x);
          radial = vec2(sin(angle+bend), cos(angle+bend));
        }
        burn = vec3(jet.y,jet.x,burst);
        vec3 p = position;
        p.xz = radius * radial + sway;
        // The head trails the feet. Follow the recumbent first pose.
        p.z -= (.36 - .12*radial.y)*smoothstep(-.15,1.23,y) + .4*(1.-drive)*smoothstep(-.6,.42,y);
        p.y -= .41*(1.-drive)*(1.-smoothstep(-.58,.75,y));
        p.y += age * (drive-.7) * y * .31;
        eye = -(modelViewMatrix * vec4(p, 1.)).xyz;
        outward = normalMatrix * vec3(radial.x*length(normal.xz), normal.y, radial.y*length(normal.xz));
        flow = vec2(uv.x, y);
        gl_Position = projectionMatrix * vec4(-eye, 1.);
      }
    `,
    fragmentShader: `
      varying vec2 flow;
      varying vec3 burn;
      varying vec3 eye, outward;
      uniform float travel, intensity;
      uniform vec3 tint;
      uniform bool animeRealism;
      uniform sampler2D field;

      float filament(float x, float width) {
        float aa = max(.002, .55 * fwidth(x));
        return (1. - smoothstep(max(0.,width-aa),width+aa,abs(x))) * min(1.,1.6*width/aa);
      }
      void main() {
        float x = flow.x, y = flow.y;
        float age = smoothstep(-.31, 2.14, y);
        float side = dot(normalize(eye), normalize(outward));
        float edge = 1.-smoothstep(.01,.51,abs(side));
        // Sample an integer number of turns. Long hot veins advect up
        // the sides, with the edge breaking up much faster than the core.
        vec2 roll = texture2D(field,vec2(x+.018*travel,y*.050-.72*travel)).rg-.5;
        float lane = x + (.023+.057*age)*roll.x + .018*roll.y;
        vec2 silk = texture2D(field,vec2(2.*lane,.043*y-.71*travel+.03*roll.y)).rg;
        vec2 curl = texture2D(field,vec2(lane+.064*roll.y,y*.085-1.24*travel+.079*silk.x)).rg-.5;
        float lobes = sin(lane*25.13274 + .29*y - 1.44*travel);
        float streaks = smoothstep(.24,.81,.58*silk.x+.42*silk.y+.25*curl.x+.068*lobes);
        float front = smoothstep(-.23,.15,side);
        float clear = smoothstep(.43,1.18,length(eye));
        vec3 ember = tint*tint*tint*tint;
        vec3 hot = mix(tint,vec3(1.),.86);
        vec3 color;
        float density;
        // The bright compressed air holds close to the leading edge. It
        // opens into ragged blades before fading into the deeper wake.
        if (burn.y == 0.) {
          float base = smoothstep(-.72,-.17,y + .25*roll.x+.23*curl.y);
          float bow = 1.-smoothstep(-.44,1.85,y+.65*curl.x-.32*roll.y);
          float point = streaks+.26*roll.y+.41*curl.y;
          float crest = 1.-smoothstep(.41,1.38, .95*y-point*1.39+.46*curl.x);
          float core = (.48+.42*base)*crest*(1.-front);
          float torn = smoothstep(.14,.58,point-.21*age);
          float fade = 1.-smoothstep(4.7,13.7,y+3.6*curl.y+lobes);
          float vane = filament(silk.x+.14*curl.y-.67,.022) * smoothstep(-.11,.16,roll.x);
          float rim = edge * (.28+.49*streaks);
          float flame = mix(.68*bow,.67*point+.28,base) * (.56+.44*crest);
          float glow = .58*rim + .37*vane + core*(.21+.57*point);
          color = mix(ember,tint,.13+.48*streaks) + hot*(glow*glow);
          density = ((rim+core+.27*vane)*base + flame*(1.-.90*front)) * mix(1.,torn,age) * fade;
          // Avoid a glassy dome at the feet. Fade out the pole, letting
          // the ragged compression front ignite up the sides instead.
          float lip = y - .39 + .43*lobes + 1.37*curl.x + .9*roll.y;
          float spark = filament(lip+.08,.043)*smoothstep(.06,.29,roll.x+.41*curl.y);
          density = smoothstep(-.47,.06,y)*(density*smoothstep(-.21,.31,lip)+spark);
          color += hot*(1.25*spark);
        } else {
          // The sides flash independently. Each ejection breaks into a
          // short bright tongue and fine, faster filaments that burn out.
          float pulse = smoothstep(-.17,.53,burn.z + .91*roll.y + .97*curl.y);
          float line = burn.x + .41*roll.x + .44*curl.x;
          float tooth = 1.-abs(line);
          float edgeHeat = tooth+.56*curl.y+.46*roll.x-.18*y+.42*pulse;
          float wedge = smoothstep(.06,.48,edgeHeat);
          float split = filament(line+.18-.42*curl.x,.032)+filament(line-.39+.37*roll.y,.056);
          float energy = (.1+.9*pulse)*wedge;
          float cut = smoothstep(.01,.52,y+.64*curl.x+.21*burn.z)*(1.-smoothstep(1.12,3.45,y+1.45*curl.y-.68*burn.z));
          cut *= 1.-smoothstep(2.96,3.66,y);
          float visible = 1.-.94*smoothstep(.045,.455,side);
          density = ((.14+.84*energy)*wedge + split*pulse)*cut*visible;
          color = mix(ember,tint,energy)+hot*(1.04*energy+.81*split+.1*edge);
        }
        // Preserve the hot rim but keep the broader, near plumes amber.
        color = mix(min(color, tint*.7 + hot*.48), color, smoothstep(1.7,4.8,length(eye)));
        if (animeRealism) color *= 1.05;
        density *= clear;
        gl_FragColor = vec4(color,clamp(density,0.,1.) * intensity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geometry, m);
  mesh.renderOrder = 5;
  return mesh;
}

const up = new THREE.Vector3(0, 1, 0);
const normal = new THREE.Vector3();
// The chair coasts as the rider clears it, then peels away under its own jets.
// Use the same release clock for the rider, camera, booster and one-shot cues.
export const SEAT = { separate: .43, seated: .48, kick: .69, ignite: 3.19, gone: 4.78 };
export function seatHeight(t) {
  const hop = Math.max(0, Math.min(t, SEAT.ignite) - SEAT.kick);
  const burn = Math.max(0, t - SEAT.ignite);
  // Give the spring 2.5 s of free flight. Keep the upward speed
  // continuous (48 - 18 * 2.5 = 3 m/s) when the rocket takes over.
  return hop * (48 - 9 * hop) + burn * (3 + 84 * burn);
}
const flame = new THREE.Color(0x2589ff), size = new THREE.Vector3();
const upright = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1,0,0), -Math.PI/2);
export class LaunchSeat {
  constructor(parent, launching=false) {
    const root = this.root = new THREE.Group();
    root.visible = false;
    parent.add(root);
    this.ports = [];
    root.userData.modelSlot = { id: APOSTLE_LOOK.seat, filled: sockets => {
      for (const socket of Object.values(sockets)) this.ports.push(new THREE.Vector3().fromArray(socket));
    }};
    root.scale.setScalar(.65);
    fillModelSlots(root);
    this.jets = jetExhaust(root, 2, "Seat exhaust");
    if (!launching) return;
    // A fixed foot and the retracting piston. Both stay on the ground.
    const base=new THREE.Group(), ram=new THREE.Group();
    cylinder(base,0,.034,0,.648,.148,INSET,12,.61);
    cylinder(base,0,.128,0,.574,.066,STEEL,12);
    cylinder(base,0,.173,0,.33,.12,DEEP,12);
    cylinder(base,0,.236,0,.336,.044,SIGNAL,12);
    cylinder(ram,0,-.6,0,.185,1.13,EDGE,12);
    cylinder(ram,0,-.099,0,.423,.085,INSET,12);
    cylinder(ram,0,-.027,0,.472,.067,SIGNAL,12,.403);
    for(let i=0;i<8;i++) {
      const a=i*Math.PI/4;
      box(base,.463*Math.sin(a),.164,.463*Math.cos(a),.172,.024,.068,i%2 ? INSET:LAMP,0).rotation.y=a;
    }
    this.base=assembly(parent,base,.32);
    this.ram=assembly(this.base,ram,.1);
    this.base.visible=false;
  }
  fall(feet, yaw, t) {
    const { root } = this;
    root.visible = t < .97;
    if (!root.visible) return;
    const pressure = smooth(.024,.176,t), release = smooth(.176,.38,t);
    const away = Math.max(0,t-.35);
    root.position.copy(feet);
    root.rotation.set(-.78 - .17 * pressure + .39*release, yaw, 0, "YXZ");
    root.translateZ(-.14 + .153 * pressure - .31*release - away*9);
    root.position.y += away * away * 56;
    root.rotation.x += 2.6*away;
    root.rotation.z = -1.7*away;
    root.translateX(away * away * 12);
    this.burn(t, smooth(.146,.247,t)*(1-smooth(.5,.86,t)), 4.1);
  }
  rise(feet, yaw, t, pitch, roll) {
    const { root } = this;
    root.visible = true;
    root.position.copy(feet);
    root.rotation.set(pitch, yaw, roll, "YXZ");
    root.translateZ(-.13);
    if (this.base) {
      const kick = t-SEAT.kick;
      this.ram.position.y = kick<.046 ? Math.min(1.09,feet.y-this.base.position.y-.075)
        : .28+.81*(1-smooth(.046,.36,kick))+.057*(smooth(.34,.42,kick)-smooth(.42,.55,kick));
    }
    const ignition = t - SEAT.ignite;
    const surge = smooth(0,.065,ignition);
    this.burn(t, surge, 5.8 + 8*smooth(.02,.45,ignition));
  }
  burn(t, power, length) {
    const { jets } = this;
    jets.clear();
    if (power > 0) {
      const width = .28 + .023*length;
      size.set(width, width, length * power * (1+.088*Math.sin(t*151)));
      for (const port of this.ports) jets.add(port, upright, size, flame, Math.min(1, 2*power));
    }
    jets.flush();
  }
  dispose() {
    if(this.base) {
      this.base.removeFromParent();
      this.base.geometry.dispose();
      this.ram.geometry.dispose();
    }
    this.jets.dispose();
    this.root.removeFromParent();
  }
}
export class ApostleDive {
  constructor() {
    this.group = new THREE.Group();
    this.trail = comet();
    this.rim = dirtRim();
    this.group.add(this.rim, this.trail);
    this.seat = new LaunchSeat(this.group);
    this.position = new THREE.Vector3();
    this.feet = new THREE.Vector3();
    this.bank = new THREE.Quaternion();
    this.slope = new THREE.Quaternion();
    this.motion = { dive: {} };
  }
  sample(delivery, actor, call, heightAt) {
    const { at, stood, descent, yaw, owner } = delivery, rule = call.reinforce;
    const { rim, trail, feet, position } = this, d = this.motion.dive;
    const t = d.time = descent ? -descent * call.castSeconds : stood;
    // Already in free fall on entry. Integrate backwards from contact,
    // so all peers see the same arc without carrying velocity per frame.
    const remaining = descent * call.castSeconds, elapsed = call.castSeconds - remaining;
    const fall = APOSTLE_LOOK.fall;
    const speed = fall.entry + fall.acceleration * elapsed;
    const h = diveHeight(remaining, call.castSeconds);
    const air = d.air = 1 - smooth(-.43, 0, t);
    // The early recoil runs at full speed, then stretch the pull-up
    // to use the remainder of this call's protected emergence.
    const pull = t < .35 ? t : .35 + (t - .35) * 1.25 / (rule.emergeAt - .35);
    const forward = rule.threshold * smooth(.88, 1.6, pull);
    const drift = forward + diveOffset(remaining, h);
    // Heave against the lip, sink under the effort, then break free.
    // Stop the spring before handing back to the normal walking rig.
    const strain = smooth(.61, .84, pull) - smooth(.84, 1.07, pull);
    const rise = smooth(.99, 1.21, pull) * .83 + smooth(1.16, 1.55, pull) * .17;
    const spring = Math.max(0, pull - 1.147);
    const recoil = .128 * Math.exp(-8 * stood) * Math.sin(stood * 28);
    const buried = smooth(-.012, .055, t) * (1 - rise);
    // The pull breaks free into a short arc. Bend the knees to catch
    // the landing, then hand a settled pose back to locomotion.
    const leap = Math.min(1, spring / .302);
    const catchStep = smooth(.284, .34, spring) - smooth(.34, .437, spring);
    const lift = 2.18 * leap * (1 - leap);
    const ground = .9 * buried + recoil + .077 * strain - lift + .061 * catchStep;
    if (!this.placed && t >= -.1) {
      const { x, z } = at;
      rim.position.copy(at);
      this.slope.identity();
      this.exitRise = 0;
      if (heightAt) {
        // The first step starts at the lip, which can be above or below
        // the centre. Sample that point once along with the crater slope.
        const y = heightAt(x + Math.sin(yaw) * rule.threshold, z + Math.cos(yaw) * rule.threshold);
        if (Number.isFinite(y)) this.exitRise = y - at.y;
        normal.set(heightAt(x - .52, z) - heightAt(x + .52, z), 1.04,
          heightAt(x, z - .52) - heightAt(x, z + .52)).normalize();
        this.slope.setFromUnitVectors(up, normal);
      }
      rim.quaternion.copy(this.slope);
      rim.rotateY(yaw);
      this.placed = true;
    }
    // Plant both hands in the plane of the rim. Pivot about the hole, then
    // regain vertical balance as the hands release, before the walking step.
    const brace = smooth(0, .14, t) * (1 - smooth(1.19, 1.6, pull));
    this.bank.identity().slerp(this.slope, brace);
    feet.set(Math.sin(yaw) * drift, h - ground, Math.cos(yaw) * drift).applyQuaternion(this.bank).add(at);
    const launch = elapsed - call.castSeconds * SEAT.separate + .35;
    const seated = d.seated = 1 - smooth(.29, .58, launch);
    if (launch < 1 || this.seat.root.visible) this.seat.fall(feet, yaw, launch);
    d.stand = smooth(1.44, 1.57, pull);
    d.depth = ground;
    if (d.stand) feet.y += this.exitRise * d.stand;
    // Extinguish before the bow of the wake can cut through the ground.
    trail.visible = h > .25 && !settings.general.motionSicknessRelief;
    if (trail.visible) {
      trail.position.copy(feet);
      trail.rotation.set(-Math.atan(fall.forward / speed) * air, yaw, 0, "YXZ");
      const u = trail.material.uniforms;
      const fallen = elapsed * (fall.entry + .5 * fall.acceleration * elapsed);
      u.tint.value.setHex(APOSTLE_LOOK.trails[owner % APOSTLE_LOOK.trails.length]);
      u.drive.value = .51 + .49 * smooth(0, .92, 1 - descent);
      u.travel.value = fallen*.026 + owner*.73;
      u.intensity.value = (.3 + .7*smooth(.34,.63,launch)) * (.86 + .14*u.drive.value) * smooth(.25, 4.7, h);
    }
    position.copy(feet);
    // Keep the lip in frame. Tracking the whole hop hides the upward beat.
    position.y += .3 * buried + .6 * recoil - .82 * lift;
    rim.visible = t >= 0 && t < 3.52;
    if (rim.visible) {
      const pop = smooth(0, .11, t), settle = smooth(2.33, 3.52, t);
      const r = .76 + .24 * pop + recoil;
      rim.scale.set(r, .17 + .83 * pop + recoil * 3, r);
      rim.position.y = at.y - .25 * settle;
    }
    if (t >= rule.emergeAt) { this.clearActor(); return; }
    this.actor = actor;
    if (actor && !actor.view.diving) {
      actor.view.diving = true;
      if (actor.view.contactDisc) actor.view.contactDisc.visible = false;
    }
    this.yaw = yaw;
    d.wince = smooth(-.15, 0, t) * (1 - smooth(.28, .41, t)) + .84 * strain;
    d.toss = .71 * Math.sin(19 * spring) * (1 - smooth(0, .44, spring)) + Math.sin(stood * 12) * Math.exp(-2.1 * stood) + .56 * Math.sin(8 * stood) * buried;
    d.effort = smooth(.65, .88, pull) * (1 - smooth(1.06, 1.35, pull));
    d.tuck = smooth(.69, 1.08, pull) * (1 - smooth(1.15, 1.437, pull)) + .36 * catchStep;
    d.lean = smooth(.56, 1.04, pull) * (1 - smooth(1.1, 1.438, pull)) + .25 * catchStep;
    d.reach = smooth(.33, .66, pull) * (1 - smooth(1.08, 1.24, pull));
    d.left = smooth(.46, .66, pull);
    d.right = smooth(.61, .8, pull);
    d.plant = 1 - smooth(1.05, 1.21, pull);
    // The elbows fly out after the palms release. The wrists catch up
    // just before the landing and settle as the knees absorb it.
    d.spread = smooth(1.18, 1.33, pull) * (1 - smooth(1.34, 1.555, pull));
    d.follow = smooth(1.225, 1.385, pull) * (1 - smooth(1.39, 1.565, pull));
    d.width = palmX;
    d.edge = palmZ - forward;
    d.palm = ground + .17;
    d.gasp = air;
    d.air = air * (1 - seated);
    d.lean += .38 * seated * (1 - smooth(.12,.23,launch));
    this.pitch = -.78 * seated + d.air * (-.58 + .085 * Math.sin(t * 3.5) - .4 * (1 - smooth(.12, .68, elapsed)));
  }
  // One final pose after local, worker or remote snapshot application.
  present() {
    if (!this.actor) return;
    const { root, model } = this.actor, d = this.motion.dive;
    // The flight, lids and loose fabric advance on the same clock even
    // when the renderer repeats a network pose or a replay is paused.
    d.dt = this.lastTime == null ? 0 : THREE.MathUtils.clamp(d.time - this.lastTime, 0, .1);
    d.enter = this.lastTime == null && d.time < 0;
    this.lastTime = d.time;
    if (model.ragdolled()) this.actor.view.hide(true);
    root.visible = true;
    root.userData.fallPlane?.set(0, 0, 0, 1);
    root.position.copy(this.feet);
    root.rotation.set(this.pitch, this.yaw, this.motion.dive.air * .12 * Math.cos(this.motion.dive.time * 3.2), "YXZ");
    root.quaternion.premultiply(this.bank);
    model.setPose("idle", 0, this.motion);
  }
  clearActor() {
    if (!this.actor) return;
    this.actor.view.diving = false;
    if (this.actor.view.contactDisc) this.actor.view.contactDisc.visible = true;
    this.actor.root.rotation.set(0, this.yaw, 0, "XYZ");
    this.lastTime = null;
    this.actor = null;
  }
  clear() {
    this.clearActor();
    this.placed = false;
  }
  dispose() {
    this.clear();
    this.seat.dispose();
    for (const m of this.group.children) { m.geometry.dispose(); m.material.dispose(); }
  }
}
