// Collapse shares the vehicle wreck solver. Debris is prepared with the
// standing model, never allocated on the frame that the shell hits.
import * as THREE from "three";
import { mesh, beam, box, cylinder } from "../../../engine/world/geometry/primitives.js";
import { material } from "../../../engine/world/materials.js";
import { createModelLod } from "../../../engine/render/model-lod.js";
import { WreckPart } from "../wreck-part.js";
import { factoryFinish, RIM, STEEL, LID, SIGNAL, FRAME, BASE, RIB, YARD } from "./factory-paint.js";
import { pipe, standingSeam } from "./citadel.js";
import { doorway } from "./field-cladding.js";

const pieces=new Map();
const siding=new Set(["barracks","booth","service"]);
const framed=new Set([...siding,"skid","hall","chimneys","silo","curtain","gatehouse","lookout","bastion"]);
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

// Keep the single batch while standing. Sort whole fittings into the
// two bays and canopy before baking. Their temporary draw ranges share
// the original vertex buffers, normals, weather and UVs without a copy.
export function bakeStructure(group,kind,height,bake) {
  if(!framed.has(kind)) return bake(group,height);
  const spans=[[],[],[]], counts=[0,0,0], bounds=new THREE.Box3();
  const keep=new Set(), size=new THREE.Vector3();
  for(const part of group.children) {
    bounds.setFromObject(part);
    const {x,y,z}=bounds.getSize(size);
    // Large panels and the outline of the machine stay. Drop small
    // plumbing, switches, box hardware and dishes as whole components.
    const {type,parameters:p}=part.geometry;
    const tube=type==="TubeGeometry" && p.radius>=.03;
    let important=x*y+x*z+y*z>.218 || Math.max(x,y,z)>.613 || bounds.max.y>height || tube;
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
    const bay=bounds.min.y>height*.612 ? 2 : bounds.min.x+bounds.max.x<0 ? 0 : 1;
    spans[bay].push(part);
    counts[bay]+=part.geometry.index?.count ?? part.geometry.attributes.position.count;
  }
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
  const parts=counts.map(count=>{
    const cut=sharedSheet(shell);
    cut.setDrawRange(offset,count);
    offset+=count;
    return cut;
  });
  sections.set(shell,{parts,far});
  return shell;
}

// Collapse the walls first. The near end of the unsupported roof
// lands, rocks about that edge, then flattens into the permanent wreck.
function breakFrame(body,w,d,height) {
  const shell=sections.get(body.geometry);
  if(!shell) return null;
  const parent=body.parent;
  const parts=shell.parts.map(geometry=>{
    const piece=mesh(geometry,body.material,body.parent);
    piece.visible=false;
    return piece;
  });
  const whole=createModelLod([body,mesh(shell.far,body.material)],[0,54]);
  parent.add(whole);
  return (t,side)=>{
    whole.visible=false;
    for(let i=0;i<3;i++){
      const p=parts[i], roof=i===2, s=i===0?-1:1;
      const u=Math.min(1,t/(roof?1:i===0?.716:.825));
      p.visible=u<1;
      if(!p.visible) continue;
      const drop=u*u;
      if(roof) {
        const rock=Math.sin(u*4.219), shove=w<5?.272:.141;
        p.rotation.set(-side*rock*.195,side*u*.092,rock*shove);
        p.position.set(-.27*u,.126*rock-(height+.81)*drop,side*.483*u);
      } else {
        p.rotation.set(side*u*(s>0?.174:-.275),s*u*.093,-s*drop*.56);
        p.position.set(s*.35*u,-(height+.493)*drop,side*s*.319*u);
      }
      p.updateMatrix();
    }
  };
}

// One corner of the bent rain channel still carries a short run of
// roof and a torn, dangling conduit. Keep the centre path ankle high.
function foldedEave(g) {
  const shape=[[-.473,.131],[-.336,.389],[-.167,.306],[.055,.427],[.131,.282],[.436,.038]];
  const first=g.children.length;
  standingSeam(g,0,0,1.208,shape,YARD.JADE);
  for(const s of [-1,1]) {
    const path=shape.map(([z,y])=>[.566*s,y-.014,z]);
    for(let k=1;k<path.length;k++) beam(g,path[k-1],path[k],k%2 ? .055 : .067,STEEL,0);
  }
  beam(g,[-.817,.157,-.369],[.237,.431,-.336],.09,YARD.PINE,0);
  beam(g,[.237,.431,-.336],[.694,.584,-.637],.09,YARD.PINE,0);
  pipe(g,[[-.883,.064,-.117],[-.717,.259,-.366],[-.512,.183,-.528],[-.248,.33,-.322]],.027,RIM);
  const lean=new THREE.Matrix4().makeRotationY(-.419).setPosition(-.659,0,-.38);
  for(const part of g.children.slice(first)) part.applyMatrix4(lean);
  for(const [a,b,paint] of [
    [[.18,.092,.028],[1.013,.41,.561],STEEL],[[1.013,.41,.561],[1.508,.086,.592],YARD.JADE],
    [[1.146,.348,.611],[1.307,.078,.929],RIM],
  ]) beam(g,a,b,.079,paint,0);
}
function broken(g,x,z,r,i,paint) {
  const points=new THREE.Shape();
  points.moveTo(-.89*r,-.49*r);
  points.lineTo(-.22*r,-.76*r);
  points.lineTo(.83*r,-.32*r);
  points.lineTo(.64*r,.12*r);
  points.lineTo(.31*r,.57*r);
  points.lineTo(-.48*r,.62*r);
  const geo=new THREE.ExtrudeGeometry(points,{depth:.42*r,bevelEnabled:false});
  geo.rotateX(-Math.PI/2);
  const p=geo.attributes.position;
  for (let j=0;j<p.count;j++) if (p.getY(j)>.1*r) {
    const t=p.getZ(j);
    p.setXYZ(j,p.getX(j)*.68,.44*r+.32*t,t*.79);
  }
  geo.computeVertexNormals();
  mesh(geo,material(paint),g,[x,-.087*r,z]).rotation.y=i*5.21;
}

function tornSheet(g,paint) {
  // Expose the raw fold and the torn top edge. Ends return underneath
  // the panel so it reads as sheet steel in flight from either side.
  const outline=new THREE.Shape(), rib=[-.857,-.776,-.687,-.628,-.409,-.327,-.264,-.204,
    .023,.095,.168,.216,.471,.532,.592,.666,.855];
  const rise=i=>(i%4===1||i%4===2 ? .055 : .002)+.19*Math.max(0,rib[i]-.362);
  outline.moveTo(rib[0],rise(0));
  for(let i=1;i<rib.length;i++) outline.lineTo(rib[i],rise(i));
  for(let i=rib.length-1;i>=0;i--) outline.lineTo(rib[i],rise(i)-.041);
  const geo=new THREE.ExtrudeGeometry(outline,{depth:1.215,bevelEnabled:false});
  const p=geo.attributes.position;
  for(let i=0;i<p.count;i++) {
    const x=p.getX(i), z=p.getZ(i);
    p.setY(i,p.getY(i)+.23*Math.max(.34-z,0));
    p.setZ(i,z-.582+(z>.5 ? .266*Math.sin(8.6*x) : -.096*Math.sin(7*x)));
  }
  geo.computeVertexNormals();
  mesh(geo,material(paint),g);
  box(g,-.176,.061,-.323,1.303,.057,.119,STEEL,0);
  for (const x of [-.692,-.166,.373]) cylinder(g,x,.101,-.328,.038,.043,LID,6);
}

function fragments(kind,bake) {
  const load=kind==="skid", clad=siding.has(kind);
  const key=load ? "load" : clad ? "panel" : "plant";
  if (!pieces.has(key)) {
    const rim=new THREE.Group(), door=new THREE.Group(), strut=new THREE.Group(), rubble=new THREE.Group();
    const paint=clad ? YARD.JADE : load ? YARD.OLIVE : RIB;
    if (load) {
      for(const x of [-.529,-.222,.117,.429]) box(rim,x,x*.042,0,.261,.074,1.138,YARD.STONE,0).rotation.y=x*.18;
      box(rim,0,-.068,-.23,1.306,.09,.156,FRAME,0);
    } else tornSheet(rim,paint);
    box(door,0,0,0,.824,.101,1.365,paint,.041);
    box(door,0,.048,.067,.659,.061,.924,RIM,0);
    for(let i=0;i<5;i++) box(door,0,.077,.412-i*.132,i%2 ? .584 : .572,.066,.128,STEEL,0).rotation.x=.31;
    box(door,.289,.066,-.552,.168,.049,.067,SIGNAL,0);
    const ends=[[-.166,.049,-.997],[.011,.021,-.41],[0,0,.917]];
    if(load) beam(strut,ends[0],ends[2],.134,FRAME,0);
    else pipe(strut,ends,.089,STEEL);
    for(const z of [-.377,.487]) cylinder(strut,0,.017,z,.114,.106,load ? RIM : LID,8).rotation.x=Math.PI/2;
    for(let i=0;i<24;i++) {
      const a=i*2.401,r=.328*Math.sqrt(i);
      broken(rubble,Math.sin(a)*r,Math.cos(a)*r*.781,.491-.009*i,i,i%3 ? i%2 ? BASE : RIM : paint);
    }
    for(let j=0;j<3;j++)
      beam(rubble,[-1.1,.032,-.47+j*.421],[.476+j*.336,.183,.79-j*.48],.103,j ? STEEL : paint,0);
    if(clad) foldedEave(rubble);
    pieces.set(key,[rim,door,strut,rubble].map(part=>bake(part,1)));
  }
  return pieces.get(key);
}

export function failingBuilding(body,{kind,w,d,height,breakable},floor,bake) {
  const root=new THREE.Group(), scale=Math.min(1,Math.min(w,d)*.37);
  root.position.copy(body.position);
  body.position.set(0,0,0);
  body.parent.add(root);
  root.add(body);
  const [rim,door,strut,rubble]=fragments(kind,bake), paint=factoryFinish();
  const fold=breakFrame(body,w,d,height);
  const pile=mesh(rubble,paint,root);
  pile.visible=false;
  pile.scale.set(Math.min(2.71,w*.334),scale,Math.min(2.45,d*.414));
  // The building's roof buckles, then the hatch and pipe are thrown
  // outwards. Pin each landing to its actual grade across a sloping yard.
  // At range keep the low rubble and the original barracks door.
  // Loose struts and rims should not cost five draws per ruined bay.
  const parts=[], scraps=new THREE.Group();
  const detail=createModelLod([scraps,new THREE.Group()],[0,62]);
  detail.visible=false;
  root.add(detail);
  function add(geometry,x,y,z,at,yaw,flight) {
    const piece=mesh(geometry,paint,scraps,[x,y,z]);
    piece.scale.setScalar(scale);
    if (geometry===door || geometry===strut) piece.rotation.x=Math.PI/2;
    parts.push(new WreckPart(piece,{at,rotation:[.071,yaw,.048],flight,turns:flight>.79 ? 1 : 0}));
  }
  add(rim,-w*.269,height*.848,-.133,[-w*.39,.097,d*.373],1.85,.878);
  if(!breakable?.door) add(door,w*.223,Math.min(height*.467,1.87),d*.421,[w*.308,.064,d*.434+.346],-.353,.59);
  add(strut,w*.352,height*.635,-d*.348,[w*.398,.083,-d*.573],.761,.738);
  if(w*d>27) {
    add(rim,w*.16,height*.817,d*.19,[.165,.18,-d*.403],-.868,.953);
    add(strut,-w*.399,height*.484,d*.357,[-w*.427,.132,-.117],-.344,.677);
  }
  let side, age=0;
  if(breakable?.door) {
    const {u,v}=breakable.door, leaf=doorway(bake,body,breakable.door);
    root.doorway=new THREE.Vector3(u,1.02,v);
    root.openDoor=seconds=>!side && leaf.start(seconds);
    root.advanceDoor=leaf.step;
    root.add(leaf.node);
    parts.push(new WreckPart(leaf.node,{at:[u+.342,.154,v+.538],rotation:[-1.569,-.401,.007],flight:.691,turns:0}));
  }
  root.fallApart=sign=>{
    if (side) return false;
    side=sign;
    detail.visible=true;
    for (const part of parts) {
      part.at[2]*=side;
      part.node.visible=true;
    }
    return true;
  };
  root.advanceFall=(dt,view)=>{
    const duration=height>6 ? .686 : .518, strike=duration*.703;
    if(age<strike && age+dt>=strike) view?.land(root,w*.361,side*d*.446,false);
    age+=dt;
    const t=Math.min(1,age/duration);
    if(fold) fold(t,side);
    else {
      body.rotation.set(side*.268*t,-side*.069*t,-.152*t);
      body.position.y=-(height+.44+.22*Math.max(w,d))*t*t;
      body.updateMatrix();
      body.visible=t<1;
    }
    for(const part of parts) part.pose(age,root,floor);
    pile.visible=t>.416;
    return age<1.19;
  };
  return root;
}
