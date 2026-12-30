// Cut the actual painted sheets once per shell. A cut inside a triangle
// interpolates every attribute, including factory-finish bands and decal UVs.
// A whole side of a cut is a shared mesh, not an extra copy per building.
import { barrackOpening } from "../../../content/maps/geometry/props-rules.js";
import * as THREE from "three";

// Fold the severed outside skin inwards to expose a narrow raw edge. Only
// long seams need returns; bolts and the many short trim edges stay cheap.
function fold(poly,out,pos,normal,sign,axis,across,bias) {
  for(let i=0;i<poly.length;i++) {
    const v=poly[i],w=poly[(i+1)%poly.length];
    if(typeof v==="number" || typeof w==="number") continue;
    const read=(c,j)=>pos[3*c.a+j]+c.t*(pos[3*c.b+j]-pos[3*c.a+j]);
    let d2=0;
    for(let j=0;j<3;j++) d2+=(read(v,j)-read(w,j))**2;
    if(d2<.24 || Math.abs(normal[3*v.a+axis])>.65) return;
    const face=[0,0,0];
    face[axis]=sign/Math.sqrt(1+bias*bias);
    face[across]=bias*face[axis];
    const rim=(c,back)=> {
      const position=face.map((n,j)=>read(c,j)-n*(back?.033:.004)-
        (back?.074:0)*(normal[3*c.a+j]*(1-c.t)+c.t*normal[3*c.b+j]));
      return { ...c, rim:{ position,normal:face,uv:[1,.45],color:back?[.061,.045,.058]:[.32,.235,.245] } };
    };
    const a=rim(v,false), b=rim(w,false), c=rim(v,true), e=rim(w,true);
    out.push(b,a,c,b,c,e);
    return;
  }
}
function half(geo,corners) {
  if (!corners.length) return null;
  const cut=new THREE.BufferGeometry();
  cut.userData.shared=true;
  for(const [name,src] of Object.entries(geo.attributes)) {
    const n=src.itemSize, result=new Float32Array(corners.length*n), data=src.array;
    let k=0;
    for(const v of corners) {
      if(typeof v==="number") {
        for(let j=0;j<n;j++) result[k++]=data[v*n+j];
      } else if(v.rim?.[name]) {
        const src=v.rim[name];
        for(let j=0;j<n;j++) result[k++]=src[j]??1;
      } else for(let j=0;j<n;j++) {
        const a=data[v.a*n+j];
        result[k++]=a+v.t*(data[v.b*n+j]-a);
      }
    }
    cut.setAttribute(name,new THREE.BufferAttribute(result,n));
  }
  return cut;
}

// Both pieces share an identical fracture edge. Keep coplanar triangles
// exactly once, including a long beam which lies along an expansion joint.
function split(geo,axis,offset,bias,next=(axis+1)%3) {
  const {array:p,count}=geo.attributes.position, sides=[[],[]], values=[0,0,0];
  const polys=[[],[]], normals=geo.attributes.normal?.array;
  // Each cut preserves source order, including any folded edges it adds.
  let outline;
  for(let k=0;k<count;k+=3) {
    if(k===geo.userData.outlineCount) outline=sides.map(side=>side.length);
    for(let j=0;j<3;j++) values[j]=p[(k+j)*3+axis]-offset+bias*p[(k+j)*3+next];
    if(Math.max(...values)<=0) { sides[0].push(k,k+1,k+2);continue; }
    if(Math.min(...values)>=0) { sides[1].push(k,k+1,k+2);continue; }
    polys[0].length=polys[1].length=0;
    for(let j=0;j<3;j++) {
      const m=(j+1)%3, u=values[j],v=values[m];
      if(u<=0) polys[0].push(k+j);
      if(u>=0) polys[1].push(k+j);
      if(u*v<0) {
        const p={a:k+j,b:k+m,t:u/(u-v)};
        polys[0].push(p);polys[1].push(p);
      }
    }
    for(let j=0;j<2;j++) {
      const poly=polys[j];
      for(let i=2;i<poly.length;i++) sides[j].push(poly[0],poly[i-1],poly[i]);
      if(normals) fold(poly,sides[j],p,normals,j?-1:1,axis,next,bias);
    }
  }
  if(!sides[0].length) return [null,geo];
  if(!sides[1].length) return [geo,null];
  return sides.map((corners,i)=>{
    const piece=half(geo,corners);
    if(outline) piece.userData.outlineCount=outline[i];
    return piece;
  });
}

// Split at floor lines first and at the rafters last. Slightly raked seams
// keep girders and panels irregular without randomising the resting pose.
function cuts(geo,axis,seams) {
  const sections=[];
  for(const [offset,bias=0] of seams) {
    const [section,tail]=split(geo,axis,offset,bias);
    if(section) sections.push(section);
    if(!tail) return sections;
    geo=tail;
  }
  sections.push(geo);
  return sections;
}

const zero=[0,0,0];
export function panelShape(geometry,type,roofline) {
  geometry.computeBoundingBox();
  const {min,max}=geometry.boundingBox;
  const sheet=roofline!==undefined;
  const center=geometry.boundingBox.getCenter(new THREE.Vector3());
  const half=geometry.boundingBox.getSize(new THREE.Vector3()).multiplyScalar(.5);
  // The struck steel panel bears the load. Projecting handles, antennas
  // and gutters should not prop up a roof a metre off the ground.
  if(type==="roof") {
    const top=Math.min(max.y,roofline ?? (min.y+1.09));
    half.y=Math.max(.085,(top-min.y)*.5);
    center.y=min.y+half.y;
    // The rolled edge and wiring channel sit below the bearing skin.
    // They crumple under the plate instead of carrying a whole storey.
    if(sheet) {
      center.y+=Math.max(0,half.y-.16)*.55;
      half.y=Math.min(half.y,.16);
    }
  }
  // The hull is the load-bearing skin, not an envelope around eaves,
  // desks and air conditioners. Wide windows must not act as solid cubes.
  if(type==="front" || type==="back") half.z=Math.min(half.z,sheet ? .18 : .371);
  if(type==="left" || type==="right") half.x=Math.min(half.x,sheet ? .18 : .382);
  if(type==="spine") {
    half.x*=.79;
    half.z=Math.min(.38,half.z*.64);
  }
  if(min.y<0 && 0<max.y) center.y=half.y=max.y*.5;
  // A thin sill squeezed between a falling beam and the terrain needs
  // enough collision thickness to survive the solver's penetration slop.
  const extents=half.toArray().map(n=>Math.max(.096,n*.951-.013));
  const density=type==="leaf"?125:type==="roof"?185:340;
  let shape={box:{center:zero,half:extents}}, volume=8*extents[0]*extents[1]*extents[2];
  if(type==="roof") {
    // Bent sheet around a purlin. The torn lip contacts on an edge and
    // rolls over. A box the full depth of the beam stood up on its end.
    const [x,y,z]=extents, points=[];
    for(const s of [-1,1]) for(const t of [-1,1]) {
      points.push(s*x*.88,-y,t*z*.88, s*x,.15*y,t*z, s*x*.78,y,t*z*.78);
    }
    const ratio=k=>(1+k+k*k)/3;
    volume*=.575*ratio(.88)+.425*ratio(.78);
    shape={hull:{points,radius:.018}};
  }
  const plan={ friction:sheet ? .51 : .67, restitution:.059, linearDamping:sheet ? .47 : .08, angularDamping:.33,
    parts:[{parent:-1,at:zero,q:[0,0,0,1],shape,density}] };
  return {geometry,center,type,plan,sheet,half:extents,mass:density*volume};
}

export function framePanels({kind,w,d,height:h},bays,siding) {
  const panels=[];
  const add=(g,type)=>{
    const part=panelShape(g,type,siding ? h : undefined);
    // The underside of the command hall is inside the fixed foundation.
    if(kind==="command" && g.boundingBox.max.y<=.504) return;
    panels.push(part);
  };
  const ribs=w>9 ? [[-w*.167,.041],[w*.174,-.035]] : w>4.6 ? [[.26,.073]] : [];
  const post=kind==="guardDeck", command=kind==="command";
  function sheets(tier) {
    const joists=siding && w>9 ? [[-w*.255,.018],[.26,-.073],[w*.231,.014]] : ribs;
    const beams=d>7.2 && siding ? [[-d*.132,.041],[d*.183,-.055]] : d>3?[[.07,-.034]]:[];
    for(const strip of cuts(tier,0,joists)) {
      // The service bay has narrow skins on either side of the hoist
      // rail. A dropped load peels those away from the main roof.
      const skin=kind==="service" && w>=12 && d>5;
      const rows=skin ? [...beams,[d*.247,.032]] : beams;
      const spans=cuts(strip,2,rows);
      for(const wing of spans) {
        if(skin && wing===spans.at(-1)) {
          // Short sheets on the eave, joined on their own standing seams.
          // The whole width of the awning mustn't pivot on the pod.
          wing.computeBoundingBox();
          const {min,max}=wing.boundingBox;
          if(max.x-min.x>2.46) {
            for(const leaf of cuts(wing,0,[[(max.x+min.x)*.5,-.024]])) add(leaf,"roof");
            continue;
          }
        }
        add(wing,"roof");
      }
    }
  }
  // Isolate the four bearing walls and stairs from the hollow centre.
  // Treating the whole storey as solid would leave a pile of intact floors.
  function storey(tier) {
    const a=w/2-(siding?.762:.639), b=d/2-(siding?.753:.661);
    const [left,rest]=split(tier,0,-a,.006);
    const [inside,right]=rest ? split(rest,0,a,-.003) : [];
    const ends=d>4 || post ? [[.11,-.015]] : [];
    // A broken window header can fold away from its sill. Keep the
    // load-bearing corners between windows in longer, heavier sections.
    function facade(strip,type,axis,seams) {
      if(!strip) return;
      const sections=cuts(strip,axis,seams);
      sections.forEach((g,i)=>{
        const window=kind==="barracks" && type==="front";
        const post=(i+(type==="front"||type==="left"?0:1))%2;
        if(!siding || (post && !window)) {add(g,type);return;}
        const rise=axis===0 ? .145 : -.213;
        const [foot,lintel]=split(g,1,.403*h,rise,axis);
        if(foot) add(foot,type);
        if(lintel) add(lintel,type);
      });
    }
    facade(left,"left",2,ends);
    facade(right,"right",2,ends);
    if(!inside) return;
    const [rear,restZ]=split(inside,2,-b,.018);
    const [middle,front]=restZ ? split(restZ,2,b,-.012) : [];
    if(front && kind==="barracks") {
      // The swinging door already has its own hull. Cut the jamb out of
      // the wall so the two pieces never start as overlapping boxes.
      const [windows,frame]=split(front,0,w/2-2.21,.004);
      // Cut at each actual mullion. A four metre plate through the
      // middle of the open windows could stand on its end across the aisle.
      const {left,pitch,count}=barrackOpening(w);
      const joints=[[left+pitch,.016]];
      if(count===3) joints.push([left+2*pitch,-.011]);
      facade(windows,"front",0,joints);
      if(frame) {
        add(frame,"front");
        const lintel=panels.at(-1);
        const low=Math.min(2.45,lintel.geometry.boundingBox.max.y-.14);
        const half=(lintel.geometry.boundingBox.max.y-low)/2;
        lintel.mass*=half/lintel.half[1];
        lintel.half[1]=half;
        lintel.center.y=low+half;
      }
    } else if (front && kind==="service" && w>=12) {
      // Release the suspended hoist at the rail joints instead of
      // simulating the opening as one heavy shutter across the entrance.
      facade(front,"front",0,[[-w*.331,.009],[-w*.137,.032],[.087,-.024],[w*.169,.022],[w*.329,-.009]]);
    } else facade(front,"front",0,ribs);
    facade(rear,"back",0,ribs);
    if(middle) for(const piece of cuts(middle,0,ribs)) {
      piece.computeBoundingBox();
      const {min,max}=piece.boundingBox;
      if(min.z>-.32 || max.z<.32) add(piece,"spine");
      else for(const core of cuts(piece,2,[[.016,.04]])) add(core,"spine");
    }
  }
  if(siding) {
    const [walls,cap]=split(bays[0],1,h-(kind==="service"?1.062:.991),.018);
    if(walls) storey(walls);
    if(cap) sheets(cap);
  } else {
    const floors=post ? [[h*.34,.041],[h*.69,-.035],[h-.72],[h+2.13]] :
      command ? [[3.73],[4.83],[7.06]] :
      // Cut above the relay's cable return so its thin trim stays on the base.
      h>7 ? [[h*(kind==="forkRelay"?.36:.31),.024],[h*.57,-.025],[h*.81,.045]] : h>4.5 ? [[h*.74,.037]] : [];
    for(const tier of cuts(bays[0],1,floors)) {
      tier.computeBoundingBox();
      const {min,max}=tier.boundingBox;
      const isRoof=post ? min.y>h+2 : command && (min.y>7 || min.y>3.7 && max.y<5);
      if(isRoof) sheets(tier);
      else if(command || post || h>6 && w>=3 && d>=3) storey(tier);
      else {
        const along=w>d, span=along ? w : d;
        const seams=span>=10 ? [[-span*.17,.018],[span*.17,-.017]] :
          span>2.56 ? [[.05,(along?1:-1)*.043]] : [];
        for(const section of cuts(tier,along?0:2,seams)) add(section,"course");
      }
    }
  }
  // Link a course to the material directly below its footprint. Use the
  // painted extent (including joints), not the inset collision boxes.
  for (const part of panels) {
    const {min,max}=part.geometry.boundingBox;
    if (min.y<.72 || part.type==="leaf") continue;
    const support=[];
    for(let i=0;i<panels.length;i++) {
      const lower=panels[i], b=lower.geometry.boundingBox;
      if (lower.type==="leaf" || b.min.y >= min.y-.25 || Math.abs(b.max.y-min.y)>.57) continue;
      const along=Math.min(max.x,b.max.x)-Math.max(min.x,b.min.x);
      const across=Math.min(max.z,b.max.z)-Math.max(min.z,b.min.z);
      if(along>.08 && across>.08) support.push(i);
    }
    if(support.length) part.support=support;
  }
  return panels;
}
