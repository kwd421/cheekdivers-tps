// Structures are one batch until hit. Reserve the actual wall, deck and
// roof pieces with the static model, before a single round can be fired.
import * as THREE from "three";
import { mesh } from "../../../engine/world/geometry/primitives.js";
import { createModelLod } from "../../../engine/render/model-lod.js";
import { doorway } from "./field-cladding.js";
import { FrameFailure, frameDetailRange } from "./frame-failure.js";
import { framePanels, panelShape } from "./fracture-panels.js";
import { spillLoad } from "./load-failure.js";

const siding=new Set(["barracks","booth","service"]);
const framed=new Set([...siding,"hall","chimneys","silo","curtain","gatehouse","lookout","bastion",
  "bunker","command","inspection","forkRelay","guardDeck","barrier","revetment","transfer","derrick"]);
const sections=new WeakMap();

function sharedSheet(shell) {
  const sheet=new THREE.BufferGeometry();
  for(const [key,value] of Object.entries(shell.attributes)) sheet.setAttribute(key,value);
  sheet.userData.shared=true;
  return sheet;
}

// Painted batches expand indexed faces in order. Reuse their actual
// corners, weather and UVs at a coarser sampling of the cloth and pipes.
function coarseGrid(triangles,offset,cols,rows,dx,dy,reverse=false) {
  const corner=(i,j)=>offset+6*(i+j*cols);
  for(let j=0;j<rows;j+=dy) for(let i=0;i<cols;i+=dx) {
    const x=Math.min(i+dx,cols)-1, y=Math.min(j+dy,rows)-1;
    const a=reverse?y:j, b=reverse?j:y;
    const left=corner(i,b)+1, right=corner(x,a)+2;
    triangles.push(corner(i,a),left,right,left,corner(x,b)+4,right);
  }
}

function farFitting(indices,g,offset,end,keepRim) {
  const p=g.parameters;
  if(g.type==="PlaneGeometry" && p.widthSegments>1)
    return coarseGrid(indices,offset,p.widthSegments,p.heightSegments,4,3);
  if(g.type==="TubeGeometry")
    return coarseGrid(indices,offset,p.radialSegments,p.tubularSegments,2,2);
  if(g.type==="TorusGeometry")
    return coarseGrid(indices,offset,p.tubularSegments,p.radialSegments,2,2,true);
  if(g.type==="CylinderGeometry" && p.radialSegments>=10 && end-offset===12*p.radialSegments) {
    const n=p.radialSegments, stride=keepRim ? 2 : Math.ceil(n/7);
    coarseGrid(indices,offset,n,1,stride,1);
    for(let k=0;k<2;k++) for(let j=0;j<n;j+=stride) {
      const first=offset+(6+3*k)*n+3*j, last=first+3*(Math.min(stride,n-j)-1);
      indices.push(k ? last:first,(k ? first:last)+1,first+2);
    }
    return;
  }
  for(let i=offset;i<end;i++) indices.push(i);
}

export function bakeStructure(group,spec,bake) {
  const {kind,height,w,d}=spec;
  const spill=group.userData.spill, arm=kind==="barrier";
  if(!framed.has(kind) && !spill) return bake(group,height);
  const facing=siding.has(kind);
  const spans=spill ? spill.map(()=>[]) : Array.from({length:arm?3:2},()=>[]);
  const base=spans.length-1, bounds=new THREE.Box3();
  const counts=spans.map(()=>0), outlines=spans.map(()=>0);
  const keep=new Set(), size=new THREE.Vector3();
  for(const part of group.children) {
    bounds.setFromObject(part);
    const {x,y,z}=bounds.getSize(size);
    // Large panels and the outline of the machine stay. Drop small
    // plumbing, switches, box hardware and dishes as whole components.
    const {type,parameters:p}=part.geometry;
    const tube=type==="TubeGeometry" && p.radius>=.03;
    let important=x*y+x*z+y*z>.297 || Math.max(x,y,z)>1.03 || tube;
    if(type==="BoxGeometry" && (p.width<.087)+(p.height<.087)+(p.depth<.087)>=2) important=false;
    if(type==="TubeGeometry" && p.radius<.055) important=false;
    if(part.userData.interior) important=false;
    if(kind==="hall" || kind==="curtain" || kind==="chimneys"){
      // Judge a beam across its narrow axis before rotation. A metre
      // of guard wire is a subpixel across by the first LOD change.
      if(type==="BoxGeometry" && bounds.max.y<=height) {
        const limit=kind==="curtain"?.129:.089;
        if((p.width<limit)+(p.height<limit)+(p.depth<limit)>=2) important=false;
      }
      if(type==="RoundedBoxGeometry" || type==="TorusGeometry") important=false;
      if(type==="TubeGeometry" && p.radius<.066 && kind!=="curtain") important=false;
    }
    if(important || part.userData.keepAtRange) keep.add(part);
    const bay=spill || arm ? part.userData.section ?? 0 :
      part.userData.footing || part.userData.fixture ? base : 0;
    spans[bay].push(part);
    const length=part.geometry.index?.count ?? part.geometry.attributes.position.count;
    counts[bay]+=length;
    if(keep.has(part)) outlines[bay]+=length;
  }
  // Keep whole pipes, interiors and fasteners at the end of each span.
  // A fracture can then use the same distance cut without a second mesh.
  if(!arm && !spill) for(const span of spans)
    span.sort((a,b)=>Number(keep.has(b))-Number(keep.has(a)));
  group.children=spans.flat();
  const shell=bake(group,height), far=sharedSheet(shell), indices=[];
  let offset=0;
  for(const p of group.children) {
    const g=p.geometry, end=offset+(g.index?.count ?? g.attributes.position.count);
    if(keep.has(p)) farFitting(indices,g,offset,end,p.userData.keepAtRange);
    offset=end;
  }
  far.setIndex(indices);
  offset=0;
  const parts=counts.map((count,i)=>{
    if(!count) return null;
    const cut=new THREE.BufferGeometry();
    cut.userData.shared=true;
    cut.userData.outlineCount=outlines[i];
    for(const [name,a] of Object.entries(shell.attributes)) {
      const k=a.itemSize, range=a.array.subarray(offset*k,(offset+count)*k);
      cut.setAttribute(name,new THREE.BufferAttribute(range,k,a.normalized));
    }
    offset+=count;
    return cut;
  });
  if(spill || arm) sections.set(shell,{parts,far,spill});
  else {
    const pad=parts.pop();
    sections.set(shell,{far,pad,panels:framePanels(spec,parts,facing)});
  }
  return shell;
}

function splitFrame(body) {
  const shell=sections.get(body.geometry), parent=body.parent;
  const whole=createModelLod([body,mesh(shell.far,body.material)],[0,frameDetailRange]);
  parent.add(whole);
  const parts=(shell.parts ?? []).map(geometry=>{
    const piece=mesh(geometry,body.material,parent);
    piece.visible=false;
    return piece;
  });
  return {whole,parts};
}

// Both halves are the actual painted beam. Rotate around the two end
// bearings, then throw the free ends down the road. The actuator stays put.
function shearArm(root,body,w,floor) {
  const {whole,parts}=splitFrame(body);
  const pivot=new THREE.Vector3(), seat=new THREE.Vector3();
  let side,age=0,drive;
  const levels=[0,0,0], slopes=[0,0,0];
  root.fallApart=(sign,speed=9)=>{
    if (side) return false;
    side=sign;
    drive=Math.min(1,speed/18);
    whole.visible=false;
    for(const piece of parts) piece.visible=true;
    for(let i=1;i<=2;i++){
      if(!floor) continue;
      const s=i===1?-1:1, edge=i===1 ? .606-w*.5 : w*.5-.159;
      const reach=w*.12-edge, turn=s*side*(1.02+drive*.39);
      const x=edge+s*.11, z=side*(.66+drive);
      seat.set(x,0,z).applyMatrix4(root.matrixWorld);
      levels[i]=floor(seat.x,seat.z)-seat.y;
      seat.set(x+reach*Math.cos(turn),0,z-reach*Math.sin(turn)).applyMatrix4(root.matrixWorld);
      slopes[i]=Math.atan((floor(seat.x,seat.z)-seat.y-levels[i])/reach);
    }
    return true;
  };
  root.advanceFall=(dt,view)=>{
    const strike=.505-.143*drive;
    if (age<strike && age+dt>=strike) view?.land(root,w*.32,side*(1.22+drive),true);
    age+=dt;
    for(let i=1;i<=2;i++){
      const arm=parts[i], s=i===1 ? -1 : 1, x=i===1 ? .606-w*.5 : w*.5-.159;
      const u=Math.min(1,age/(strike+(i===2?.059:0)));
      const kick=1-(1-u)**(2.5+drive*4), t=Math.max(0,Math.min(1,(age-strike)/.19));
      const bounce=4*t*(1-t);
      pivot.set(x,1.113,0);
      arm.rotation.set(.11*s*u+.37*bounce,s*side*(1.02+drive*.39)*kick,
        s*(.21*Math.sin(u*Math.PI)-.032*bounce)+slopes[i]*u,"YZX");
      arm.position.copy(pivot).applyQuaternion(arm.quaternion).negate();
      arm.position.x+=x+s*.11*u;
      arm.position.y+=1.113+(.149+levels[i]-1.113)*u*u+.118*bounce;
      arm.position.z+=side*(.32*kick+(.15+drive)*u+.19*t);
      arm.updateMatrix();
    }
    return age<strike+.2;
  };
  return root;
}

const leaves=new WeakMap();

export function failingBuilding(body,spec,floor,bake) {
  const {w,breakable}=spec, root=new THREE.Group();
  root.position.copy(body.position);
  body.position.set(0,0,0);
  body.parent.add(root);
  root.add(body);
  if(breakable.collapse==="arm") return shearArm(root,body,w,floor);
  const shell=sections.get(body.geometry);
  if(shell?.spill) return spillLoad(root,splitFrame(body),shell.spill,spec,floor);
  if(!shell) throw new Error("No structural sections for "+spec.kind);
  const {whole}=splitFrame(body);
  const pad=shell.pad && mesh(shell.pad,body.material,root);
  if(pad) pad.visible=false;
  const frame=root.fracture=new FrameFailure(root,spec,floor,body.material);
  for(const panel of shell.panels) frame.add(null,panel);
  if(breakable.door) {
    const {u,v}=breakable.door, leaf=doorway(bake,body,breakable.door);
    root.doorway=new THREE.Vector3(u,1.02,v);
    root.openDoor=seconds=>!frame.started && leaf.start(seconds);
    root.advanceDoor=leaf.step;
    root.add(leaf.node);
    const geo=leaf.node.geometry;
    if(!leaves.has(geo)) leaves.set(geo,panelShape(geo,"leaf"));
    frame.add(leaf.node,leaves.get(geo));
  }
  root.fallApart=(side,impact)=>{
    if(frame.started) return false;
    whole.visible=false;
    if(pad) pad.visible=true;
    frame.start(side,impact);
    return true;
  };
  root.advanceFall=(dt,view)=>frame.draw(dt,view);
  return root;
}
