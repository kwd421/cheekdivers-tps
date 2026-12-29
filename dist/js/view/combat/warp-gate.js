import { SEAT, seatHeight } from "./apostle-dive.js";
import { groundDistance } from "../../engine/areas.js";
import { smooth } from "../../engine/lib/math/scalar.js";
import { cloudField } from "../../engine/render/cloud-field.js";
import { MEDIA as BEAM } from "../../content/fx/beam-media.js";
import { MEDIA } from "../../content/fx/warp-media.js";
const { gateArt, glowArt } = MEDIA;
import * as THREE from "three";
import { CALLS } from "../../content/calls.js";
const clamp = (u) => Math.min(1, Math.max(0, u));

//   a white glow swells at the stern and pixelfx's Portal
//     (github.com/patch-gg/pixelfx, MIT, src/fx/arcane/portal.js; its sheet
//     assets/calls/warp-gate.png) swirls open there, squashed flat as an
//     upright ring's footprint;
// Times from the beat (s); the gate's size a share of the ship's width
// (at least its least share of its length), its squash along the course.
export const GATE = { open: -0.45, close: 0.3, size: 0.9, least: 0.25, squash: 0.45, glow: 0.7 };
const SHEET = { columns: 8, rows: 9, frames: 72, fps: 30, ring: 56 / 152, centre: 1 - 63 / 116, aspect: 116 / 152 };
export class WarpGate {
  constructor(renderer = null) {
    const loader = new THREE.TextureLoader();
    this.sheet = loader.load(gateArt, t => renderer?.initTexture(t));
    this.sheet.colorSpace = THREE.SRGBColorSpace;
    this.sheet.magFilter = THREE.NearestFilter;
    this.sheet.repeat.set(1 / SHEET.columns, 1 / SHEET.rows);
    // Cloning a texture also dirties its shared Source. Do it before the
    // loading upload, rather than re-uploading the atlas on each fleet.
    this.maps = Array.from({ length: Object.values(CALLS).reduce((n, c) => n + (c.warps?.length ?? 0), 0) }, () => this.sheet.clone());
    this.available = [...this.maps];
    this.glow = loader.load(glowArt, t => renderer?.initTexture(t));
    this.flat = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    // The gate: one frame flat on the ground, its ring's centre at the origin.
    this.gateGeometry = new THREE.PlaneGeometry(1, SHEET.aspect).translate(0, (0.5 - SHEET.centre) * SHEET.aspect, 0).rotateX(-Math.PI / 2);
  }
  material(map, color, additive = true, alphaMap = null) {
    return new THREE.MeshBasicMaterial({ map, alphaMap, color, transparent: true, opacity: 0, depthWrite: false, depthTest: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
  }
  build(w, add) {
    w.gate = add(this.gateGeometry, this.material(this.available.pop(), 0xffffff), 2);
    w.orb = add(this.flat, this.material(this.glow, 0xe8fffa), 2);
  }
  reset(w, s) {
    const L = s.size;
    w.gate.phase = Math.floor(Math.random() * SHEET.frames);
    w.gate.position.set(s.x, 0.01, s.z + L * 0.5);
    w.orb.position.copy(w.gate.position);
    w.ring = Math.max(w.width * GATE.size, L * GATE.least);
  }
  update(w, k, open, on) {
    const lit = w.lit;
    w.gate.visible = w.orb.visible = on;
    if (on) {
      const size = (Math.max(0.001, open) * w.ring) / SHEET.ring, seen = Math.min(1, open);
      w.gate.scale.set(size, 1, size * GATE.squash);
      w.gate.material.opacity = 0.75 * seen;
      const frame = (Math.floor((k - GATE.open) * SHEET.fps) + w.gate.phase) % SHEET.frames;
      w.gate.material.map.offset.set((frame % SHEET.columns) / SHEET.columns, 1 - (Math.floor(frame / SHEET.columns) + 1) / SHEET.rows);
      w.orb.scale.set(w.ring * GATE.glow, 1, w.ring * GATE.glow * GATE.squash * 1.4);
      w.orb.material.opacity = 0.55 * seen * (k < 0 ? 1 : 1 - 0.6 * clamp(k / lit));
    }
  }
  warmMeshes() {
    return [new THREE.Mesh(this.flat, this.material(this.glow, 0xffffff)),
      new THREE.Mesh(this.gateGeometry, this.material(this.sheet, 0xffffff))];
  }
  dispose() {
    for (const t of [this.sheet, this.glow, ...this.maps]) t.dispose();
    for (const g of [this.flat, this.gateGeometry]) g.dispose();
  }
}

function aperture(plane, fragmentShader, solid = false) {
  return new THREE.Mesh(plane, new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, open: { value: 0 }, charge: { value: 0 },
      ...(solid ? THREE.UniformsUtils.clone(THREE.UniformsLib.fog) : {}) },
    fog: solid,
    transparent: !solid, depthWrite: solid, side: THREE.DoubleSide, forceSinglePass: true,
    vertexShader: `
      uniform float charge;
      varying vec2 point;
      #include <fog_pars_vertex>
      void main(){
        point = position.xy;
        vec3 transformed = position;
        ${solid ? `
          // A pressure front briefly turns the concave throat outwards.
          // The opaque surface uncovers feet, then heads as the load falls.
          float surge = smoothstep(-.31,-.03,charge)*(1.-smoothstep(.065,.39,charge));
          transformed.z *= 1.-2.4*surge;
        ` : ""}
        #include <project_vertex>
        #include <fog_vertex>
      }`,
    fragmentShader,
  }));
}

// A world-space aperture. One transparent draw, no screen copy. Deform only
// the large, fixed pad once to match the actual field under the exit.
export function returnGate(scene, radius, at, ground) {
  const cuts = ground ? 24 : 1;
  const plane = new THREE.PlaneGeometry(2.6, 2.6, cuts, cuts);
  if (ground) {
    const p = plane.attributes.position;
    for (let i = 0; i < p.count; i++)
      p.setZ(i, (ground(at.x + p.getX(i) * radius, at.z - p.getY(i) * radius) - at.y + .08) / radius);
  }
  const mesh = aperture(plane, `
      uniform float time, open, charge, receipt, delivered;
      varying vec2 point;
      void main(){
        float r = length(point);
        float w = min(.05, max(.002, fwidth(r)));
        float a = atan(point.y, point.x + .000001);
        float turn = fract(.25 - a * .159155);
        float progress = smoothstep(turn, turn + .04, charge * 1.04);
        float stroke = max(smoothstep(turn, turn + .065, open * 1.7), .85 * progress);
        float rim = abs(r - 1.);
        float arc = 1. - smoothstep(.014, .016 + w, rim);
        float halo = exp(-15. * rim);
        float ticks = smoothstep(-.35,.25,cos(a*32.-time*2.));
        float dashes = (1.-smoothstep(.018,.018+w,abs(r-1.087))) * ticks;
        float star = max(0.,1.-abs(r-1.09)*8.-abs(sin(4.*a+time*.6))*3.);
        if (open <= 0.) {
          float etched = max(arc * .58, dashes * .42);
          vec3 gold = vec3(1.,.41,.03) + vec3(.3,.66,.35) * arc;
          gl_FragColor = vec4(mix(vec3(.04,.13,.17),gold,progress),
             max(etched,progress * (halo * .72 + arc + dashes)));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          return;
        }
        float fill = (1. - smoothstep(.99,1.+w,r)) * smoothstep(.25,.85,open);
        float whirl = sin(3.*a + 13.*r - time*3.) * r;
        float depth = clamp(r*r+.21*whirl,0.,1.);
        vec3 sea = mix(vec3(.022,.028,.15),vec3(.05,.61,.77),depth);
        sea += vec3(.11,.32,.43) * pow(max(0., sin(29.*r+whirl*1.5-time*2.)), 6.) * r;
        // One ripple as the body breaks the surface. Charging pads use
        // the common clock, the smaller rings use the local recall time.
        float wave = (time - .64) * 3.1;
        float ripple = (1.-smoothstep(.02,.13,abs(wave-r))) * (1.-step(.001,charge));
        sea += vec3(.31,.88,.97) * ripple;
        vec3 light = vec3(.1,1.,.87) * (.6 + halo);
        light += vec3(1.,.94,.7) * arc + vec3(1.,.62,.17) * (star*3.+dashes);
        float ink = stroke * clamp(arc + dashes + star*2. + halo*.95, 0.,1.);
        // The parcel tears a bright wave out to the rim, where it breaks
        // into four-point flecks. No sheet over the camera or second disc.
        float alpha = max(fill*.98,ink);
        if (delivered > 0.) {
          // Colour the actual whorl with each load. The last wave folds
          // the bands inwards, leaving the rim lit until it snaps shut.
          float seal = 1. - open;
          float curl = 3.*a + 10.*r - time*4.5 + seal*12. + whirl*1.32;
          float edge = max(0.,sin(curl));
          float foil = edge*edge*edge*edge;
          vec3 honey = mix(vec3(.57,.13,.025),vec3(1.,.72,.105),depth);
          float bank = smoothstep(.991 - delivered*.66,1.01-delivered*.53,r+.086*whirl);
          sea = mix(sea,honey + vec3(1.,.54,.195)*foil,bank*.85);
          sea += vec3(.91,.675,.22)*foil*(.21+seal);
          light = mix(light,vec3(1.,.516,.11)+arc*vec3(1.,1.3,1.),delivered);
          float wink = seal*(1.-smoothstep(.757,1.,seal));
          alpha = max(alpha,wink*(1.-smoothstep(.65,1.,r)));
          sea += vec3(2.6,2.3,1.6)*wink;
        }
        if (receipt < 0.) {
          float t = -receipt, pinch = abs(r-.74+.66*t);
          sea += vec3(.48,.97,1.)*t*(.5+1.-smoothstep(.01,.08,pinch))*(1.-smoothstep(.13,.77,r));
        } else if (receipt < 1.) {
          float coast = 1.-receipt;
          float hit = 1.-smoothstep(.043,.295,receipt);
          float rays = max(0.,1.-abs(sin(a*3.+.3*sin(a*5.)-receipt*2.4))*(2.+r*3.));
          float crest = abs(r - (.26 + .76*min(1.,receipt*4.)) + .14*rays);
          float shock = abs(r - (1.-coast*coast*coast*coast)*1.24);
          float ring = (1.-smoothstep(.024,.16,shock))*coast;
          float tail = min(1.,receipt*5.)*coast;
          float spark = abs(sin(a*5.+.3*sin(a*8.)));
          float reach = abs(r-1.+.23*coast-.13*receipt);
          float cuts = max(0.,1.-sqrt(spark*2.1)-sqrt(reach*5.));
          float glint = 3.*cuts*tail;
          float breaker = (1.-smoothstep(.045,.173,crest))*tail*(.62+.7*rays);
          sea += vec3(1.9,1.,.36)*hit*(1.-smoothstep(.13,.93,r)) + vec3(.51,1.,1.)*ring*2.;
          sea += vec3(1.6,.79,.138)*breaker;
          light += vec3(1.,.73,.21)*ring*3.;
          ink = min(1.,ink+glint);
          light += vec3(1.,.78,.36)*glint*4.;
          alpha = max(alpha,min(1.,glint+ring));
        }
        gl_FragColor = vec4(mix(sea,light,ink),alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`);
  mesh.material.uniforms.receipt = { value: 1 };
  mesh.material.uniforms.delivered = { value: 0 };
  mesh.userData.radius=radius;
  mesh.name = "return-gate";
  mesh.visible = false;
  mesh.rotation.x = -Math.PI / 2;
  if (at) mesh.position.copy(at);
  mesh.scale.setScalar(radius);
  scene.add(mesh);
  return mesh;
}

// A shallow throat, open towards the ground. Its opaque surface hides the
// far side of the hardware and clips the reinforcement as it emerges.
let disc, plasma;
export function dropVortex(radiance) {
  if (!disc) {
    disc = new THREE.SphereGeometry(1,72,4,0,2*Math.PI,0,Math.PI/2).rotateX(Math.PI/2);
    const p = disc.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, -.17*p.getZ(i)**4);
    disc.computeVertexNormals();
    disc.userData.shared = true;
    plasma = new THREE.TextureLoader().load(BEAM.noiseArt);
    plasma.wrapS = plasma.wrapT = THREE.RepeatWrapping;
    plasma.userData.shared = true;
  }
  const mesh = aperture(disc, `
    uniform float time, open, charge;
    uniform sampler2D field, plasma, radiance;
    uniform vec2 phase;
    varying vec2 point;
    #include <fog_pars_fragment>
    vec2 rotateBy(vec2 p, float a) {
      vec2 u = vec2(cos(a),sin(a));
      return p.x*u + p.y*vec2(-u.y,u.x);
    }
    void main() {
      vec2 p = point;
      float r = length(p), px = max(.001, fwidth(r));
      float release = smoothstep(-.35,.01,charge)*(1.-smoothstep(.01,.50,charge));
      float turn = 6.283185*phase.x + 5.9*sqrt(.02+r);
      vec2 plume = rotateBy(p, turn);
      vec2 eddy = texture2D(field, .46*plume + vec2(.021,-.08)*time).rg - .5;
      // Draw two depths of vapour through the throat at different speeds.
      // Use Cartesian field coordinates to avoid an angular mip seam.
      vec2 flow = rotateBy(plume, .36*eddy.x + .44*eddy.y) + .043*eddy;
      vec2 fine = texture2D(field, 1.25*flow + vec2(.064,-.025)*time).gr - .5;
      float body = texture2D(plasma, .73*flow + vec2(-.06,.14)*time + .075*fine).a;
      vec2 drift = rotateBy(p, turn + .57*time + 1.7*r + body*.35);
      float veil = texture2D(plasma, drift*.91 - .11*time + .12*eddy).a;
      float fibre = texture2D(plasma, 1.9*flow + vec2(.19,.05)*time + .13*vec2(veil,body)).a;
      float depth = .58*body+.34*veil+.18*fibre;
      float rim = smoothstep(.66,1.,r);
      // Each broad arm illuminates the metal directly opposite its outer
      // curve. Sub-pixel filaments stay in the flow, out of the reflection.
      float u = atan(p.y,p.x+.00001)/6.283185 + phase.x + (r-.93)*(.51+.28*eddy.x);
      float arm = texture2D(radiance,vec2(u,.75)).r;
      float light = clamp(.83 - .56*r - .30*rim + .70*(depth-.46)+.36*eddy.y
        + smoothstep(.29,.87,r)*(.56*arm-.15),0.,1.);
      vec3 pink = mix(vec3(.49,.029,.68),vec3(.97,.24,.85),smoothstep(.0,.55,light));
      pink = mix(pink,vec3(1.,.64,.87),smoothstep(.45,1.,light));
      // Torn, feathered streamers on the high-density folds, winding to
      // a hot eye. Only the release pulse crosses the flow radially.
      float strand = smoothstep(.50,.92,body+.34*(fibre-.45));
      float silk = smoothstep(.56,.91,veil+.32*(body-.3));
      float wisp = strand*.72 + silk*.28 + smoothstep(.6,.94,fibre)*.32;
      float ink = wisp*(1.-smoothstep(.17,.92,r) + .55*rim*arm);
      float eye = 1.-smoothstep(.004,.178+px,r+.04*eddy.x);
      float wake = abs(r-2.5*(charge+.04)+.10*(depth-.5));
      float wave = 1.-smoothstep(.0,.125+px,wake);
      ink += eye*.95+wave*.77+release*(.65-.48*r)+.86*(1.-open);
      gl_FragColor = vec4(mix(pink,vec3(1.,.97,1.),clamp(ink,0.,1.)),1.);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
      #include <fog_fragment>
    }`, true);
  mesh.material.uniforms.field = { value: cloudField().texture };
  mesh.material.uniforms.plasma = { value: plasma };
  mesh.material.uniforms.radiance = { value: radiance };
  mesh.material.uniforms.phase = { value: radiance.offset };
  // Local spill is already on the receiver and lamp lenses. Keep this
  // opaque disc out of the extra full-screen bloom chain.
  return mesh;
}

export function drawGate(gate, time, open, charge = 0, sent) {
  gate.visible = open > 0 || charge > 0;
  const u = gate.material.uniforms;
  u.time.value = time;
  u.open.value = clamp(open);
  u.charge.value = charge;
  if (sent == null && gate.userData.hit != null) {
    u.receipt.value = clamp((time - gate.userData.hit) / .61);
    if (u.receipt.value === 1) gate.userData.hit = null;
  }
  if (sent != null) {
    const data=gate.userData;
    if (data.sent!=null && (sent & ~data.sent)) data.hit=time;
    data.sent=sent;
    if (open===1) u.delivered.value=sent ? charge : 0;
    const t=data.hit==null ? 1 : clamp((time-data.hit)/.63);
    u.receipt.value=t;
    // Take the weight, overshoot, settle. The final seal pinches shut
    // vertically before the ends spring together.
    const force=.265+.154*u.delivered.value;
    const recoil=force*Math.sin(t*12)*(1-t)**3, impulse=force*Math.sin(t*6.28)*(1-t)**2;
    const shut=1-open;
    gate.scale.set((1-recoil*.62+impulse+.19*Math.sin(shut*5))*(1-smooth(.49,1,shut)),
      (1+recoil+impulse)*(1-.948*smooth(.07,.72,shut)),1).multiplyScalar(data.radius);
    gate.updateMatrix();
    if (t===1) data.hit=null;
  }
}

const FORWARD = new THREE.Vector3(0, 0, 1);

// The loot and actor anchor stay at the impact site. While airborne the
// simulation owns every bone right through the plane (including rotation).
export class Recall {
  constructor(scene, actor, launch) {
    this.actor = actor;
    this.gate = returnGate(scene, 1.42);
    this.launch = launch;
    this.age = 0;
    this.pivot = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.normal = new THREE.Vector3();
    this.focus = new THREE.Vector3();
    this.anchor = new THREE.Vector3();
    this.exitMotion = { dive: { takeoff:true, plant:0, reach:0, left:0, right:0, depth:0, stand:0 } };
    actor.root.userData.returnFlight = true;
  }
  place(mode, airborne) {
    const { gate, pivot, normal, velocity } = this;
    const { x, y, z } = pivot, floor = mode.query.floorAt(x, z).y;
    this.air = airborne && y > floor + .55 && velocity.lengthSq() > 5;
    if (this.air) {
      // Intercept on the ballistic arc. Shorten the lead for a fast descent.
      let lead = .36;
      for (;;) {
        gate.position.copy(pivot).addScaledVector(velocity, lead);
        gate.position.y -= 4.905 * lead * lead;
        if (gate.position.y > mode.query.floorAt(gate.position.x, gate.position.z).y + .18) break;
        if (lead < .1) { this.air = false; break; }
        lead *= .7;
      }
      normal.subVectors(pivot, gate.position).normalize();
      this.drawTime = lead * .68;
    }
    if (!this.air) {
      gate.position.set(x, floor + .065, z);
      const ground = mode.map.root?.userData.groundSurfaceHeight;
      normal.set(0, 1, 0);
      if (ground) normal.set(ground(x-.6,z) - ground(x+.6,z), 1.2, ground(x,z-.6) - ground(x,z+.6)).normalize();
      this.drawTime = .33;
    }
    gate.quaternion.setFromUnitVectors(FORWARD, normal);
    this.anchor.copy(this.actor.root.position);
    this.focus.copy(pivot);
    this.started = true;
  }
  // Walk up to the reserved place. After the latch, only the group
  // clock can lift the rider. A late snapshot cannot restart the hop.
  depart(t) {
    const { actor, anchor, exitMotion, launch } = this, { root } = actor;
    const { dock, heading } = this.seat;
    const d = exitMotion.dive;
    if (t >= SEAT.gone) { d.time = t; root.visible = false; return; }
    d.enter = d.time == null;
    if (d.enter) {
      anchor.copy(root.position);
      if (groundDistance(anchor, launch.pad.position)>launch.pad.userData.radius+1) {
        anchor.copy(dock);
        anchor.y = launch.pad.position.y;
      }
      const dx=anchor.x-launch.pad.position.x, dz=anchor.z-launch.pad.position.z;
      const delta=Math.atan2(dx,dz)-heading;
      this.arc=Math.atan2(Math.sin(delta),Math.cos(delta));
      this.radius=Math.hypot(dx,dz);
      this.turn = Math.atan2(dock.x-anchor.x,dock.z-anchor.z);
      this.turn = Math.atan2(Math.sin(this.turn-heading),Math.cos(this.turn-heading));
    }
    const { dip=0, spring=0, burn=0 } = launch;
    const { kick } = SEAT;
    const run = 1-smooth(.22,.39,t), hop = smooth(.23,.385,t)-smooth(.385,.48,t);
    d.dt = t-(d.time ?? 0);
    d.time = t;
    d.seated = smooth(.27,.471,t);
    d.stride = Math.sin(28*t)*run;
    // Feet rise first. Sleeves and hair lag behind the spring, then
    // float briefly as the carriage loses speed before ignition.
    const coast=smooth(kick+.24,kick+.68,t)*(1-burn);
    const drift=coast*Math.sin(6.8*(t-kick)+heading);
    d.tuck = .21*hop + .19*dip + .12*spring;
    d.lean = .4*run + .78*dip - .23*spring - .2*burn + .07*drift;
    d.air = 0;
    d.spread = smooth(kick+.083,kick+.335,t)*(1-.41*burn)-.14*coast+.09*drift;
    d.follow = .74*(smooth(kick+.21,kick+.48,t) - burn) + .15*coast*Math.sin(8*t+heading);
    d.left = d.right = d.spread;
    d.toss = -.21*spring + .29*drift + .25*Math.sin(17*t)*burn;
    d.effort = dip;
    d.wince = dip + burn*.81;
    const height = seatHeight(t);
    d.support = -height;
    root.visible = true;
    root.position.lerpVectors(anchor,dock,smooth(0,.432,t));
    if (t<.432 && Math.abs(this.arc)>.85) {
      // Curve around occupied seats instead of cutting across the hub.
      const a = heading+this.arc*(1-smooth(0,.34,t)), k = 1-smooth(.26,.432,t);
      const r = this.radius+(2.19-this.radius)*smooth(0,.14,t);
      root.position.x += k*(launch.pad.position.x+r*Math.sin(a)-root.position.x);
      root.position.z += k*(launch.pad.position.z+r*Math.cos(a)-root.position.z);
    }
    root.position.y += height + .25*hop - .144*dip + .074*Math.abs(d.stride);
    root.rotation.copy(this.seat.root.rotation);
    root.rotation.y += this.turn*(1-smooth(.202,.436,t));
    if (actor.view.contactDisc) actor.view.contactDisc.visible = false;
    actor.model.setPose("idle", t, exitMotion);
    root.updateMatrixWorld(true);
  }
  update(mode, dt, delay, pad) {
    if (this.actor.disconnected) {
      this.actor.root.visible = this.gate.visible = false;
      return;
    }
    if (pad && (this.seat || this.actor.extracted)) {
      this.seat ??= this.launch.seats[this.actor.launchSeat];
      if (this.seat) this.depart(Math.min(SEAT.seated,(this.exitMotion.dive.time ?? 0)+dt));
      return;
    }
    const { actor, gate, pivot, velocity, focus, normal } = this;
    const { root } = actor, cut = root.userData.fallPlane;
    if (!actor.dead || actor.view.diving) {
      if (this.started) cut?.set(0, 0, 0, 1);
      this.age = 0;
      this.fadeAt = null;
      gate.visible = this.tracked = this.started = this.crossed = this.gone = false;
      return;
    }
    const clock = actor === mode.player && mode.combat?.deathAge;
    this.age = Number.isFinite(clock) ? clock : this.age + dt;
    const t = this.age - delay + 1.15;
    if (t >= 1.15 || this.gone) {
      if (root.visible) actor.view.hide(true);
      gate.visible = false;
      return;
    }
    const hips = mode.ragdolls?.fallPosition(root, pivot, t >= 0 ? velocity : null);
    if (hips) this.tracked = true;
    if (!this.started) {
      if (t < 0 || !root.visible) return;
      if (!this.tracked) {
        pivot.copy(root.position);
        pivot.y += .35;
      }
      this.place(mode, Boolean(hips));
    }
    if (this.air) {
      const distance = normal.dot(pivot) - normal.dot(gate.position);
      if (!this.crossed) {
        focus.copy(pivot);
        if (distance <= 0) this.crossed = true;
        // A crash before the predicted crossing leaves the body here.
        else if (t > .42 && (!hips || velocity.dot(normal) >= 0)) this.place(mode, false);
      }
      if (distance < -1.5) this.fadeAt ??= t;
    }
    if (!this.air) {
      // Open the floor below the resting pose and let it fall vertically.
      const fall = 4.905 * Math.max(0, t - .27) ** 2;
      root.position.copy(this.anchor);
      root.position.y -= fall;
      focus.copy(pivot);
    }
    if (t >= this.drawTime * .5) cut?.set(normal.x, normal.y, normal.z, -normal.dot(gate.position));
    const close = Math.min(.93, this.fadeAt ?? Infinity);
    drawGate(gate, t, Math.min(t / this.drawTime, (close + .22 - t) / .22));
    if (t >= close && root.visible) actor.view.hide(true);
    if (t >= close + .22) this.gone = true;
  }
}
