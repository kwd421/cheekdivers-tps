// The simulation owns the break. This client-side assembly uses the same
// Jolt world, fixed clock and interpolation as falling characters. No per-
// fragment network state. Bolted sections stay kinematic until they yield.
import { BatchedMesh, Color, Matrix4, Quaternion, Vector3, MathUtils } from "three";

import { breachHeight } from "../../../content/combat/support-pod.js";
import { blastPressure, shockwaveRadius } from "../../../rules/simulation/grenade-rules.js";

export const frameDetailRange=54;
export const rubbleLifetime=10;
export const plungerHalf=[.53,.8,.51];
const {clamp}=MathUtils;
const at=new Vector3(), turn=new Quaternion(), offset=new Vector3(), vec=new Vector3();
const zero=[0,0,0], pose=new Float64Array(7);

// A single multi-draw across sites. Reserve each unique cut once, well
// before shader warmup. A settled panel only occupies a matrix slot.
const tint=new Color(), basis=new Matrix4(), unit=new Vector3(1,1,1);
export function batchFractures(mapRoot,structures) {
  if (!structures.length) return;
  const unique=new Map();
  let vertices=0, count=0;
  for (const frame of structures) for(const {geometry} of frame.panels) {
    count++;
    if (unique.has(geometry)) continue;
    unique.set(geometry,null);
    vertices+=geometry.attributes.position.count;
  }
  const batch=new BatchedMesh(count,vertices,0,structures[0].material);
  batch.name="Broken structural sheets";
  batch.castShadow=batch.receiveShadow=true;
  // Same 54 m LOD as the standing shell. Use its silhouette for shadow
  // maps too. BatchedMesh rebuilds these draw ranges for each camera.
  const outline=new Uint32Array(count);
  batch.setCustomSort((draws,camera)=>{
    const far=camera.isOrthographicCamera ? -Infinity : frameDetailRange*camera.zoom;
    for(const draw of draws) if(draw.z>far) draw.count=outline[draw.index];
  });
  // The parent bounds change on impact; cull the panels individually.
  batch.frustumCulled=batch.visible=false;
  batch.userData.loosePanels=batch.userData.liveShadow=batch.userData.noOutline=true;
  for(const geo of unique.keys()) unique.set(geo,batch.addGeometry(geo));
  // Only unpower emissive inserts. Keep the original pane, plate,
  // painted seal and folded trim addresses (including their dimensions).
  const {uv,color}=batch.geometry.attributes;
  for(let i=0;i<uv.count;i++) {
    const u=uv.getX(i), tile=Math.floor(u);
    if (Math.abs(u-3)<.5 || tile===32 || tile===72 || tile===120) {
      uv.setX(i,tile>=8 ? u-16 : 1);
      color.setXYZ(i,.219,.082,.176);
    }
  }
  for(const frame of structures) {
    frame.batch=batch;
    for(const p of frame.panels) {
      p.index=batch.addInstance(unique.get(p.geometry));
      outline[p.index]=p.geometry.userData.outlineCount ?? p.geometry.attributes.position.count;
      batch.setVisibleAt(p.index,false);
      batch.setColorAt(p.index,tint.setRGB(1,1,1));
    }
  }
  mapRoot.add(batch);
}

export class FrameFailure {
  constructor(root,spec,floor,material) {
    this.material=material;
    this.root=root;
    this.spec=spec;
    this.floor=floor;
    this.panels=[];
    this.inverse=new Matrix4();
    this.space=new Matrix4();
    this.local=new Quaternion();
    this.started=false;
    this.age=0;
    this.cause=new Vector3();
    this.lastHit=-1;
    this.nextCue=0;
    this.finished=false;
  }
  add(node,part) {
    this.panels.push({node,...part, pool:null, handle:null, pinned:true, hit:0,
      current:new Float64Array(7),previous:new Float64Array(7),n:7, speed:0,
      impulse:new Vector3(), point:new Vector3(), contact:new Vector3()});
  }

  start(side,impact) {
    this.started=true;
    const {root,spec,stage}=this, {height:h,w,d}=spec;
    const {u=0,v=-side*d/2,height=1,vertical=false,pressure=0}=impact??{};
    // A storey above a broken leg pitches into that missing support.
    // A squat structure or a direct hit carries only the radial impulse.
    const slender=vertical ? 0 : clamp((h-Math.max(w,d))*.34,0,1);
    // An interior pulse lifts the light roof and drives both slopes
    // off the ridge. A strike from above still punches inward.
    const inside=Math.min(w/2-Math.abs(u),d/2-Math.abs(v));
    const vent=vertical ? 0 : clamp(inside*2,0,1)*Math.min(1,pressure/12);
    this.side=side;
    this.power=clamp(.39+.07*Math.sqrt(w*d)+.036*h+.03*pressure,.58,2.21);
    this.originX=clamp(u,-w/2,w/2);
    this.originZ=clamp(v,-d/2,d/2);
    this.originY=clamp(height,0,h);
    root.updateWorldMatrix(true,false,true);
    this.inverse.copy(root.matrixWorld).invert();
    // The same packet can contain several bombs before our first physics
    // tick. Only the explosion which broke this frame is already accounted for.
    this.primaryPending=!vertical && pressure>0;
    this.topStrike=vertical;
    this.cause.set(u,height,v).applyMatrix4(root.matrixWorld);
    this.local.setFromRotationMatrix(this.inverse);
    const world=stage?.physics?.ragdolls, {batch}=this;
    if(!world || !batch) { this.finished=true;return; }
    if(impact?.drop && stage.drops) {
      this.rise=impact.drop;
      this.drop=world.take(stage.drops,[this.cause.x,this.cause.y+plungerHalf[1],this.cause.z,0,0,0,1],zero);
      if(this.drop) world.pin(this.drop,true);
    }
    batch.visible=true;
    this.space.copy(batch.parent.matrixWorld).invert();
    let first=Infinity;
    for(const panel of this.panels) {
      const {node,center,current,previous,half,mass,type,impulse,point}=panel;
      // A door can be anywhere in its swing when the wall breaks.
      at.copy(center);
      basis.copy(root.matrixWorld);
      if(node) {
        node.visible=false;
        at.applyMatrix4(node.matrix);
        basis.multiply(node.matrix);
      }
      batch.setMatrixAt(panel.index,basis.premultiply(this.space));
      batch.setVisibleAt(panel.index,true);
      const x=at.x,z=at.z,y=at.y;
      const dx=x-this.originX, dz=z-this.originZ,dy=y-this.originY;
      const gap=Math.hypot(Math.max(0,Math.abs(dx)-half[0]),
        Math.max(0,Math.abs(dy)-half[1]),Math.max(0,Math.abs(dz)-half[2]));
      // A pinned collider passes straight through another kinematic
      // collider. Release a panel at the leading edge of the incoming
      // load even when its support chain would otherwise last longer.
      panel.punchY=this.drop && Math.abs(dx)<half[0]+plungerHalf[0] &&
        Math.abs(dz)<half[2]+plungerHalf[2] ? y+half[1]+root.matrixWorld.elements[13] : -Infinity;
      const light=type==="leaf", flat=type==="roof";
      const near=1/(1+.47*gap);
      panel.soot=(vertical ? .17 : Math.min(.72,.4+.016*pressure))*near*near;
      panel.charAt=gap*.027;
      panel.scorched=false;
      panel.lastPush=-1;
      panel.landed=false;
      const crown=clamp(y/h,0,1);
      const topLoad=vertical && flat && gap<.7;
      // The closer to the breach, the less support remains. A floor above
      // the opening carries its load briefly, a direct roof strike punches in.
      const speed=vertical ? 9.5 : 5.6+.41*pressure;
      panel.delay=gap/speed+(light ? 0 : topLoad ? 0 : vertical ? .1 :
        crown*(.42+.034*h)*(1-near*.84)/(1+.026*pressure));
      first=Math.min(first,panel.delay);

      // Resolve a shock from the contact into each plate and a moment
      // at its nearest loaded edge. Use the centre of the blast for
      // direction: an outside shot pushes IN and a grenade inside pushes OUT.
      const span=Math.max(half[0],half[2]);
      const towardX=x-u,towardZ=z-v;
      let nx=towardX,nz=towardZ;
      // On a vertical strike the punch runs along the lintel. Projecting
      // it onto the normal flung the entire shutter across the doorway.
      if(vertical && Math.abs(dy)<h && gap<2.6) {
        // The rim of the plunging pod wedges the nearest sheets apart
        // along their shorter bearing. Hoists slide out along their rail.
        if(type==="front" || type==="back") {
          nx+=Math.sign(nx||side)*1.23; nz*=.32;
        } else if(type==="left" || type==="right") {
          nz+=Math.sign(nz||side)*1.23; nx*=.32;
        }
      }
      if(!vertical && (type==="front" || type==="back")) { nx*=.19; nz=Math.sign(nz||side)*Math.max(.7,Math.abs(nz)); }
      if(!vertical && (type==="left" || type==="right")) { nz*=.19; nx=Math.sign(nx||side)*Math.max(.7,Math.abs(nx)); }
      const ray=Math.hypot(nx,nz);
      if(ray<.01) { nx=0; nz=side; } else { nx/=ray; nz/=ray; }
      const drive=vertical ? 5.4 : 1.37+Math.min(10,.54*pressure);
      const wall=type==="front" || type==="back" || type==="left" || type==="right";
      const scatter=(light ? 1.28 : 1)*(drive*near+(wall ? 1.47 : .76));
      // A wall rocks off its shoe even when the remote end only loses
      // support. Lighter panels travel further than a masonry section.
      const roll=flat ? (vertical && gap<1.1 ? 1.13 : .46) : light ? 1.13 : wall ? 1.23 : 1.08;
      const lift=vertical ? -near*(topLoad ? 11.5 : 3.4) :
        (flat ? (height>y ? -.89 : .55*near) : .31)*scatter-.54*crown;
      impulse.set(nx*scatter*roll, lift, nz*scatter*roll);
      point.set(clamp(-dx*.57,-half[0]*.79,half[0]*.79),
        clamp((height-y)*.47,-half[1]*.84,half[1]*.84),
        clamp(-dz*.57,-half[2]*.79,half[2]*.79));
      // At the unsupported edge a ground shock pulls the foot out; a
      // taller strike bends the head of the column over its broken shoe.
      if(!flat && !light && half[1]>.45) {
        const lever=(height-y)/half[1];
        // Far gables are levered out by the departing roof. Lower
        // panels directly hit can be kicked in from the foot instead.
        const hinge=wall && gap>2.8 ? 1 : Math.sign(lever||1);
        point.y=half[1]*hinge*clamp(.64+.22*Math.abs(lever),.64,.9);
      }
      // The roof shears its shoes. The opposite eave tries to stay up
      // while the broken edge pitches into the opening.
      if(flat) {
        if(Math.abs(point.x)<.1) point.x=.29*span*Math.sign(x||side);
        point.y=-half[1]*.5;
        if(vent && height<y && panel.sheet) {
          const air=5.2*vent/(1+gap*.22);
          impulse.y+=air;
          impulse.x+=2.3*air*x/(w*.5);
          impulse.z+=2.3*air*z/(d*.5);
        } else if(!vertical && gap>1.35) impulse.y-=clamp(gap*.49,.64,2.95);
      }
      const lean=slender*clamp((dy-half[1]-1.8)/5,0,1);
      if(lean>0) {
        const sweep=clamp(pressure*.17,.59,2.37)*lean;
        impulse.x=impulse.x*(1-.79*lean)+sweep*this.originX*2/w;
        impulse.z=impulse.z*(1-.79*lean)+sweep*this.originZ*2/d;
        impulse.y-=lean*(flat?.68:2.26);
        point.multiplyScalar(1-.76*lean);
      }
      turn.copy(this.local).invert();
      impulse.multiplyScalar(mass).applyQuaternion(turn);
      point.add(at).applyMatrix4(root.matrixWorld);
      at.applyMatrix4(root.matrixWorld).toArray(current);
      if(node) turn.multiply(node.quaternion);
      turn.toArray(current,3);
      previous.set(current);
      panel.handle=world.take(panel.pool,current,zero);
      world.pin(panel.handle,true);
    }
    for(const panel of this.panels) panel.delay-=first;
    stage.falling.add(this);
  }
  before(dt) {
    this.age+=dt;
    this.primaryPending=false;
    const world=this.stage.physics.ragdolls;
    let bottom=Infinity;
    if(this.drop) {
      bottom=this.cause.y-this.rise+breachHeight(this.rise,this.age);
      world.movePinned(this.drop,this.cause.x,bottom+plungerHalf[1],this.cause.z,dt);
    }
    for(const p of this.panels) {
      if(!p.pinned) continue;
      if(p.support && p.delay>this.age) {
        // A torn joint cannot carry the next floor. Off-axis hits leave
        // the opposite side carrying the roof while this edge starts to tip.
        let held=false;
        for(const i of p.support) if(this.panels[i].pinned) { held=true;break; }
        if(!held) p.delay=Math.min(p.delay,this.age+.061);
      }
      if(p.delay>this.age && bottom>p.punchY) continue;
      p.pinned=false;
      world.pin(p.handle,false);
      world.impulse(p.handle,p.impulse.x,p.impulse.y,p.impulse.z,p.point);
    }
  }

  // A later explosion can knock a free panel back or break a remaining
  // connection. It never calls the damage code again.
  strike(source,blast,launch) {
    if(this.finished) return;
    if(this.primaryPending && this.cause.distanceToSquared(source)<.005) {
      this.primaryPending=false;
      return;
    }
    const world=this.stage.physics.ragdolls, reach=shockwaveRadius(blast,launch);
    for(const p of this.panels) {
      at.fromArray(p.current);
      vec.subVectors(at,source);
      const d=vec.length();
      if(d>reach+Math.hypot(...p.half)) continue;
      turn.fromArray(p.current,3).invert();
      offset.copy(vec).applyQuaternion(turn);
      const [x,y,z]=p.half;
      const distance=Math.hypot(Math.max(0,Math.abs(offset.x)-x), Math.max(0,Math.abs(offset.y)-y),
        Math.max(0,Math.abs(offset.z)-z));
      const pressure=blastPressure(distance,blast,launch,reach);
      if(!pressure) continue;
      // A rapid gun burst couples into a plate before the preceding
      // impulse has decayed. Do not re-launch an entire roof each tick.
      const coupled=clamp((this.age-p.lastPush)/.23,.16,1);
      p.lastPush=this.age;
      vec.multiplyScalar(coupled*Math.min(13,.72*pressure)*p.mass/(d+.45));
      if(p.type==="roof" && vec.y>0) vec.y*=.51;
      if(p.pinned) {
        p.delay=this.age;
        p.impulse.add(vec);
      } else {
        at.lerp(source,.16);
        world.impulse(p.handle,vec.x,vec.y,vec.z,at);
      }
    }
  }
  after(dt) {
    const world=this.stage.physics.ragdolls;
    let busy=!!this.drop && this.age<.5, moving=false;
    for(const p of this.panels) {
      if(p.pinned) {busy=true;continue;}
      if(world.awake(p.handle)) busy=true;
      const {current:a,previous:b}=p;
      b.set(a);
      world.read(p.handle,a);
      // A stopped fall transfers momentum to the slab. Sample the downward
      // corner at this *physics* tick, even when two steps share a render.
      const vy=(a[1]-b[1])/dt, delta=vy-p.speed;
      if(this.age>6.5) {
        const dx=a[0]-b[0],dy=a[1]-b[1],dz=a[2]-b[2];
        const dot=a[3]*b[3]+a[4]*b[4]+a[5]*b[5]+a[6]*b[6];
        if(dx*dx+dy*dy+dz*dz>.16*dt*dt || 1-Math.abs(dot)>.033*dt*dt) moving=true;
      }
      if(!p.landed && this.age>.13 && p.speed<-2.24 && delta>1.35) {
        const {half,contact}=p;
        turn.fromArray(a,3);
        vec.set(0,-1,0).applyQuaternion(turn.invert());
        offset.set(...half);
        offset.x*=clamp(vec.x*5,-1,1);
        offset.y*=clamp(vec.y*5,-1,1);
        offset.z*=clamp(vec.z*5,-1,1);
        offset.applyQuaternion(turn.invert()).add(at.fromArray(a));
        const y=this.floor?.(offset.x,offset.z) ?? this.root.position.y;
        const power=Math.min(delta,-p.speed)*Math.sqrt(p.mass);
        if(offset.y-y<.87 && power>p.hit) {
          p.landed=true;
          p.hit=power;
          contact.copy(offset).applyMatrix4(this.inverse);
        }
      }
      p.speed=vy;
    }
    // Do not freeze an airborne or tipping piece at a fixed cue.
    // Drop a resting island with sub-pixel jitter and bound runaway bodies.
    if(!busy || (this.age>6.5 && !moving) || this.age>rubbleLifetime-2) {
      if(this.drop) { world.release(this.drop);this.drop=null; }
      // Retire the physics before lowering the picture. Measure each
      // panel once, in its final orientation, against its own patch of ground.
      this.settled=Math.max(3,this.age);
      for(const p of this.panels) {
        const [x,y,z]=p.current;
        const ground=this.floor?.(x,z) ?? this.root.position.y;
        vec.set(0,1,0).applyQuaternion(turn.fromArray(p.current,3).invert());
        const [w,h,d]=p.half;
        p.depth=Math.max(.1,y-ground+Math.abs(w*vec.x)+Math.abs(h*vec.y)+Math.abs(d*vec.z)+.18);
        p.previous.set(p.current);
        world.release(p.handle);
        p.handle=null;
      }
      this.stage.falling.delete(this);
      this.finished=true;
    }
  }
  draw(dt,view) {
    const {spec:{w,d},age,root,power,side}=this;
    if(!this.announced) {
      this.announced=true;
      view?.strain?.(root,w,d,this.originY,side,this.originX,this.originZ);
      if(this.topStrike) view?.punch?.(this.cause,power);
      else view?.collapse?.(root,w,d,side,power,0,this.originX<0?-1:1);
    }
    let blow=null, sink=0;
    if(this.finished) {
      if(this.settled==null) return false;
      this.age+=dt;
      if(this.age>=rubbleLifetime) {
        for(const p of this.panels) this.batch.setVisibleAt(p.index,false);
        return false;
      }
      sink=MathUtils.smoothstep(this.age,this.settled,rubbleLifetime);
    }
    for(const p of this.panels) {
      if(!p.scorched && age>=p.charAt) {
        const f=Math.min(1,(age-p.charAt)/.22), soot=p.soot*f*(2-f);
        this.batch.setColorAt(p.index,tint.setRGB(1-soot,1-1.05*soot,1-1.11*soot));
        p.scorched=f===1;
      }
      if(p.pinned) continue;
      const values=this.finished ? p.current : this.stage.frames(p,pose);
      turn.fromArray(values,3);
      at.fromArray(values).sub(offset.copy(p.center).applyQuaternion(turn));
      if(sink) at.y-=p.depth*sink;
      this.batch.setMatrixAt(p.index,basis.compose(at,turn,unit).premultiply(this.space));
      if(p.hit && (!blow || p.hit>blow.hit)) blow=p;
    }
    if(blow && blow.hit>42 && age>=this.nextCue) {
      const {x,z}=blow.contact;
      const force=power*clamp(.29+blow.hit/352,.35,1.35);
      const primary=this.lastHit<0;
      if(primary || (blow.hit>152 && age<3.15)) view?.land?.(root,Math.min(1.5,w*.16),z,false,force,x);
      else view?.settle?.(root,x,z,force);
      view?.collapse?.(root,w,d,side,force,primary?1:2,x<0?-1:1);
      this.lastHit=age;
      this.nextCue=age+.45;
    }
    for(const p of this.panels) p.hit=0;
    return true;
  }
}
