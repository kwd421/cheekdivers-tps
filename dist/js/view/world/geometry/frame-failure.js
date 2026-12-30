// Structural failures have a clock of their own. The hit breaks a joint
// straight away. The burden then rolls onto the other supports. The free
// fall only starts when those go, so the final blow still has real speed.
import { MathUtils, Vector3 } from "three";
import { AERIAL_BASE } from "./inspection.js";

const {smoothstep,clamp}=MathUtils;

export class FrameFailure {
  constructor({kind,w,d,height:h}) {
    const post=kind==="guardDeck", upper=kind==="command", tower=kind==="inspection", fork=kind==="forkRelay";
    this.wall=kind==="revetment";
    // Height of the underside which hits first, excluding any upper storey.
    const sill=post?h-.70:upper?3.76:tower?3.45:fork?6.14:Math.max(.74,h-.88);
    const span=Math.min(w,12);
    this.w=w;
    this.d=d;
    this.sill=sill;
    this.release=this.wall?.224:Math.min(1.43,.33+.146*Math.sqrt(sill)+.027*span+.026*h);
    this.pitch=Math.min(.337,.216*sill/d);
    this.roll=Math.min(.458,.53*sill/w,2.94/w);
    this.rise=Math.min(sill*.45,.18+.5*(this.pitch*d+this.roll*w));
    this.sag=.483*this.rise;
    const travel=Math.max(.38,sill-this.rise-this.sag);
    this.hit=this.release+Math.sqrt(2*travel/9.81);
    // The canopy and the aerial are still moving when the first corner
    // stops. A wide roof also takes longer to break across than a kiosk.
    this.lag=tower?.938:post||upper||fork?.736:this.wall?.193:.263+.026*span;
    this.last=this.hit+this.lag;
    this.end=this.last+.564;
    this.age=this.slip=this.free=this.drop=this.lean=this.twist=0;
    this.center=new Vector3();
  }

  sample(seconds) {
    this.age=seconds;
    const t=clamp(seconds/this.release,0,1);
    const free=this.free=clamp((seconds-this.release)/(this.hit-this.release),0,1);
    const snap=smoothstep(seconds,.032,.193)-.25*smoothstep(seconds,.193,.293);
    this.slip=.49*snap+.6325*t*t*t;
    this.drop=this.sag*this.slip+(this.sill-this.rise-this.sag)*free*free;
    this.lean=.64*this.slip+.36*free;
    const shake=Math.max(0,seconds-.03);
    this.twist=Math.sin(shake*36)*Math.exp(-7*shake)*.039;
  }

  // The roof, upper bay and equipment move as one rigid unit until
  // support gives out. Rotate around the same bearing in model space.
  carry(part,side) {
    const {lean,sill,twist}=this;
    part.rotation.set(side*(lean*this.pitch-twist),.08*side*lean,lean*this.roll+twist,"YXZ");
    part.position.set(0,-sill,0).applyQuaternion(part.quaternion);
    part.position.y+=sill-this.drop;
    part.position.x-=Math.min(1.25,.246*sill)*lean;
    part.position.z+=side*Math.min(.912,.139*sill)*lean;
  }

  // Upper joint follows the floor. Keep the high corner of the foot
  // planted when the supports bow, even on a long, narrow facade.
  column(part,side,sign) {
    const {age,hit,sill,free,center,w,d}=this;
    const fold=smoothstep(free,sign<0?.038:.27,1);
    const press=smoothstep(age,hit,hit+.412);
    part.visible=press<1;
    if(!part.visible) return;
    this.carry(part,side);
    center.set(0,sill,0).applyQuaternion(part.quaternion).add(part.position);
    const braced=1-press;
    center.y=center.y*braced-.214*press;
    part.rotation.z=(part.rotation.z+sign*Math.min(.177,.7/w)*fold)*braced;
    part.rotation.x=(part.rotation.x+sign*side*.104*fold)*braced;
    const {x,z}=part.rotation;
    const lift=.5*(w*Math.abs(Math.cos(x)*Math.sin(z))+d*Math.abs(Math.sin(x)));
    const reach=(center.y+lift)/(sill*Math.cos(x)*Math.cos(z));
    part.scale.y=Math.max(.036,reach);
    part.position.set(0,-sill*part.scale.y,0).applyQuaternion(part.quaternion).add(center);
    part.updateMatrix();
  }

  // Two ends of the same load reach the apron in succession. Dispatch
  // each crossing once, including when a slow frame spans both contacts.
  advance(dt,view,root,side,power) {
    const {age,w,d,release,hit,last,end}=this;
    if(age===0 && dt>0) view?.collapse?.(root,w,d,side,power,0,-1);
    const next=age+dt;
    const tear=release*.6;
    if(!this.wall && age<tear && next>=tear) view?.strain?.(root,w,d,this.sill,side);
    if(age<hit && next>=hit) {
      view?.collapse?.(root,w,d,side,power,1,-1);
      view?.land(root,w*.23,side*d*.37,false,this.wall?0:power,-w*.234);
    }
    if(!this.wall && age<last && next>=last) {
      view?.collapse?.(root,w,d,side,power,1,1);
      view?.settle?.(root,w*.27,-side*d*.33,power);
    }
    if(age<last+.185 && next>=last+.185) view?.collapse?.(root,w,d,side,power,2);
    this.sample(next);
    return next<end;
  }
}

// A mast pivots on the gallery. When the gallery hits, the crown keeps
// turning. Its base drops with the crumbling lower tier.
export function topple(parts,kind,h) {
  const mast=kind==="inspection", fork=kind==="forkRelay";
  return (frame,side)=>{
    const {age,free,hit,lag,sill,center}=frame;
    for(let i=0;i<2;i++) frame.column(parts[i],side,i?1:-1);
    const u=clamp((age-hit)/lag,0,1);
    for(let i=2;i<parts.length;i++) {
      const p=parts[i],crown=mast && i===3;
      const pivot=crown?AERIAL_BASE:sill;
      const finish=mast && !crown?.646:1;
      const crush=smoothstep(u,.098,finish);
      p.visible=age<hit+lag*finish+.234;
      if(!p.visible) continue;
      frame.carry(p,side);
      center.set(0,pivot,0).applyQuaternion(p.quaternion).add(p.position);
      if(crown || fork) {
        // Twist the vanes past the side of the gallery. The far tip
        // should hit the dirt with speed and fold back onto the pad.
        const lean=free*.178+.29*u+.91*u*u;
        const shear=smoothstep(u,.53,1);
        p.rotation.x+=side*lean;
        p.rotation.z-=.566*u;
        p.scale.y=1-.696*shear;
        center.y+=(.54-center.y)*(crown?smoothstep(u,.04,.81):crush);
        center.x+=.57*shear;
      } else {
        p.rotation.z*=1-.74*crush;
        p.rotation.x+=side*.147*crush;
        p.scale.y=1-.852*crush;
        center.y+=(.085-center.y)*crush;
      }
      const bed=smoothstep(age,hit+lag*finish,hit+lag*finish+.234);
      p.position.set(0,-pivot*p.scale.y,0).applyQuaternion(p.quaternion).add(center);
      p.position.y-=bed*(crown||fork?2.108:Math.max(1.248,.22*(h-sill)));
      p.updateMatrix();
    }
  };
}
