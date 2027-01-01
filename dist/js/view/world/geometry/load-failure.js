// The beam, canisters and wheels belong to the intact batch. Turn a run
// of its fittings into a joint for the few frames between blast and rest.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { mesh } from "../../../engine/world/geometry/primitives.js";
import { rubbleLifetime } from "./frame-failure.js";
import { WreckPart } from "../wreck-part.js";

export function unstrap(g,first,motion) {
  const actions=g.userData.spill ??= [{rot:[.018,.09,.013],size:[1,.46,1],flight:.283}];
  for(let i=first;i<g.children.length;i++) g.children[i].userData.section=actions.length;
  actions.push(motion);
}

const templates=new WeakMap();
function prepare(parts,actions,pad) {
  const debris=[];
  const plans=parts.map(({geometry},i)=>{
    const {move=[0,0],rot,size=[1,1,1],flight,turns=0,lift=0}=actions[i];
    const centre=new THREE.Box3().setFromBufferAttribute(geometry.attributes.position).getCenter(new THREE.Vector3());
    const scale=new THREE.Vector3(...size), x=centre.x+move[0], z=centre.z+move[1];
    const q=new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot,"YXZ"));
    const skin=geometry.clone().translate(-centre.x,-centre.y,-centre.z)
      .applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(),q,scale));
    // Preserve the axle's sidewall, the end grain and the steel straps.
    // The lowest vertex meets the slab in both the last pose and the bake.
    const {position,color,uv}=skin.attributes;
    const y=pad+lift-new THREE.Box3().setFromBufferAttribute(position).min.y;
    skin.translate(x,y,z);
    for(let j=0;j<position.count;j++) {
      if(uv.getX(j)===3) uv.setXY(j,.625,.12);
      const k=.49+.27*Math.min(1,position.getY(j));
      color.setXYZ(j,.041+k*color.getX(j),.034+k*color.getY(j),.03+k*color.getZ(j));
    }
    debris.push(skin);
    return {centre,scale,at:[x,y,z],rotation:rot,flight,turns,reboundTilt:.031};
  });
  const rest=mergeGeometries(debris);
  rest.computeBoundingBox();
  rest.userData.shared=true;
  return {plans,rest};
}

export function spillLoad(root,{whole,parts},actions,{kind,w,d,rotation=0},floor) {
  const key=parts[0].geometry;
  let batch=templates.get(key);
  if(!batch) templates.set(key,batch=prepare(parts,actions,kind==="skid"?-.106:0));
  const bed=mesh(batch.rest,parts[0].material,root);
  bed.visible=false;
  // The lift cradle starts upright with its feet buried. The flattened
  // bed rests on a grade. Measure across both axes only at load time,
  // then use the same rigid transform for the joints and the last draw.
  if(floor && kind==="skid") {
    const {x,z}=root.position, c=Math.cos(rotation), s=Math.sin(rotation);
    const grade=(u,v)=>floor(x+u*c+v*s,z+v*c-u*s);
    const a=(grade(-w/2,0)-grade(w/2,0))/w;
    const b=(grade(0,-d/2)-grade(0,d/2))/d;
    bed.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),new THREE.Vector3(a,1,b).normalize());
  }
  let duration=0;
  const joints=parts.map((skin,i)=>{
    const plan=batch.plans[i], joint=new THREE.Group();
    root.add(joint);
    joint.add(skin);
    joint.position.copy(plan.centre);
    skin.position.copy(plan.centre).negate();
    skin.visible=true;
    joint.visible=false;
    duration=Math.max(duration,plan.flight*1.22);
    const part=new WreckPart(joint,plan);
    part.at=new THREE.Vector3().fromArray(plan.at).applyQuaternion(bed.quaternion).toArray();
    part.landing.premultiply(bed.quaternion);
    return part;
  });
  let age=0, side, power;
  root.fallApart=(s,pressure=0)=>{
    if(side) return false;
    side=s;
    power=Math.min(1.65,.38+.086*Math.sqrt(w*d)+.032*pressure);
    return true;
  };
  root.advanceFall=(dt,view)=>{
    const strike=duration*.592;
    if(age===0) view?.collapse?.(root,w,d,side,power,0);
    if(age<strike && age+dt>=strike) {
      view?.collapse?.(root,w,d,side,power,1);
      view?.land(root,w*.31,side*d*.353,false);
    }
    age+=dt;
    whole.visible=false;
    if(age>=duration) {
      if(!bed.visible) for(const part of joints) part.node.visible=false;
      bed.visible=age<rubbleLifetime;
      bed.position.y=-(batch.rest.boundingBox.max.y+.2)*THREE.MathUtils.smoothstep(age,3,rubbleLifetime);
      bed.updateMatrix();
      return bed.visible;
    }
    for(let i=0;i<joints.length;i++){
      const part=joints[i], {scale}=batch.plans[i];
      part.node.visible=true;
      // Hold the silhouette in flight. Buckle during the last part of
      // the descent as the lower edge reaches the apron.
      const u=Math.min(1,Math.max(0,(age/part.flight-.729)/.271)), bend=u*u*(3-2*u);
      part.node.scale.set(1,1,1).lerp(scale,bend);
      part.pose(age,root,null);
    }
    return true;
  };
  return root;
}
