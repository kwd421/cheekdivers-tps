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

// Pivot from the underside of the eave. The gallery and hood have the
// same roll until they meet the lower floor. The guard is thrown outwards,
// so the hood rolls off the back, across the service stairs.
function settle(part,cap,width,post,sign,t,direction,lip=false,support=0) {
  const u=clamp((t-.069)/.783), drop=u*u, tilt=Math.sin(Math.PI*u)*u;
  const fold=clamp((t-(sign>0?.627:.701))/(sign>0?.275:.268));
  const bend=fold*fold*(3-2*fold);
  const kick=clamp((t-.852)/.148), bounce=Math.sin(kick*Math.PI)*(1-kick);
  const shift=clamp((t-.48)/.43);
  const pitch=(post?-.51:.19*direction)*tilt+(lip===2?.086:lip?(sign<0?.32:-.262):.13*sign)*bend;
  const roll=(post?.41:1.61/width)*tilt-sign*bend*(post?.183:lip===2?2.97/width:lip?1.688/width:1.218/width);
  part.rotation.set(pitch,.083*drop+sign*(lip===2?-.186:lip?.243:.119)*bend,roll,"YXZ");
  const thickness=1-bend*(post?.48:.652);
  part.scale.set(1-(lip?.246:.135)*bend,thickness,1-(lip?.299:.113)*bend);
  part.position.set(0,-cap*thickness,0).applyQuaternion(part.quaternion);
  part.position.x+=-.374*drop+sign*(lip===2?1.216:lip?.796:.447)*bend;
  part.position.y+=cap*(1-drop)+.484*drop+(lip===2?.539:lip ? sign<0?.26:-.56:.193*sign)*bend+.322*bounce;
  part.position.y+=support*clamp((t-.61)/.242);
  part.position.z+=(post?-1.17:.428)*shift+(lip===2?-.612:lip?.957:post?sign*.493:-.81+sign*.47)*bend;
  part.updateMatrix();
}

function prepare(cover,cap,width,post,pile,footing) {
  const fragments=pile.geometry.clone().scale(pile.scale.x,pile.scale.y,pile.scale.z);
  const pivot=new THREE.Object3D(), skins=[], debris=[fragments];
  const floor=footing ? new THREE.Box3().setFromBufferAttribute(footing.geometry.attributes.position).max.y : 0;
  function keep(skin,sign,lip) {
    // Compute the actual point of first contact on the folded metal once.
    settle(pivot,cap,width,post,sign,1,1,lip);
    const plate=skin.clone().applyMatrix4(pivot.matrix);
    const {color,uv,position}=plate.attributes;
    let low=Infinity;
    for(let i=0;i<position.count;i++) low=Math.min(low,position.getY(i));
    const support=Math.max(0,floor-low);
    plate.translate(0,support,0);
    skins.push({skin,sign,lip,support});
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

export function fallingRoof(parts,kind,width,h,pile,footing) {
  const post=kind==="guardDeck", hq=kind==="command";
  const cap=post?h+2.198:h-(hq?1.08:.877);
  const roof=parts.at(-1), cover=roof.geometry;
  let cache=ruins.get(cover);
  if(!cache) ruins.set(cover,cache=prepare(cover,cap,width,post,pile,footing));
  // The one-draw resting mesh also participates in loading-time GPU
  // warmup. Swapping geometry at impact missed that pass.
  const settled=mesh(cache.resting,pile.material,pile.parent);
  settled.visible=false;
  const wings=cache.skins.map(({skin})=>{
    const o=mesh(skin,roof.material,roof.parent);
    o.visible=false;
    return o;
  });
  return (t,side)=>{
    // Drop the two halves of the supporting floor inwards. Scaling about
    // their own outer edges would sweep a long side through the roof.
    const u=clamp((t-.069)/.783),drop=u*u;
    // The lintel spans the full width of the front wall. While carrying
    // the eave it has to follow the roof's roll about the *same* axis.
    // Buckle the siding below it, drawing both sides under the seam.
    roof.visible=t<.61;
    if(roof.visible) settle(roof,cap,width,post,1,t,side);
    for(let i=0;i<2;i++) {
      const s=i?1:-1,p=parts[i],v=clamp((t-.065*i)/.776);
      if(!hq && !post) {
        p.visible=t<.968;
        if(!p.visible) continue;
        // Each wall carries its own sheet until it crumples. A gap opened
        // below the roof when the lower storey folded before the split.
        if(roof.visible) {
          p.quaternion.copy(roof.quaternion);
          p.position.copy(roof.position);
          p.scale.set(1,1,1);
        } else settle(p,cap,width,false,s,t,side);
        p.translateY((cap-.39)*p.scale.y*.87*drop);
        p.scale.y*=1-.87*drop;
        p.position.x-=s*.49*drop;
        p.position.z+=s*.23*drop;
        // Buckle inward, pressing the lower frame against its footing.
        // Sliding the entire lintel through the slab erased it in one step.
        const crush=clamp((t-.58)/.388);
        const flat=1-crush*crush*(3-2*crush);
        p.rotation.x*=flat;
        p.rotation.z*=flat;
        p.position.y=p.position.y*flat+(1-flat)*cache.floor;
        p.scale.multiplyScalar(flat*.29+.71);
        p.scale.y*=flat;
        p.updateMatrix();
        continue;
      }
      p.visible=v<1;
      p.scale.y=1-.88*v*v;
      p.position.set(-s*.415*v,-.18*h*v*v,side*s*.63*v);
      p.rotation.set(-side*s*.084*v,s*.143*v,.062*Math.sin(2*Math.PI*v)*s);
      p.updateMatrix();
    }
    if(hq || post) {
      const gallery=parts[2];
      // The upper windows crush towards the soffit before the two wings
      // part. All mullions share this frame, including the corner posts.
      const crush=clamp((t-.546)/.306);
      gallery.visible=crush<1;
      const scale=1-.83*crush;
      gallery.scale.set(1,scale,1);
      const tilt=Math.sin(Math.PI*u)*u;
      gallery.rotation.set((post?-.51:.19*side)*tilt,.083*drop,(post?.41:1.61/width)*tilt,"YXZ");
      gallery.position.set(0,-cap*scale,0).applyQuaternion(gallery.quaternion);
      gallery.position.x-=.374*drop;
      gallery.position.y+=cap*(1-drop)-.23*crush;
      gallery.position.z+=(post?-1.17:.428)*clamp((t-.48)/.43);
      gallery.updateMatrix();
    }
    // Before the crease the original cap is one draw. After the bounce
    // the same vertices are part of the one-draw permanent wreck.
    for(let i=0;i<wings.length;i++){
      const o=wings[i];
      const {sign,lip,support}=cache.skins[i];
      o.visible=t>=.61 && t<1;
      if(o.visible) settle(o,cap,width,post,sign,t,side,lip,support);
    }
    settled.visible=t===1;
    if(footing) footing.visible=!settled.visible;
    if(settled.visible) pile.visible=false;
  };
}
