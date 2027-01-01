import * as T from "three";
import { mesh } from "../../engine/world/geometry/primitives.js";
import { material } from "../../engine/world/materials.js";
import { smooth } from "../../engine/lib/math/scalar.js";
import { PAIL, CAST, FIGHT } from "../../content/anim/fishing.js";

const sin = Math.sin, cos = Math.cos;
const divs = 6, blank = 23, leader = 15;
// A fixed-length spring blank and a hanging line, one dynamic buffer.
// Build rings in the tangent frame so the tackle has depth from either bank.
function filament(group) {
  const geometry = new T.BufferGeometry(), count = (blank + leader + 2)*divs;
  const position = new T.BufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage);
  const normal = new T.BufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage);
  const colour = new T.BufferAttribute(new Float32Array(count*3),3), indices = [], paint = new T.Color();
  for (let i=0; i<=blank+leader+1; i++) {
    paint.set(i>blank ? 0xfff9d6 : i>blank-3 ? 0xf96035 : i%6===1 ? 0xffcf74 : i%6===0 ? 0x51617a : 0x202336);
    for (let j=0; j<divs; j++) {
      const a = i*divs+j, b = i*divs+(j+1)%divs;
      colour.setXYZ(a, paint.r,paint.g,paint.b);
      if (i && i!==blank+1) indices.push(a-divs,b-divs,a,b-divs,b,a);
    }
  }
  geometry.setAttribute("position",position).setAttribute("normal",normal).setAttribute("color",colour);
  geometry.setIndex(indices);
  const m = mesh(geometry,material(0xffffff,.51,.13,true),group);
  m.frustumCulled = m.castShadow = false;
  const p = new T.Vector3(), delta = new T.Vector3(), right = new T.Vector3(), up = new T.Vector3();
  const circle = Array.from({length:divs},(_,i)=>new T.Vector2(cos(i*Math.PI*2/divs),sin(i*Math.PI*2/divs)));
  function ring(i,r) {
    right.set(delta.z,0,-delta.x);
    if (right.lengthSq() < 1e-6) right.set(1,0,0);
    else right.normalize();
    up.crossVectors(delta, right).normalize();
    for (let j=0; j<divs; j++) {
      const {x,y}=circle[j], a = i*divs+j;
      const nx=right.x*x+up.x*y, ny=up.y*y, nz=right.z*x+up.z*y;
      position.setXYZ(a,p.x+r*nx,p.y+r*ny,p.z+r*nz);
      normal.setXYZ(a,nx,ny,nz);
    }
  }
  const tip = new T.Vector3(), silk = new T.Color(0xfff9d6), hot = new T.Color(0xff371d);
  let lastHeat = 0;
  return {
    tip, geometry,
    bend(rod,bend,extend) {
      m.visible = extend > .015;
      delta.set(0,0,1).applyQuaternion(rod.quaternion);
      p.copy(rod.position).addScaledVector(delta,.24*rod.scale.x);
      ring(0,.022);
      for (let i=1; i<=blank; i++) {
        const u = i/blank, a = bend*u*(.54+u*.46);
        delta.set(0,-sin(a),cos(a)).applyQuaternion(rod.quaternion);
        p.addScaledVector(delta,1.90*extend/blank);
        ring(i,.019-.011*u+(i%6<2?.0035:0));
      }
      tip.copy(p);
    },
    draw(end,sag,heat) {
      if (heat!==lastHeat) {
        paint.copy(silk).lerp(hot,heat);
        for (let i=(blank+1)*divs; i<count; i++) colour.setXYZ(i,paint.r,paint.g,paint.b);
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
  const end = float.position, from = new T.Vector3();
  return (f, y, cue) => {
    const { cast:t, bite, d } = f, reel = f.pull<0 ? -1 : t-f.pull;
    const release = smooth(CAST.release, CAST.splash, t);
    // Once the line has left the water, only the *last* actual ring
    // can finish expanding. A missed hook cannot trigger a future bite.
    const age = t-bite, last = f.hook>=0 ? f.hook-bite : f.pull < 0 ? age : f.pull-bite;
    const nibble = t<CAST.splash ? -3 : age+CAST.nibble*Math.min(f.nips,Math.ceil(-last/CAST.nibble));
    const tap = f.pull>=0 || age>=0 || nibble<0 ? 0 : sin(Math.min(1,nibble/.236)*Math.PI);
    const run = f.caught ? smooth(.015,CAST.breach,reel) : 0;
    const up = f.caught ? smooth(CAST.breach,CAST.show,reel) : 0;
    const pull = !f.caught ? smooth(.036,.349,reel) : 0;
    const drop = smooth(CAST.toss,CAST.toss+.435,reel);
    const wind = smooth(.08,.29,t)*(1-release);
    const dip = smooth(0,.12,last)*(1-up-pull);
    const fight = f.hook>=0 && FIGHT[f.kind].wind>0;
    const swim = fight ? smooth(0,.23,t-f.hook)*(1-run-pull) : 0;
    const heat = Math.max(cue.warning*.79,Math.min(1,f.stress)*swim);
    const extend = smooth(.67,.96,f.age);
    line.bend(rod,cue.bend+.092*tap+.19*dip,extend);

    const bob = .021*sin(6*t) + .013*cos(4.4*t);
    // fishingSpot verifies a strip of water from d-.4 to d. Fight
    // sideways, then break the surface inside it even on a steep bank.
    const v = run*(1-run)*4;
    const breach = d-.24;
    end.set(.078*sin(3*t)*(1-run)+v*.251*sin(20*t)+.253*cue.strain,
      y+bob-.088*tap-dip*.29+.22*swim, d-.03-.068*dip-run*.142+v*.088*cos(19*t)
      +swim*(.044*cos(11*t)-.18*f.wound/(FIGHT[f.kind].wind || 1)));
    const approach = t-(bite-CAST.nibble*f.nips);
    const closing = smooth(-1.21,.06,approach);
    const escape = smooth(0,.44,reel);
    shade.opacity = .54*smooth(-1.19,-.73,approach)*(1-(f.caught ? run : escape));
    for (let i=0;i<shoal.length;i++) {
      const shadow=shoal[i];
      shadow.visible=shade.opacity>.005 && f.kind===i;
      if (!shadow.visible) continue;
      const slip = f.caught ? 0 : escape;
      const shake = sin(t*(fight?26:15));
      shadow.position.set(.53*(1-closing)+.039*shake+.27*cue.strain+slip*.49,
        y+.019, d-.39+.317*closing-.083*(1-tap)+.032*shake-.19*swim-.53*slip);
      shadow.rotation.set(1.571,-.71+.97*closing+shake*.18+.73*cue.strain+2.1*slip,0,"YXZ");
      shadow.scale.set(1.38,1.26,.042);
      shadow.children[0].rotation.z=.58*sin(t*17-.64);
    }
    const reset = smooth(CAST.toss,CAST.recast-.08,reel);
    const dry = 1-release+pull;
    if (dry>0) {
      from.copy(line.tip);
      from.y -= .43;
      from.z -= .22+wind*.35;
      end.lerp(from,dry);
      end.y += release*(1-release)*1.38;
    }
    if (up>0) {
      const swing = .125*sin((reel-.95)*8.6)*Math.exp(-Math.max(0,reel-.95)*1.87);
      from.set(.102+swing+.276*smooth(1.01,1.28,reel),
        1.01+sin(5*reel)*.044+.194*smooth(1.03,1.23,reel)-.134*smooth(1.64,2.53,reel),
        1.03+.064*cos(reel*5)+.53*swing);
      end.lerp(from,up);
      end.y += 3.36*up*(1-up);
      end.x += .49*up*(1-up);
    }
    float.rotation.x = .06*sin(6*t) + wind*.75 - (1-release)*release*3.3 - tap*.51;
    float.visible = extend>.15 && !(up>.001 && drop<.085);
    float.scale.setScalar(Math.min(1,extend*2));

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
    if (extend<1) from.lerp(line.tip,1-extend);
    line.draw(from,.036*extend*(1-swim) + .45*dry*(1-dry) + .036*up,heat);
    if (f.caught && reel>=CAST.toss+.367) {
      wave(pail.position.x,pail.position.y+PAIL.rim,pail.position.z,reel-CAST.toss-.367,.57,true);
      return;
    }
    if (swim>.05 && cue.run>=0 && cue.run<1.02) {
      wave(end.x,y,end.z,cue.run% .355,.32+.28*Math.abs(cue.strain));
      return;
    }
    const jumping = reel>CAST.breach && f.caught;
    const impact = jumping ? reel-CAST.breach : last>=0 ? age : nibble>=0 ? nibble : t-CAST.splash;
    wave(0,y,jumping?breach:d,impact,jumping?1.23:last>=0?.87:nibble>=0?.14:.6);
  };
}
