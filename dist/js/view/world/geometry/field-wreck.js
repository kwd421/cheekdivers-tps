// Collapse shares the vehicle wreck solver. Debris is prepared with the
// standing model, never allocated on the frame that the shell hits.
import * as THREE from "three";
import { mesh, beam, box, cylinder } from "../../../engine/world/geometry/primitives.js";
import { material } from "../../../engine/world/materials.js";
import { createModelLod } from "../../../engine/render/model-lod.js";
import { WreckPart } from "../wreck-part.js";
import { factoryFinish } from "./factory-paint.js";
import { R41 } from "./garrison-paint.js";
import { pipe, standingSeam } from "./citadel.js";
import { doorway } from "./field-cladding.js";
import { AERIAL_BASE, foldedAerial } from "./inspection.js";
import { fallingRoof, rearLanding } from "./roof-failure.js";
import { spillLoad } from "./load-failure.js";

const pieces=new Map();
const {hinge:STEEL, ceramic:LID, toe:BASE, seal:FRAME, armour:RIM, plum:SIGNAL}=R41;
const siding=new Set(["barracks","booth","service"]);
const framed=new Set([...siding,"hall","chimneys","silo","curtain","gatehouse","lookout","bastion",
  "command","inspection","forkRelay","guardDeck","barrier","revetment","transfer","derrick"]);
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
  const spill=group.userData.spill;
  if(!framed.has(kind) && !spill) return bake(group,height);
  const spans=spill ? spill.map(()=>[]) : [[],[],[]], bounds=new THREE.Box3();
  const canopy=kind==="guardDeck" ? height+2.13 : kind==="command" ? height-1.104 : kind==="inspection" ? AERIAL_BASE : Infinity;
  const sill=kind==="inspection" ? 3.41 : siding.has(kind) ? height-.96 : height*(kind==="command"?.49:.612);
  const sash=kind==="barracks" || kind==="booth" ? new THREE.Box3() : null;
  if(canopy<Infinity || sash) spans.push([]);
  if(siding.has(kind)) spans.push([]);
  const counts=spans.map(()=>0);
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
    const bay=part.userData.footing ? spans.length-1 : part.userData.section ?? (spill || kind==="barrier" ? 0 : bounds.min.y>=canopy ? 3 :
      bounds.min.y>sill ? 2 : bounds.min.x+bounds.max.x<0 ? 0 : 1);
    if(sash && bay===3) sash.union(bounds);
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
  const parts=counts.map((count,i)=>{
    const cut=sharedSheet(shell);
    // Outline hulls cluster a whole attribute, ignoring drawRange. Give
    // the ejected sash a view of only its own corners, not the building.
    if(spill || (siding.has(kind) && i>=3)) {
      for(const [name,a] of Object.entries(shell.attributes)) {
        const k=a.itemSize, range=a.array.subarray(offset*k,(offset+count)*k);
        cut.setAttribute(name,new THREE.BufferAttribute(range,k,a.normalized));
      }
    } else cut.setDrawRange(offset,count);
    offset+=count;
    return cut;
  });
  sections.set(shell,{parts,far,spill,sash:sash?.getCenter(new THREE.Vector3())});
  return shell;
}

function splitFrame(body) {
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
  return {whole,parts,sash:shell.sash};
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

// Collapse the two supports at different times, then tip the top down
// into the breach. Shorten the load-bearing members as they buckle.
function breakFrame(body,spec,pile,scraps,loose) {
  const {kind,w,height}=spec;
  const split=splitFrame(body);
  if(!split) return null;
  const {whole,parts,sash}=split;
  const footing=siding.has(kind) ? parts.pop() : null;
  if(sash) {
    // Launch the opening window or the checkpoint's actual back door.
    // Its long axis becomes the solver's +Z, to rest on the sloped
    // apron. At the bounce the low edge can tip by at most 2.7 cm.
    const pane=parts.pop(), joint=new THREE.Group();
    scraps.add(joint);
    joint.position.copy(sash);
    joint.add(pane);
    joint.rotation.x=-Math.PI/2;
    pane.rotation.x=Math.PI/2;
    pane.position.copy(sash).negate().applyQuaternion(pane.quaternion);
    pane.visible=true;
    const landing=kind==="booth" ? {at:[0,0,0],rotation:[0,0,0],releaseTurn:-Math.PI/2} :
      {at:[sash.x+1.74,.125,sash.z+2.66],rotation:[0,.61,0],reach:.743};
    loose.push(new WreckPart(joint,{...landing,flight:.678,turns:0,reboundTilt:.027}));
  }
  if (siding.has(kind) || kind==="command" || kind==="guardDeck") {
    const fall=fallingRoof(parts,kind,w,height,pile,footing);
    return (t,side)=>{whole.visible=false;fall(t,side);};
  }
  // A roof load follows the gallery that supports it, not the overall
  // height of the aerials. Only after the gallery strikes does it fold over.
  const mast=kind==="inspection", frame=mast ? AERIAL_BASE : height;
  const center=new THREE.Vector3();
  return (t,side)=>{
    whole.visible=false;
    for(let i=0;i<parts.length;i++){
      const p=parts[i], roof=i>=2, s=i===0?-1:1;
      if(mast && roof){
        const u=Math.min(1,Math.max(0,(t-.045)/.783));
        const v=Math.max(0,(t-.405)/.595), roll=Math.sin(Math.PI*u);
        const crown=i===3, pivot=crown?frame:4.96;
        // The transmitter starts to lean when the pillars buckle. It
        // shears away from the gallery and hits the edge of the pad.
        p.visible=t<1 && (crown || u<1);
        p.rotation.set(-side*(.21*roll+(crown?1.87*v*v:0)),.097*side*u,.177*roll);
        // Buckle the folded boom into the pad. Its full span could
        // otherwise poke back through a downhill approach.
        if(crown) p.scale.y=1-.714*Math.max(0,(v-.54)/.46);
        p.position.copy(center.set(0,pivot*p.scale.y,0)).applyQuaternion(p.quaternion).negate();
        p.position.x-=.784*u;
        p.position.y+=pivot-(frame+.36)*u*u-(crown?.82*v*v:0);
        p.position.z+=side*(.935*u+(crown?.62*v:0));
        p.updateMatrix();
        continue;
      }
      const delay=roof?.088:i===0?0:.093;
      const end=roof?1:.806;
      const u=Math.min(1,Math.max(0,(t-delay)/(end-delay)));
      p.visible=u<1;
      if(!p.visible) continue;
      const drop=u*u;
      if(roof) {
        // Spin each roof about its own supports, never about the ground.
        const rock=Math.sin(u*3.23), pivot=height*.858;
        const push=w<5?.418:.181;
        p.rotation.set(-side*rock*.235,side*u*.102,rock*push);
        p.position.copy(center.set(0,pivot,0)).applyQuaternion(p.quaternion).negate();
        p.position.x-=.371*u;
        p.position.y+=pivot+.164*rock-(pivot+.134)*drop;
        p.position.z+=side*.882*u;
      } else {
        p.rotation.set(side*u*(s>0?.232:-.275),s*u*.093,-s*drop*.63);
        p.scale.y=1-.74*drop;
        p.position.set(s*.35*u,-(frame*.274+.164)*drop,side*s*.319*u);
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
  standingSeam(g,0,0,1.208,shape,R41.housing);
  for(const s of [-1,1]) {
    const path=shape.map(([z,y])=>[.566*s,y-.014,z]);
    for(let k=1;k<path.length;k++) beam(g,path[k-1],path[k],k%2 ? .055 : .067,STEEL,0);
  }
  beam(g,[-.817,.157,-.369],[.237,.431,-.336],.09,R41.carbon,0);
  beam(g,[.237,.431,-.336],[.694,.584,-.637],.09,R41.carbon,0);
  pipe(g,[[-.883,.064,-.117],[-.717,.259,-.366],[-.512,.183,-.528],[-.248,.33,-.322]],.027,RIM);
  const lean=new THREE.Matrix4().makeRotationY(-.419).setPosition(-.659,0,-.38);
  for(const part of g.children.slice(first)) part.applyMatrix4(lean);
  for(const [a,b,paint] of [
    [[.18,.092,.028],[1.013,.41,.561],STEEL],[[1.013,.41,.561],[1.508,.086,.592],R41.housing],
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

// Keep recognisable bent lengths of the actual support system across
// the footprint. Exposed bar ends and high pieces stay at the sides.
function foldedFrame(g,kind) {
  const beamAt=(a,b,t,c=FRAME)=>beam(g,a,b,t,c,0);
  const braces=kind==="guardDeck" || kind==="forkRelay" || kind==="derrick" || kind==="inspection";
  if(braces) {
    if(kind==="inspection") foldedAerial(g);
    // Two diagonal stringers folded onto the side of the stair cage.
    for(const s of [-1,1]){
      const z=s*.54;
      beamAt([-1.38,.087,z],[.06,.497,z-.18],.127);
      beamAt([.06,.497,z-.18],[.792,.16,z+.19],.134);
      beamAt([-1.21,.176,z],[.06,.489,-z-.17],.087,STEEL);
      beamAt([-.723,.287,-z],[.488,.349,z+.087],.073,STEEL);
    }
    for(let i=0;i<5;i++)
      box(g,-1.16+i*.193,.197+i*.066,.107-i*.036,.152,.093,1.089,R41.grey,0).rotation.y=.108;
    const fin=box(g,1.006,.392,-.573,.196,1.289,.398,R41.carbon,0);
    fin.rotation.set(.148,.451,-.762);
    beamAt([.642,.08,-.396],[1.429,.85,-.663],.067,R41.plum);
  } else if (kind==="revetment") {
    for(let j=0;j<4;j++) {
      const x=-1.04+j*.719;
      const p=box(g,x,.164+.048*j,.085-.108*j,.614,.309,.785,R41.concrete,0);
      p.rotation.set(.37*Math.cos(7*x),.17*Math.sin(x),-.22+j*.142);
      beamAt([x-.266,.158,.379],[x+.332,.314,-.482],.058);
    }
  } else {
    foldedEave(g);
    for(const s of [-1,1]){
      beamAt([s*1.15,.032,-.866],[s*1.314,.489,-.212],.087,STEEL);
      beamAt([s*1.314,.489,-.212],[s*.719,.213,-.251],.09);
    }
    if(kind==="command"){
      beamAt([-.714,.27,.897],[-.18,.642,.433],.14);
      beamAt([-.18,.642,.433],[.401,.149,.733],.164);
      beamAt([-.715,.272,.937],[.412,.148,.76],.128,R41.ceramic);
    } else if(kind==="barracks") {
      const end=box(g,.916,.389,.773,.721,.411,.098,R41.grey,0);
      end.rotation.set(-.311,.152,.48);
      beamAt([.631,.055,.783],[1.266,.43,.685],.047);
      beamAt([.557,.416,.92],[1.193,.802,.81],.073);
      beamAt([1.19,.8,.817],[1.424,.131,.169],.073);
    } else if(kind==="service") {
      for(let i=0;i<6;i++) {
        const panel=box(g,.517,.144+i*.094,.829+i*.012,1.044,.103,.118,R41.housing,0);
        panel.rotation.set(.218+i*.094,.402,-.113+.062*i);
      }
      beamAt([1.185,.118,.009],[.956,.832,.651],.084,R41.grey);
    }
  }
}
function fragments(kind,bake) {
  if (!pieces.has(kind)) {
    const rim=new THREE.Group(), door=new THREE.Group(), strut=new THREE.Group(), rubble=new THREE.Group();
    const paint=siding.has(kind) ? R41.housing : R41.grey;
    tornSheet(rim,paint);
    box(door,0,0,0,.824,.101,1.365,paint,.041);
    box(door,0,.048,.067,.659,.061,.924,RIM,0);
    for(let i=0;i<5;i++) box(door,0,.077,.412-i*.132,i%2 ? .584 : .572,.066,.128,STEEL,0).rotation.x=.31;
    box(door,.289,.066,-.552,.168,.049,.067,SIGNAL,0);
    const ends=[[-.166,.049,-.997],[.011,.021,-.41],[0,0,.917]];
    pipe(strut,ends,.089,STEEL);
    for(const z of [-.377,.487]) cylinder(strut,0,.017,z,.114,.106,LID,8).rotation.x=Math.PI/2;
    for(let i=0;i<32;i++) {
      const a=i*2.401,r=.298*Math.sqrt(i);
      broken(rubble,Math.sin(a)*r,Math.cos(a)*r*.781,.63-.013*i,i,i%3 ? i%2 ? BASE : RIM : paint);
    }
    for(let j=0;j<3;j++)
      beam(rubble,[-1.1,.032,-.47+j*.421],[.476+j*.336,.183,.79-j*.48],.103,j ? STEEL : paint,0);
    foldedFrame(rubble,kind);
    pieces.set(kind,[rim,door,strut,rubble].map(part=>bake(part,1)));
  }
  return pieces.get(kind);
}

export function failingBuilding(body,spec,floor,bake) {
  const {kind,w,d,height,breakable}=spec;
  const root=new THREE.Group(), scale=Math.min(1,Math.min(w,d)*.37);
  root.position.copy(body.position);
  body.position.set(0,0,0);
  body.parent.add(root);
  root.add(body);
  if(breakable?.collapse==="arm") return shearArm(root,body,w,floor);
  const spill=sections.get(body.geometry)?.spill;
  if(spill) return spillLoad(root,splitFrame(body),spill,spec,floor);
  const [rim,door,strut,rubble]=fragments(kind,bake), paint=factoryFinish();
  const pile=mesh(rubble,paint,root);
  pile.visible=false;
  pile.scale.set(Math.min(3.93,w*.323),scale*Math.min(1.4,.752+.085*height),Math.min(3.13,d*.397));
  const parts=[], scraps=new THREE.Group();
  const fold=breakFrame(body,spec,pile,scraps,parts);
  // The building's roof buckles, then the hatch and pipe are thrown
  // outwards. Pin each landing to its actual grade across a sloping yard.
  // At range keep the low rubble and the original barracks door.
  // Loose struts and rims should not cost five draws per ruined bay.
  const detail=createModelLod([scraps,new THREE.Group()],[0,62]);
  detail.visible=false;
  root.add(detail);
  function add(geometry,x,y,z,at,yaw,flight) {
    if(kind==="booth") return;
    // Start under the cladding. An opaque spare hatch on the outside
    // changes the silhouette before the roof has even taken the hit.
    const piece=mesh(geometry,paint,scraps,[x*.66,y,z*.61]);
    piece.scale.setScalar(scale);
    if (geometry===door || geometry===strut) piece.rotation.x=Math.PI/2;
    parts.push(new WreckPart(piece,{at,rotation:[.071,yaw,.048],flight,turns:flight>.79 ? 1 : 0}));
  }
  const eave=kind==="inspection"?AERIAL_BASE:height;
  add(rim,-w*.478,eave*.574,d*.328,[-w*.587,.097,d*.395],1.85,.782);
  if(!breakable?.door && kind!=="guardDeck" && kind!=="inspection")
    add(door,w*.223,Math.min(height*.467,1.87),d*.421,[w*.308,.064,d*.434+.346],-.353,.59);
  add(strut,w*.472,eave*.479,-d*.458,[w*.507,.083,-d*.628],.761,.716);
  if(w*d>27) {
    add(rim,w*.22,eave*.56,d*.503,[.165,.18,d*.633],-.868,.787);
    add(strut,-w*.459,eave*.484,-d*.492,[-w*.519,.132,-d*.49],-.344,.677);
  }
  const duration=Math.min(1.36,.27+Math.sqrt(height*.081));
  let side, age=0, strength;
  if(breakable?.door) {
    const {u,v}=breakable.door, leaf=doorway(bake,body,breakable.door);
    root.doorway=new THREE.Vector3(u,1.02,v);
    root.openDoor=seconds=>!side && leaf.start(seconds);
    root.advanceDoor=leaf.step;
    root.add(leaf.node);
    parts.push(new WreckPart(leaf.node,{at:[u+.342,.154,v+.538],rotation:[-1.569,-.401,.007],flight:.691,turns:0}));
  }
  root.fallApart=(sign,pressure=0)=>{
    if (side) return false;
    side=sign;
    strength=Math.min(2.01,.315+.079*Math.sqrt(w*d)+.044*height+.034*pressure);
    detail.visible=true;
    for (const part of parts) {
      if(kind==="booth") rearLanding(part,spec,floor);
      else part.at[2]+=side*Math.min(d*.059,.39);
      part.node.visible=true;
    }
    return true;
  };
  root.advanceFall=(dt,view)=>{
    const strike=duration*.703;
    if(age===0) view?.collapse?.(root,w,d,side,strength,0);
    if(age<strike && age+dt>=strike) {
      view?.collapse?.(root,w,d,side,strength,1);
      view?.land(root,w*.361,side*d*.446,false);
    }
    if(age<duration && age+dt>=duration) view?.collapse?.(root,w,d,side,strength,2);
    age+=dt;
    const t=Math.min(1,age/duration);
    pile.visible=t>.46;
    if(fold) fold(t,side);
    else {
      body.rotation.set(side*.268*t,-side*.069*t,-.152*t);
      body.position.y=-(height+.44+.22*Math.max(w,d))*t*t;
      body.updateMatrix();
      body.visible=t<1;
    }
    for(const part of parts) part.pose(age,root,floor);
    if(pile.visible) {
      const v=Math.min(1,(t-.46)/.414);
      pile.position.y=-.483*(1-v)+.052*Math.sin(v*Math.PI);
      pile.updateMatrix();
    }
    return age<Math.max(duration,1.19);
  };
  return root;
}
