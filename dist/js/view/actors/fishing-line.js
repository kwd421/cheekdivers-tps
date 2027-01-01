import * as T from "three";
import { mesh } from "../../engine/world/geometry/primitives.js";
import { material } from "../../engine/world/materials.js";
import { smooth } from "../../engine/lib/math/scalar.js";
import { PAIL, CAST, FIGHT } from "../../content/anim/fishing.js";

const sin = Math.sin, cos = Math.cos;
const divs = 6, blank = 27, leader = 15;
const guides = [5,10,15,19,23,26,27];
const thread = blank+leader+2;
// A fixed-length spring blank and a hanging line, one dynamic buffer.
// Build rings in the tangent frame so the tackle has depth from either bank.
function filament(group) {
  const geometry = new T.BufferGeometry(), count = (thread+blank+1)*divs;
  const position = new T.BufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage);
  const normal = new T.BufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage);
  const colour = new T.BufferAttribute(new Float32Array(count*3),3), indices = [], paint = new T.Color();
  for (let i=0; i<=thread+blank; i++) {
    paint.set(i>=thread ? 0xa6d3d4 : i>blank ? 0xfff9d6 : i>blank-3 ? 0xff6335 :
      guides.includes(i) ? 0x435667 : i===2 ? 0xe4ae5b : 0x20283a);
    for (let j=0; j<divs; j++) {
      const a = i*divs+j, b = i*divs+(j+1)%divs;
      colour.setXYZ(a, paint.r,paint.g,paint.b);
      if (i && i!==blank+1 && i!==thread) indices.push(a-divs,b-divs,a,b-divs,b,a);
    }
  }
  geometry.setAttribute("position",position).setAttribute("normal",normal).setAttribute("color",colour);
  geometry.setIndex(indices);
  const m = mesh(geometry,material(0xffffff,.51,.13,true),group);
  m.frustumCulled = m.castShadow = false;
  const p = new T.Vector3(), delta = new T.Vector3(), right = new T.Vector3(), up = new T.Vector3();
  const circle = Array.from({length:divs},(_,i)=>new T.Vector2(cos(i*Math.PI*2/divs),sin(i*Math.PI*2/divs)));
  const feet = new T.InstancedMesh(new T.TorusGeometry(1,.204,5,12),material(0x57677b,.43,.43),guides.length);
  feet.frustumCulled = false;
  group.add(feet);
  const hoop = new T.Object3D(), tangent = new T.Matrix4();
  function ring(i,r,shaft=false) {
    if (!shaft) right.set(delta.z,0,-delta.x);
    if (right.lengthSq() < 1e-6) right.set(1,0,0);
    else right.normalize();
    up.crossVectors(delta, right).normalize();
    for (let j=0; j<divs; j++) {
      const {x,y}=circle[j], a = i*divs+j;
      const nx=right.x*x+up.x*y, ny=right.y*x+up.y*y, nz=right.z*x+up.z*y;
      position.setXYZ(a,p.x+r*nx,p.y+r*ny,p.z+r*nz);
      normal.setXYZ(a,nx,ny,nz);
    }
  }
  const tip = new T.Vector3(), silk = new T.Color(0xfff9d6), hot = new T.Color(0xff371d);
  let lastHeat = 0;
  return {
    tip, geometry,
    bend(rod,bend,extend) {
      m.visible = feet.visible = extend > .015;
      right.set(1,0,0).applyQuaternion(rod.quaternion);
      delta.set(0,0,1).applyQuaternion(rod.quaternion);
      p.copy(rod.position).addScaledVector(delta,.24*rod.scale.x);
      ring(0,.021,true);
      p.addScaledVector(up,-.051);
      ring(thread,.0026,true);
      p.addScaledVector(up,.051);
      let next=0;
      for (let i=1; i<=blank; i++) {
        const u = i/blank, a = bend*u*(.54+u*.46);
        delta.set(0,-sin(a),cos(a)).applyQuaternion(rod.quaternion);
        p.addScaledVector(delta,1.90*extend/blank);
        const guide = i===guides[next];
        ring(i,(.019-.012*u+(guide?.003:0))*extend,true);
        const clearance = (.052-.035*u)*extend;
        p.addScaledVector(up,-clearance);
        ring(thread+i,.0026*extend,true);
        if (guide) {
          hoop.position.copy(p);
          hoop.quaternion.setFromRotationMatrix(tangent.makeBasis(right,up,delta));
          hoop.scale.setScalar(.735*clearance);
          hoop.updateMatrix();
          feet.setMatrixAt(next++,hoop.matrix);
        }
        if (i===blank) tip.copy(p);
        p.addScaledVector(up,clearance);
      }
      feet.instanceMatrix.needsUpdate = true;
    },
    draw(end,sag,heat) {
      if (heat!==lastHeat) {
        paint.copy(silk).lerp(hot,heat);
        for (let i=(blank+1)*divs; i<thread*divs; i++) colour.setXYZ(i,paint.r,paint.g,paint.b);
        colour.needsUpdate = true;
        lastHeat = heat;
      }
      for (let j=0; j<=leader; j++) {
        const u = j/leader;
        p.lerpVectors(tip,end,u);
        p.y -= 4*sag*u*(1-u);
        delta.subVectors(end,tip);
        delta.y -= 4*sag*(1-2*u);
        ring(j+blank+1,.0065+.006*heat);
      }
      position.needsUpdate = normal.needsUpdate = true;
    },
  };
}

function waterSpray(group) {
  const rings = [], drops = new T.InstancedMesh(new T.SphereGeometry(1,5,4),material(0xd9fffd,.38),16);
  const bead = new T.Object3D();
  drops.frustumCulled = false;
  group.add(drops);
  for (let i=0;i<3;i++) {
    const ring=mesh(new T.RingGeometry(.934,1,48),new T.MeshBasicMaterial({color:0xd7fffb,transparent:true,depthWrite:false}),group);
    ring.rotation.x = -Math.PI/2;
    ring.castShadow = ring.receiveShadow = false;
    rings.push(ring);
  }
  return function splash(x,y,z,age,power,bucket=false) {
    for (let i=0;i<3;i++) {
      const u = (age-.083*i)/.71, ring = rings[i];
      ring.visible = !bucket && u>=0 && u<1;
      if (!ring.visible) continue;
      ring.position.set(x,y+.027+.004*i,z);
      ring.material.opacity = Math.min(1,.53+power)* (1-u);
      ring.scale.setScalar(.072+(.43+power*.68)*(1-(1-u)**2));
    }
    drops.visible = power>.2 && age>=0 && age<.57;
    if (!drops.visible) return;
    for (let i=0;i<drops.count;i++) {
      const u = Math.min(1,age/(.25+(i%5)*.079)), a = i*2.4;
      const r = .039+u*power*(.28+(i%3)*.24), size = power*(.023+.014*(i%2))*(1-u);
      bead.position.set(x+r*cos(a),y+u*(1-u)*power*(.7+i%5*.61),z+r*sin(a));
      bead.scale.set(size, size*(2+sin(u*6)),size);
      bead.rotation.z=-.98*cos(a)*u;
      bead.rotation.x=.98*sin(a)*u;
      bead.updateMatrix();
      drops.setMatrixAt(i,bead.matrix);
    }
    drops.instanceMatrix.needsUpdate = true;
  };
}

export function fishingLine(group, parts) {
  const line = filament(group), wave = waterSpray(group), { float, rod, fish, pail } = parts;
  // A soft-edged wake at water height. Reuse the actual catch silhouette
  // and hinged tail without another copy of its geometry.
  const shade = new T.MeshBasicMaterial({color:0x092e3a,transparent:true,opacity:.53,depthWrite:false});
  const shoal = fish.map(m => {
    const shadow = m.clone();
    shadow.traverse(o=>{ o.castShadow=o.receiveShadow=false; o.material=shade; });
    group.add(shadow);
    return shadow;
  });
  // A double ripple on the actual water plane. The cast keeps this
  // destination even when the player orbits the seated character.
  const castMarker = mesh(new T.RingGeometry(.331,.383,60), new T.MeshBasicMaterial({
    color:0xffefad, transparent:true, depthWrite:false }),group);
  castMarker.rotation.x = -Math.PI/2;
  castMarker.castShadow = castMarker.receiveShadow = false;
  const core = mesh(new T.RingGeometry(.015,.071,20), castMarker.material, castMarker);
  core.castShadow = core.receiveShadow = false;
  const edge = mesh(new T.RingGeometry(.31,.408,60), new T.MeshBasicMaterial({
    color:0x0b3850, transparent:true, opacity:.72, depthWrite:false }),castMarker);
  edge.castShadow = edge.receiveShadow = false;
  edge.renderOrder = -1;
  const end = float.position, from = new T.Vector3(), launch = new T.Vector3();
  let airborne = false;
  return (f, y, cue) => {
    const { cast:t, bite, d, turn, gap } = f, reel = f.pull<0 ? -1 : t-f.pull;
    const ready = t<0, wet = t>=f.splash, missed = reel>=0 && !f.caught;
    const slipped = missed && f.hook>=0;
    const flight = ready ? 0 : Math.min(1, Math.max(0,(t-CAST.release)/(f.splash-CAST.release)));
    const age = t-bite, last = f.hook>=0 ? f.hook-bite : f.pull<0 ? age : f.pull-bite;
    const nibble = wet && f.nips ? age+gap*Math.min(f.nips,Math.max(1,Math.ceil(-last/gap))) : -1;
    const tap = reel>=0 || age>=0 || nibble<0 ? 0 : sin(Math.min(1,nibble/.236)*Math.PI);
    const run = f.caught ? smooth(.015,CAST.breach,reel) : 0;
    const up = f.caught ? smooth(CAST.breach,CAST.show,reel) : 0;
    const pull = missed ? smooth(.036,.349,reel) : 0;
    const drop = smooth(CAST.toss,CAST.toss+.435,reel);
    const wind = smooth(.08,.28,t)*(1-smooth(.36,.56,t));
    const dip = !wet || f.flee ? 0 : smooth(0,.12,last)*(1-up-pull);
    const fight = f.hook>=0;
    const swim = fight ? smooth(0,.23,t-f.hook)*(1-run-pull) : 0;
    const heat = f.wind*swim;
    const extend = smooth(.67,.96,f.age);
    line.bend(rod,cue.bend+.092*tap+.19*dip,extend);

    const s=sin(turn), c=cos(turn), px=d*s, pz=d*c;
    castMarker.visible = ready && f.age>.62;
    if (castMarker.visible) {
      castMarker.position.set(px,y+.049,pz);
      castMarker.scale.setScalar((.965+.065*sin(f.age*5.2))*smooth(.62,.89,f.age));
      castMarker.material.opacity = .97;
    }
    const v = run*(1-run)*4, breach = d-.24;
    const bob = .021*sin(6*t) + .013*cos(4.4*t);
    const sideways = .04*sin(3*t)*smooth(0,.6,t-f.splash)*(1-run)+v*.19*sin(20*t)+.268*cue.strain;
    const away = d-.068*dip-run*.172+v*.075*cos(19*t) +
      swim*(.055*cos(11*t)-.135*f.wind-.55*f.spin/FIGHT[f.kind].turns);
    end.set(s*away+c*sideways, y+bob-.088*tap-dip*.29+.22*swim, c*away-s*sideways);

    // A cruising silhouette turns, noses the bait, or bolts. Keep the
    // same fish between choosing the spot and the first investigation.
    const first = f.arrive===f.splash, approach = t-(bite-gap*f.nips);
    const closing = wet ? smooth(f.arrive,bite-gap*f.nips,t) : 0;
    const escape = f.caught ? 0 : smooth(0,.69, f.flee && !missed ? age : reel);
    shade.opacity = .55*(first ? smooth(.43,1.28,f.age) : smooth(0,.52,t-f.arrive))*
      (1-(f.caught ? run : escape));
    for (let i=0;i<shoal.length;i++) {
      const shadow=shoal[i];
      shadow.visible=shade.opacity>.005 && f.kind===i;
      if (!shadow.visible) continue;
      const shake = sin(f.age*(fight?25:12));
      const startX = first ? .64*sin(f.age*1.12) : px+.91*c*f.direction;
      const startZ = first ? f.shoal-.13+.074*cos(f.age*2.24) : pz-.91*s*f.direction;
      const shy = sin(Math.min(1,Math.max(0,approach/gap))*Math.PI);
      const side = sideways+.028*shake+f.direction*(.17*shy+.96*escape);
      const nose = away-.163+.097*tap+.02*shake-.19*swim-.28*escape;
      shadow.position.set(startX+(s*nose+c*side-startX)*closing,
        y+.019+(first?(f.shoalLevel-f.level)*(1-closing):0), startZ+(c*nose-s*side-startZ)*closing);
      shadow.rotation.set(1.571, (first ? 1.5*cos(f.age*1.12) : turn-1.19*f.direction)*(1-closing)
        +(turn+.28+.76*cue.strain+1.88*escape*f.direction)*closing+.14*shake,0,"YXZ");
      shadow.scale.set(1.38,1.26,.042);
      shadow.children[0].rotation.z=.58*sin(f.age*17-.64);
    }
    const reset = f.caught ? smooth(CAST.toss,CAST.recast-.08,reel) : 0;
    // Until release, the weighted float swings behind the accelerating
    // tip. Freeze its release point. The relaxed tip can then recover
    // underneath the freely flying float without ever dragging it back.
    if (flight===0 || (pull>0 && !slipped)) {
      airborne = false;
      const lag = .074+.43*wind;
      from.set(line.tip.x-lag*s, line.tip.y-.51+.24*wind, line.tip.z-lag*c);
      end.lerp(from,pull || 1);
      if (flight===0) launch.copy(from);
    } else if (!wet) {
      if (!airborne && (flight>.18 || !launch.lengthSq())) launch.set(s*1.04,2.12,c*1.04);
      airborne = true;
      const air = f.splash-CAST.release;
      end.lerpVectors(launch,end,flight);
      end.y += 8.8*air*air*flight*(1-flight);
    }
    if (wet && !missed && reel<0) {
      const settle = t-f.splash;
      end.y -= .127*sin(settle*27)*Math.exp(-settle*7.4);
    }
    if (slipped) {
      // The fish takes the broken leader. The loose end at the tip
      // recoils independently. A fresh float appears as the chair rights.
      const sink = smooth(.044,.418,reel), fresh = smooth(CAST.recover,CAST.recover+.18,reel);
      end.y -= .28*sink;
      end.z += .42*c*sink;
      end.x += .42*s*sink;
      if (reel>CAST.recover) {
        end.copy(line.tip);
        end.z -= .074*c;
        end.x -= .074*s;
        end.y -= .51;
      }
      float.scale.setScalar(1-sink+fresh);
    }
    if (up>0) {
      const swing = .125*sin((reel-.95)*8.6)*Math.exp(-Math.max(0,reel-.95)*1.87);
      from.set(.102+swing+.276*smooth(1.01,1.28,reel),
        1.01+sin(5*reel)*.044+.194*smooth(1.03,1.23,reel)-.134*smooth(1.64,2.53,reel),
        1.102+.064*cos(reel*5)+.53*swing);
      end.lerp(from,up);
      end.y += 3.36*up*(1-up);
      end.x += .49*up*(1-up);
    }
    float.rotation.x = .06*sin(6*t) + wind*.68 - (1-flight)*flight*4.8 - tap*.51;
    float.visible = extend>.15 && !(up>.001 && drop<.085);
    if (!slipped) float.scale.setScalar(Math.min(1,extend*2));

    for (let i=0;i<fish.length;i++) {
      const m = fish[i];
      m.visible = f.caught && i===f.kind && reel>CAST.breach && drop<1;
      if (!m.visible) continue;
      const twist = sin(reel*28);
      m.position.copy(end).lerp(pail.position,drop);
      // Clear both the fringe and the end of the rod on the way to
      // the pail. The tail clears the eye line before the nose drops.
      m.position.y += 3.81*drop*(1-drop)+.15*drop;
      m.position.x += 1.09*drop*(1-drop);
      m.position.z -= (2.69+1.38*pail.position.z)*drop*(1-drop);
      m.rotation.set(.19*twist-.14+.91*(1-up)-2.94*drop,-.34+.261*cos(reel*23),.28*sin(reel*17));
      m.children[0].rotation.z = .49*sin(reel*26-1.25);
      const length=1+.17*sin(2*Math.PI*up)+.12*twist;
      const shrink=1-.38*smooth(.53,.923,drop)-.62*smooth(.945,1,drop);
      m.scale.set(shrink/Math.sqrt(length),length*shrink,shrink/Math.sqrt(length));
    }
    if (reset>0) {
      from.copy(line.tip);
      from.y -= .43;
      from.z -= .22;
      end.lerp(from,reset);
    }
    // The float's eye is above the waterline. Leave its world origin at
    // the bulb and tie the leader to the actual painted stem.
    from.copy(end);
    if (float.visible) {
      from.y += .154*cos(float.rotation.x);
      from.z += .154*sin(float.rotation.x);
    }
    if (slipped && reel<=CAST.recover) {
      const whip = smooth(0,.104,reel), loose = 1-smooth(.11,.56,reel);
      from.lerp(line.tip,whip);
      from.x += .137*sin(19*reel)*loose;
      from.y += whip*(-.356+loose*.584*sin(19*reel));
      from.z -= whip*(.074+.462*loose);
    }
    if (extend<1) from.lerp(line.tip,1-extend);
    line.draw(from,.031*extend*(1-swim) + .535*flight*(1-flight) + .036*up + .17*pull*(1-pull),heat);
    if (f.caught && reel>=CAST.toss+.367) {
      wave(pail.position.x,pail.position.y+PAIL.rim,pail.position.z,reel-CAST.toss-.367,.57,true);
      return;
    }
    // The same spray follows the two ends of the tug. Let a fish's
    // surge take priority, then pick up the angler's latest stroke.
    const surge = cue.run>=0 && cue.run<1.02;
    if (swim>.05 && reel<0 && (surge || f.lastTap>=0)) {
      wave(end.x,y,end.z,surge ? cue.run% .355 : t-f.lastTap,surge ? .32+.28*Math.abs(cue.strain) : .31);
      return;
    }
    const jumping = reel>CAST.breach && f.caught;
    const dipped = !f.flee && last>=0;
    const impact = jumping ? reel-CAST.breach : dipped ? age : nibble>=0 ? nibble : t-f.splash;
    const radius = jumping ? breach : d;
    wave(radius*s,y,radius*c,impact,jumping?1.23:dipped?.87:nibble>=0?.14:.6);
  };
}
