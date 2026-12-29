import * as THREE from "three";
import { MeshEffectBatch } from "../../engine/render/effect-batch.js";
import { factoryFinish } from "./geometry/factory-paint.js";
import { groundDistance } from "../../engine/areas.js";
import { actorFrame } from "../game/actor-snapshot.js";
import { workGrip } from "./geometry/props.js";
import { angleDelta, lerp, smooth } from "../../engine/lib/math/scalar.js";
import { units } from "../../rules/campaign/job-cargo.js";

// The same mesh travels from its rest to the operator and then to the
// receiver. The sockets move with the load until the hands let go.
function carry(pack,cargo,actor,origin,dock,clock,t) {
  const { bag,grip,from,held,stock }=pack, { stance,grips }=grip;
  const { root }=actor, motion=cargo.handoff.motion;
  const push=motion==="push", toss=motion==="toss";
  const walk=actorFrame(actor);
  // Once the arm takes the bag the visible root is already constrained.
  // Take moving feet from the same interpolated frame as the player.
  if (toss && t) from.copy(walk.transform.position).sub(origin);
  else if (!pack.active) from.copy(root.position).sub(origin);
  if (!pack.active) pack.yaw=root.rotation.y;
  const release=toss && dock===pack.warp ? .4 : .52;
  const wind=Math.min(1,t/release), dip=smooth(0,.47,wind);
  const step=smooth(0,toss ? release*.8 : .56,t);
  const lower=smooth(.06,.58,t), set=smooth(.49,.64,t)-smooth(.64,.743,t);
  const extend=1.154*smooth(.595,.86,t)-.154*smooth(.86,1,t);
  const x=dock.x+(stock?.lane ?? 0), z=dock.z;
  const face=toss ? Math.atan2(x-from.x,z-from.z) : push ? 0 : Math.PI;
  const yaw=pack.yaw+step*angleDelta(pack.yaw,face), s=Math.sin(yaw), c=Math.cos(yaw);
  // Approach the back end of the log, or the near edge of the lift.
  // No change to the collision body or the camera.
  const back=push ? 1.54-.13*extend : .71;
  const px=toss ? from.x : lerp(from.x,x,step), pz=toss ? from.z : lerp(from.z,z+(push?-back:back),step);
  stance.x=origin.x+px; stance.z=origin.z+pz; stance.yaw=yaw;
  let side, front, height, turn=0, tilt=0, span, depth, palm, air=0;
  const stride=walk.moving ? Math.sin(walk.gaitPhase-.38) : 0;
  const bob=(.01*Math.sin(clock*4)+.043*stride*stride)*(1-step);
  grip.bend=.072*(lower-.52*extend);
  grip.lean=.19*lower+.11*extend;
  grip.twist=.23*(smooth(0,.28,t)-lower);
  grip.nod=.08*(smooth(.11,.7,t)-extend);
  if (push) {
    // Slide forwards off the shoulder before bringing the bundle to centre.
    // On the outside of the head. Set the nose on the rollers, then
    // drive the last stretch from the hips, with a little recoil.
    const slide=smooth(.12,.57,t), effort=Math.sin(Math.PI*slide);
    // Step beside the tail instead of hiding the bite behind the head.
    // The hands still follow the sockets on the bundle, on the same lane.
    stance.x+=.49*slide;
    stance.yaw-=.36*slide;
    side=-.746*(1-smooth(.25,.62,t));
    front=.16+.96*slide-.093*set+.29*extend+.048*stride*(1-step);
    height=lerp(from.y+1.226,dock.y,slide)+.112*effort+bob;
    turn=Math.PI/2;
    tilt=(.121+.054*stride)*(1-slide)-.118*effort;
    span=.18; palm=-.28+.133*slide; depth=.042-.997*slide;
    grip.bend+=.057*effort+.079*set;
    grip.lean+=.086*extend-.119*set;
    grip.nod+=.075*set-.09*(smooth(.64,.89,t)-smooth(.89,1,t));
    grip.twist-=.188*(1-slide);
    grip.lean+=.121*(1-slide);
  } else if (toss) {
    // Plant, load the outside hip, uncoil. The handle follows the hips,
    // then the bottom trails the handle until the throwing hand opens.
    const drive=smooth(.49,.901,wind), swing=wind<.592 ? 0 : ((wind-.592)/.408)**2;
    const scoop=smooth(.52,1,wind);
    const size=.6+.39*Math.sqrt(units(held)/cargo.capacity);
    air=Math.max(0,(t-release)/(1-release));
    const pendulum=(1-dip)*stride;
    side=-.51-.344*dip+.254*scoop;
    front=.12-.53*dip+.61*scoop+.32*swing+.103*pendulum;
    height=from.y+.54+bob-.149*dip+.127*scoop+.437*swing;
    span=0;
    tilt=-.646*dip+.544*swing+.86*air+.075*pendulum;
    const weight=Math.max(0,clock-pack.received);
    const settle=.292*Math.sin(23*weight)*Math.exp(-7.67*weight)*(1-dip);
    tilt+=.826*settle;
    height-=.564*settle;
    const stretch=1-.186*dip+.396*swing-.21*smooth(0,.43,air)-settle;
    bag.scale.setScalar(size/Math.sqrt(stretch));
    bag.scale.y=size*stretch;
    palm=.402*bag.scale.y; depth=-.185*bag.scale.z;
    grip.bend=.162*(dip-drive)+.036*smooth(.07,.41,air)+.18*Math.max(0,settle);
    grip.twist=-.783*dip+1.126*drive;
    grip.lean=.314*dip-.527*drive;
    grip.nod=.155*(smooth(.15,.63,wind)-scoop)-.107*swing;
  } else {
    // Both red bands face up. Lower the stack flat onto the shelf.
    const lift=smooth(.09,.57,t);
    side=.036*stride*(1-step); front=.478+.092*lift-.086*set+.14*extend;
    height=lerp(from.y+.632,dock.y,lift)+.136*(lift-extend)+.064*set+bob;
    turn=Math.PI;
    tilt=.033*stride*(1-step)+.096*Math.sin(Math.PI*lift)-.078*set;
    grip.twist+=.169*(set-.45*extend);
    grip.lean+=.103*extend-.116*set;
    grip.nod+=.091*(smooth(.6,.86,t)-smooth(.86,1,t));
    span=.24; palm=-.196; depth=-.218-.09*lift;
  }
  bag.position.set(px+side*c+front*s,height,pz-side*s+front*c);
  grip.part=air ? null : bag;
  grip.gun.position.copy(bag.position);
  grip.gun.position.y+=.122*smooth(0,.26,air);
  if (air) {
    bag.position.lerp(dock,air);
    bag.position.y+=2.25*air*(1-air);
  }
  let heading=yaw+turn;
  if (!toss && !t) {
    const age=clock-pack.grabbed, lift=smooth(.037,.432,age);
    const strain=Math.sin(Math.PI*lift), drop=Math.max(0,age-.422);
    bag.position.lerp(stock,1-lift);
    bag.position.y+=.265*strain-.082*Math.sin(26*drop)*Math.exp(-11*drop);
    heading-=angleDelta(0,pack.pickYaw+turn)*(1-lift);
    tilt=tilt*lift-.129*strain;
    grip.bend+=.16*(1-lift)+.065*strain;
    grip.lean+=.31*(1-lift);
  }
  // The weapon is free as soon as a reach is interrupted. Draw the
  // undelivered load back with the short step out of the working stance.
  if (!t && clock-pack.recover<.21) {
    const back=1-smooth(0,.21,clock-pack.recover);
    bag.position.lerp(pack.returnFrom,back);
    heading+=angleDelta(heading,pack.returnYaw)*back;
  }
  bag.rotation.set(0,heading,tilt,"YXZ");
  bag.updateMatrix();
  // One arm swings free with a bag or timber. A newspaper stack
  // needs both hands under its long edges as it leaves the tray.
  if (!t) grip.gun.position.copy(bag.position);
  grip.mobile=toss && walk.moving && !air;
  grip.oneHand=toss || (push && t<.42);
  grip.reach=toss ? 1-smooth(.15,.75,air) : smooth(0,.18,clock-pack.grabbed);
  grip.clench=grip.reach*(1-smooth(0,.22,air));
  grip.gun.rotation.set(0,yaw,toss ? tilt : 0,"YXZ");
  grip.gun.updateMatrix();
  for (let i=0;i<2;i++) {
    const hand=grips[i];
    hand[0]=toss ? 0 : i ? -span : span;
    if (push && i) hand[0]+=.413*(1-smooth(.23,.56,t));
    hand[1]=palm; hand[2]=depth;
  }
  if (t) actor.view.handwheel=grip;
  else actor.view.parcel=grip;
}

// A half-turn in flight. Put the light edge on the same curved path as
// the cloth, including when another player throws across our field of view.
function throwAt(out,u,x,y,z,s,c,gate) {
  const v=u+.518*u*(1-u)*(1-2*u), side=-.6-.776*Math.sin(Math.PI*u);
  out.set(x+.52*s+side*c,y+.955,z+.52*c-side*s).lerp(gate,v);
  out.y=lerp(y+.955,gate.y,u)+(1.82+.668*(1-u))*u*(1-u);
  return v;
}

// The throw, the intake spray and the cloth's leading edge all fit in
// one fixed batch. No trails are kept after the authoritative receipt.
function parcelLight(live,warp) {
  const batch=new MeshEffectBatch(live,new THREE.OctahedronGeometry(1),
    new THREE.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false}),64,{order:3,fixed:true});
  batch.mesh.userData.noOutline=true;
  const pos=new THREE.Vector3(), end=pos.clone(), size=pos.clone(), axis=new THREE.Vector3(0,1,0), q=new THREE.Quaternion();
  const cream=new THREE.Color(0xfff5a8), gold=new THREE.Color(0xffad27), mint=new THREE.Color(0xacfff8);
  const face=warp.quaternion, gate=warp.position;
  return {
    begin(){ batch.clear(); },
    trail(u,x,y,z,s,c) {
      const surge=Math.sin(Math.PI*u);
      for (let i=0;i<3;i++) {
        const t=u-.052-i*.047;
        if (t<=0) break;
        const dt=Math.min(t,.057+.033*Math.abs(2*t-1));
        throwAt(pos,t-dt,x,y,z,s,c,gate);
        throwAt(end,t,x,y,z,s,c,gate);
        end.sub(pos);
        const r=surge*(.078-i*.018);
        pos.addScaledVector(end,.5);
        const offset=(i-1)*.47*surge;
        pos.x+=c*offset; pos.z-=s*offset; pos.y-=Math.abs(offset)*.69;
        size.set(r,end.length()*.72,r);
        batch.add(pos,q.setFromUnitVectors(axis,end.normalize()),size,i===1?cream:gold,surge*.84);
      }
    },
    end() {
      const u=warp.material.uniforms.receipt.value, load=warp.material.uniforms.delivered.value;
      // Outer points catch light a beat after the long leading strokes.
      if (warp.visible && u>=0 && u<1) {
        const n=load===1 ? 15 : 9;
        for (let i=0;i<n;i++) {
          const t=(u-.047*(i%4))/.826;
          if (t<0 || t>=1) continue;
          const a=i*2.4+load*3.4+.188*t, spread=1-(1-t)**3;
          const ray=i%3===0, r=.395+(1.94+load*.75+.42*Math.sin(i*6.69))*spread;
          const fall=t*t*(ray ? .68 : 1.32), fade=1-smooth(.29,1,t);
          pos.set(r*Math.cos(a),r*Math.sin(a)-fall,.12+.81*spread).applyQuaternion(face).add(gate);
          q.setFromAxisAngle(end.set(0,0,1),a-1.571-(ray ? 0 : t*3.5)).premultiply(face);
          if (ray) {
            size.set(.085*fade,.973*(1-t)**2,.071*fade);
            batch.add(pos,q,size,cream,fade);
          } else {
            const d=(.17+.145*load)*Math.sin(t*3.14159);
            size.set(.32*d,d,d*.36);
            batch.add(pos,q,size,i%2 ? mint : gold,fade);
            size.set(.85*d,.261*d,d*.36);
            batch.add(pos,q,size,cream,fade);
          }
        }
      }
      batch.flush();
    }
  };
}

// Visuals only. All owners, stock and deposits come from the mission snapshot.
// Draw one batch per variety, even when a whole lane is moving at once.
export function cargoDisplay(site, cargo, models, makePack, destination, available = null) {
  const live=site.userData.workLive, origin=site.position, temp=new THREE.Object3D();
  const batches=models.map((model,row)=>{
    // Three caches the last program per material. A plain mesh must not
    // keep evicting its instanced variant on each render pass.
    const capacity=model.section ? model.section.length*cargo.goods.filter(g=>g.row===row).length : cargo.goods.length;
    const group=new THREE.InstancedMesh(model.geometry,model.instanceMaterial ?? factoryFinish(true),capacity);
    group.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    group.boundingSphere=new THREE.Sphere(new THREE.Vector3(),21);
    group.receiveShadow=true;
    group.castShadow=!cargo.sweep;
    live.add(group);
    return group;
  });
  const packs = Array.from({length:4},(_,slot)=>{
    const bag=makePack();
    bag.visible=false;
    live.add(bag);
    const grip=workGrip(bag);
    grip.stance={x:0,z:0,yaw:0};
    return {bag,grip,warp:site.userData.warp?.position,yaw:0,load:"load"+slot,id:"carrier"+slot,phase:"handoff"+slot,flight:"flight"+slot,held:0,
      grabbed:-Infinity,received:-Infinity,from:new THREE.Vector3(),active:false,user:null,stock:null,pickYaw:0,
      recover:-Infinity,returnFrom:new THREE.Vector3(),returnYaw:0};
  });
  const single=[{x:0,y:0,z:0,angle:0,lag:0,arc:.77,spin:1}];
  const goods=cargo.goods.map((g,i)=>({g,flag:1<<i,batch:batches[g.row??0],start:-Infinity,
    section:models[g.row??0].section??single,owner:null}));
  const warp=site.userData.warp, incoming=warp?.material.uniforms.receipt;
  const light=warp && parcelLight(live,warp);
  let taken=-1, unloaded, flying=false, carrying=false, visible;
  site.userData.moveGoods = (clock,p,mode)=>{
    const dock=typeof destination==="function" ? destination(clock,p,mode) : destination;
    const show = !available || available(p);
    const changed=taken!==p.taken || visible!==show || unloaded!==p.unloaded;
    unloaded=p.unloaded;
    visible=show;
    if (!changed && !flying && !carrying && taken===p.saved && (!p.unloaded || p.unloaded===p.sent) &&
        (!warp?.visible || incoming.value===1)) return;
    light?.begin();
    taken=p.taken;
    const refresh=changed || flying;
    flying=carrying=false;
    let intake=0;
    for (const pack of packs) {
      const {bag}=pack, load=p[pack.load]??0;
      const id=p[pack.id];
      const gate=pack.warp, flight=p[pack.flight];
      const actor=(load || flight) && (mode.partyById ? mode.partyById.get(id) : mode.player);
      const upright=!!actor?.root && !actor.dead && !actor.extracted && !actor.vehicle;
      bag.visible=upright && !!load;
      let t=bag.visible ? p[pack.phase] ?? 0 : 0;
      if (t && p.sample!=null) {
        const throwing=load&p.saved, limit=throwing ? .4 : 1;
        const duration=throwing ? cargo.escape.windup : cargo.handoff.seconds;
        t=Math.min(limit,Math.max(.001,t+limit*(clock-p.sample)/duration));
      }
      if (pack.user?.handwheel===pack.grip) pack.user.handwheel=null;
      if (pack.user?.parcel===pack.grip) pack.user.parcel=null;
      if (cargo.sweep && load && load!==pack.held && clock>=pack.received+.084) {
        pack.received=clock+(load&p.saved ? .092 : .35);
      }
      if (load && !pack.held) {
        pack.grabbed=clock;
        pack.pickYaw=actor?.root?.rotation.y ?? 0;
        pack.recover=-Infinity;
        if (!cargo.sweep) pack.stock=goods.find(item=>item.flag&load).g;
      } else if (pack.active && !t && bag.visible) {
        pack.recover=clock;
        pack.returnFrom.copy(bag.position);
        pack.returnYaw=bag.rotation.y;
      }
      pack.held=load;
      pack.user=actor?.view;
      if (flight && gate) {
        // A free projectile after release. Its arc no longer follows the
        // carrier's hands, even when the player sprints away or is downed.
        bag.visible=true;
        if (!pack.airborne) pack.launched=(p.sample??clock)-flight.t*cargo.escape.flight;
        const u=Math.min(1,Math.max(flight.t-.08,(clock-pack.launched)/cargo.escape.flight));
        const x=flight.x-origin.x, z=flight.z-origin.z, y=flight.y-origin.y;
        const yaw=Math.atan2(gate.x-x,gate.z-z), s=Math.sin(yaw), c=Math.cos(yaw);
        const trail=smooth(.092,.538,u), rebound=smooth(0,.168,u);
        const enter=smooth(.735,.989,u);
        const v=throwAt(bag.position,u,x,y,z,s,c,gate);
        light.trail(u,x,y,z,s,c);
        bag.rotation.set(2.34*v,yaw+.45*Math.sin(Math.PI*u),-.102+3.53*v,"YXZ");
        intake=Math.max(intake,enter);
        const size=(.6+.39*Math.sqrt(units(flight.load)/cargo.capacity))*(1-enter);
        const stretch=1+.21*(1-rebound)+.72*enter-.102*Math.sin(Math.PI*u);
        bag.scale.setScalar(size/Math.sqrt(stretch));
        bag.scale.y=size*stretch;
        bag.updateMatrix();
        if (u<.538 && upright && !actor.rolling && !actor.facingCamera && !actorFrame(actor).moving &&
            groundDistance(actor.viewFrame.transform.position,flight)<.12) {
          const {grip}=pack;
          grip.part=null;
          grip.mobile=false;
          grip.oneHand=true;
          grip.reach=1-trail;
          grip.bend=.079*Math.sin(trail*Math.PI);
          grip.nod=(-.107+.18*smooth(.04,.32,u))*(1-trail);
          grip.lean=(-.213+.428*rebound)*(1-trail);
          grip.twist=(.343+.174*rebound)*(1-trail);
          grip.clench=1-smooth(0,.101,u);
          grip.stance.x=flight.x; grip.stance.z=flight.z; grip.stance.yaw=yaw;
          const hand=.6-.197*rebound;
          grip.gun.position.set(x+.576*s-hand*c,y+.955+.284*rebound,z+.576*c+hand*s);
          grip.gun.rotation.set(0,yaw,-.102*(1-trail),"YXZ");
          grip.gun.updateMatrix();
          actor.view.handwheel=grip;
        }
      } else if (bag.visible) {
        carry(pack,cargo,actor,origin,load&p.saved ? gate : dock,clock,t);
      }
      pack.active=!!t;
      pack.airborne=!!flight;
      carrying ||= !!load || !!flight;
    }
    if (incoming && intake && incoming.value===1) incoming.value=-intake;
    if (light) { light.end(); carrying ||= warp.visible && incoming.value!==1; }
    if (!refresh) return;
    for (const b of batches) b.count=0;
    for (const item of goods) {
      const {g,batch,flag}=item;
      if (taken&flag) {
        if (!cargo.sweep || p.saved&flag) continue;
        if (changed) {
          const owner=packs.find(k=>k.held&flag);
          if (owner!==item.owner) { item.owner=owner; item.start=clock; }
        }
        if (!item.owner?.bag.visible || clock-item.start>.596) continue;
        flying=true;
      } else item.owner=null;
      for (const piece of item.section) {
        temp.position.set(g.x+piece.x,g.y+piece.y,g.z+piece.z);
        temp.rotation.set(0,piece.angle,0);
        temp.scale.setScalar(1);
        if (item.owner) {
          // Top shelf leaves first. The tins span two aisles, so do not
          // rotate or translate the whole bay as one solid block.
          const t=Math.max(0,(clock-item.start-piece.lag)/.419);
          if (t>=1) continue;
          const u=1-(1-t)**1.92, arc=4*t*(1-t), bag=item.owner.bag;
          // The far shelf crosses the head earlier, while the packet
          // is still high. The near shelf folds directly into the tote.
          const across=(temp.position.x-bag.position.x)*Math.cos(bag.rotation.y)-
            (temp.position.z-bag.position.z)*Math.sin(bag.rotation.y)>1.6;
          temp.position.lerp(bag.position,u);
          if (across) temp.position.y+=.73*arc*(1-t*t);
          temp.position.y+=piece.arc*arc+.14*bag.scale.y*u;
          temp.rotation.x=arc*1.1;
          temp.rotation.z=piece.spin*u;
          temp.scale.setScalar((1-.32*arc)*(1-smooth(.803,1,t)));
        }
        temp.updateMatrix();
        batch.setMatrixAt(batch.count++,temp.matrix);
      }
    }
    for (const b of batches) {
      b.visible=show && b.count>0;
      b.instanceMatrix.needsUpdate=true;
    }
  };
  site.userData.moveGoods(0,{taken:0,saved:0});
}
