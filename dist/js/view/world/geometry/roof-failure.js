// Tear the painted roof along a crooked transverse seam. Both wings
// start on the original triangles and *end* in the static rubble batch.
// Prepare once per building shell. No mesh edits while it falls.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { mesh } from "../../../engine/world/geometry/primitives.js";

const ruins=new WeakMap();
const clamp=t=>Math.max(0,Math.min(t,1));

// Lay the door crosswise on the narrow service lane behind the cabin.
// Align the four edges with the slope, clear of the folding eaves.
const tilt=new THREE.Euler(0,-Math.PI/2,0,"YXZ");
export function rearLanding(part,{x,z,d,rotation=0},floor) {
  const c=Math.cos(rotation), s=Math.sin(rotation), back=-d/2-1.102;
  const height=(u,v)=>floor?.(x+u*c+v*s,z+v*c-u*s) ?? 0;
  const u=.982,v=.746, mid=height(0,back);
  const a=height(-u,back-v),b=height(u,back-v),e=height(-u,back+v),f=height(u,back+v);
  const dx=(b+f-a-e)/(4*u),dz=(e+f-a-b)/(4*v);
  const peak=Math.max(mid,(a+f)/2,(b+e)/2,height(-u,back)+u*dx,height(u,back)-u*dx,
    height(0,back-v)+v*dz,height(0,back+v)-v*dz);
  part.at[1]=.129*Math.hypot(1,dx,dz)+peak-mid;
  part.at[2]=back;
  tilt.x=Math.atan(dx);
  tilt.z=Math.atan(dz*Math.cos(tilt.x));
  part.landing.setFromEuler(tilt);
}

function wing(cover,sign,seam,x=1,z=-.263) {
  const {position}=cover.attributes, {start}=cover.drawRange;
  const count=Math.min(position.count-start,cover.drawRange.count);
  const cut=new THREE.BufferGeometry(), corners=[];
  const side=i=>sign*(position.getX(i)*x+position.getZ(i)*z-seam);
  for(let k=start;k<start+count;k+=3) {
    const polygon=[];
    for(let j=0;j<3;j++) {
      const a=k+j,b=k+(j+1)%3,u=side(a),v=side(b);
      if (u>=0) polygon.push([a,a,0]);
      if (u*v<0) polygon.push([a,b,u/(u-v)]);
    }
    for(let j=2;j<polygon.length;j++) corners.push(polygon[0],polygon[j-1],polygon[j]);
  }
  for(const [name,src] of Object.entries(cover.attributes)) {
    const n=src.itemSize, data=src.array, result=new Float32Array(corners.length*n);
    let k=0;
    for(const [a,b,u] of corners) {
      for(let j=0;j<n;j++) {
        const x=data[a*n+j];
        result[k++]=x+u*(data[b*n+j]-x);
      }
    }
    cut.setAttribute(name,new THREE.BufferAttribute(result,n));
  }
  cut.userData.shared=true;
  return cut;
}

// Each corner comes to rest against a different pile of joists.
// Keep the rim of the folded roof thick enough to read from the road.
function rest(part,cap,width,post,sign,lip) {
  const pitch=lip===2?.086:lip?(sign<0?.32:-.262):.13*sign;
  const yaw=.083+sign*(lip===2?-.186:lip?.243:.119);
  const roll=-sign*(post?.241:lip===2?2.97/width:lip?1.688/width:1.446/width);
  part.rotation.set(pitch,yaw,roll,"YXZ");
  part.scale.set(lip?.81:.921,post?.805:.758,lip?.752:.909);
  part.position.set(0,-cap*part.scale.y,0).applyQuaternion(part.quaternion);
  part.position.x+=-.374+sign*(lip===2?1.216:lip?.796:.447);
  part.position.y+=.484+(lip===2?.539:lip ? sign<0?.26:-.56:.193*sign);
  part.position.z+=(post?-1.17:.428)+(lip===2?-.612:lip?.957:post?sign*.493:-.81+sign*.47);
  part.updateMatrix();
}

function prepare(cover,cap,width,post,pile,footing) {
  const fragments=pile.geometry.clone().scale(pile.scale.x,pile.scale.y,pile.scale.z);
  const pivot=new THREE.Object3D(), skins=[], debris=[fragments];
  const floor=footing ? new THREE.Box3().setFromBufferAttribute(footing.geometry.attributes.position).max.y : 0;
  function keep(skin,sign,lip) {
    // Compute the actual point of first contact on the folded metal once.
    rest(pivot,cap,width,post,sign,lip);
    const plate=skin.clone().applyMatrix4(pivot.matrix);
    const {color,uv,position}=plate.attributes;
    let low=Infinity;
    for(let i=0;i<position.count;i++) low=Math.min(low,position.getY(i));
    const support=Math.max(0,floor-low);
    plate.translate(0,support,0);
    const at=new THREE.Vector3(0,cap,0).applyMatrix4(pivot.matrix);
    at.y+=support;
    skins.push({skin,sign,lip,at,rotation:pivot.quaternion.clone(),scale:pivot.scale.clone()});
    for(let i=0;i<color.count;i++){
      // Power lost, stone dust over the paint and the split light strip.
      const dark=uv.getX(i)===3;
      if(dark) uv.setXY(i,.625,.12);
      const k=dark?.19:.69;
      color.setXYZ(i,.052+k*color.getX(i),.041+k*color.getY(i),.033+k*color.getZ(i));
    }
    debris.push(plate);
  }
  for(const sign of [-1,1]) {
    const half=wing(cover,sign,width*.079);
    if(width<7) keep(half,sign,0);
    else {
      // Fold back the corner of the fascia at the standing seam. The
      // centre tears free, exposing the skeletal frame under the eave.
      keep(wing(half,-1,sign*.316,.149,1),sign,0);
      const front=wing(half,1,sign*.316,.149,1);
      for(const s of [-1,1]) keep(wing(front,s*sign,sign*width*.248,1,-.086),sign,s>0?2:1);
    }
  }
  // The slab is bolted to the ground. Fold its unchanged vertices into the final batch.
  if(footing) debris.push(footing.geometry);
  const resting=mergeGeometries(debris);
  resting.userData.shared=true;
  return {skins,resting,floor};
}

// Tip each wall around its own shoe. Adjacent walls follow the same
// lintel until the corner folds in. The back gives way a beat later.
function buckle(p,frame,side,sign,alongZ,floor) {
  const {age,free,hit,w,d,lean,center}=frame;
  const early=alongZ?sign===side:sign<0;
  const delay=early?0:.17;
  const u=clamp((free-delay)/(early?.984:1.081));
  const start=hit+(early?-.044:.151);
  const press=THREE.MathUtils.smoothstep(age,start,start+.183);
  p.visible=press<1;
  if(!p.visible) return;
  frame.carry(p,side);
  const x=alongZ?0:sign*(w*.5-.18),z=alongZ?sign*(d*.5-.18):0;
  center.set(x,floor,z).applyQuaternion(p.quaternion).add(p.position);
  const joint=clamp(1.24*frame.slip+1.41*u);
  center.x+=(x-center.x)*joint;
  center.z+=(z-center.z)*joint;
  center.y=Math.min(center.y,floor);
  center.y+=(floor-center.y)*joint-.54*press;
  const angle=1.484*u*(.35+.65*u)+.101*lean;
  p.rotation.y*=1-joint;
  p.rotation.z*=1-.847*joint;
  p.rotation.x*=1-.847*joint;
  if(alongZ) p.rotation.x-=sign*angle;
  else p.rotation.z+=sign*angle;
  p.scale.y=(1-.14*u*u)*(1-.54*press);
  p.position.set(-x,-floor*p.scale.y,-z).applyQuaternion(p.quaternion).add(center);
  p.updateMatrix();
}

// The occupied storey lands first. Its mullions fold and take the blow
// under the canopy. Give the roof room to fall, instead of sinking the
// entire building through the ground.
function deck(p,frame,side) {
  const {age,hit,last,sill,center}=frame;
  const v=clamp((age-hit)/(last-hit));
  const crush=THREE.MathUtils.smoothstep(v,.063,.994);
  p.visible=crush<1;
  if(!p.visible) return;
  frame.carry(p,side);
  center.set(0,sill,0).applyQuaternion(p.quaternion).add(p.position);
  center.y-=crush*(frame.rise+.043);
  p.scale.y=1-.925*crush;
  p.rotation.x*=1-.937*crush;
  p.rotation.z*=1-.854*crush;
  p.position.set(0,-sill*p.scale.y,0).applyQuaternion(p.quaternion).add(center);
  p.updateMatrix();
}

function crease(p,skin,cap,frame,side) {
  const {sign,lip,at,rotation,scale}=skin;
  const {center,age,hit,lag}=frame;
  const tall=cap>frame.sill+.2;
  const flight=lag*(sign<0?(lip?.761:tall?.734:.491):1)+(lip===2?.063:0);
  const start=hit+(sign<0?0:tall?.038:.076);
  const t=clamp((age-start)/(hit+flight-start));
  frame.carry(p,side);
  center.set(0,cap,0).applyQuaternion(p.quaternion).add(p.position);
  // Rip along the beam before contact. The unsupported half peels
  // away while the other is still bearing on the opposite wall.
  const flex=(tall?THREE.MathUtils.smoothstep(age,hit-.038,hit+.215):
    THREE.MathUtils.smoothstep(frame.free,.25,1))*(1-t);
  p.rotation.z-=sign*(tall?.119:.207)*flex;
  p.rotation.x+=side*(lip===2?.217:.043)*flex;
  center.x+=sign*(lip?.282:.119)*flex;
  if(!tall) center.y+=Math.min(.298,.042*frame.w)*flex;
  const amount=t*(tall?.445+.555*t:.687+.313*t);
  center.lerp(at,amount);
  p.quaternion.slerp(rotation,amount);
  p.scale.setScalar(1).lerp(scale,THREE.MathUtils.smoothstep(t,.57,1));
  // Short secondary strike, then the loose edge rattles flat.
  const s=age-(hit+flight);
  const kick=clamp(s/.184), ring=clamp((s-.184)/.114);
  const bounce=kick*(1-kick)+.16*ring*(1-ring);
  center.y+=.79*bounce;
  p.rotation.z+=.146*sign*bounce;
  p.position.set(0,-cap*p.scale.y,0).applyQuaternion(p.quaternion).add(center);
  p.updateMatrix();
}

export function fallingRoof(parts,{kind,w:width,height:h},pile,footing,facades) {
  const post=kind==="guardDeck", hq=kind==="command";
  const cap=post?h+2.198:h-(hq?1.08:.877);
  const roof=parts.at(-1), cover=roof.geometry;
  let cache=ruins.get(cover);
  if(!cache) ruins.set(cover,cache=prepare(cover,cap,width,post,pile,footing));
  const settled=mesh(cache.resting,pile.material,pile.parent);
  settled.visible=false;
  const wings=cache.skins.map(({skin})=>{
    const o=mesh(skin,roof.material,roof.parent);
    o.visible=false;
    return o;
  });
  return (frame,side)=>{
    const {age,hit,end}=frame;
    roof.visible=facades ? frame.free<.25 : age<hit-.038;
    if(roof.visible) {
      frame.carry(roof,side);
      roof.updateMatrix();
    }
    for(let i=0;i<2;i++) {
      const s=i?1:-1;
      if(!facades) frame.column(parts[i],side,s);
      else {
        buckle(parts[i],frame,side,s,false,cache.floor);
        buckle(facades[i],frame,side,s,true,cache.floor);
      }
    }
    if(hq || post) deck(parts[2],frame,side);
    // During motion only, animate the pre-cut pieces. The final pose and
    // the one-draw wreck use exactly the same transforms.
    for(let i=0;i<wings.length;i++){
      const p=wings[i];
      p.visible=!roof.visible && age<end;
      if(p.visible) crease(p,cache.skins[i],cap,frame,side);
    }
    settled.visible=age>=end;
    if(footing) footing.visible=!settled.visible;
    if(settled.visible) pile.visible=false;
  };
}
