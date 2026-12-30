// The outer plant uses the same clipped plates, window finish and single
// static batch as the smaller field structures. All sizes are plot metres.
import * as THREE from "three";
import { box, cylinder, mesh, beam } from "../../../engine/world/geometry/primitives.js";
import { material } from "../../../engine/world/materials.js";
import { INSET, RIM, SIGNAL, STEEL, IVORY, BASE, GLASS, LAMP, WARN,
  COIL, JACKET, RIB, LID, TIP, facade, PLATE } from "./factory-paint.js";

const CREAM = "#fff2cd", PEAR = "#9fc54d", FLAX = "#ebbc60", PINE = "#25615e";
const TAU = Math.PI * 2;

export function pipe(g, points, r, paint) {
  const path = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  mesh(new THREE.TubeGeometry(path, points.length * 2, r, 8), material(paint), g);
}

// UVs go around the bend rather than following the building's world
// orientation. Keep the spacing of the flutes in metres even on cut ends.
export function plate(g,x,y,z,w,h,yaw,paint,type=PLATE.cladding) {
  const geom=new THREE.PlaneGeometry(w,h), uv=geom.attributes.uv;
  for(let i=0;i<4;i++) uv.setX(i,(uv.getX(i)*w+.117)/12);
  const part=mesh(geom,material(paint),g,[x,y,z]);
  part.userData.print=type;
  part.rotation.y=yaw;
  return part;
}

export function standingSeam(g,x,z,w,profile,paint,type=PLATE.cladding) {
  const geom=new THREE.BufferGeometry(), vertices=[], tex=[], triangles=[];
  let arc=0;
  for(let i=0;i<profile.length;i++) {
    const [u,v]=profile[i], k=2*i;
    if(i) {
      arc+=Math.hypot(u-profile[i-1][0],v-profile[i-1][1]);
      triangles.push(k-2,k,k-1,k-1,k,k+1);
    }
    vertices.push(-w/2,v,u,w/2,v,u);
    tex.push(.009,arc,.009+w/12,arc);
  }
  for(let i=1;i<tex.length;i+=2) tex[i]/=arc;
  geom.setAttribute("position",new THREE.Float32BufferAttribute(vertices,3));
  geom.setAttribute("uv",new THREE.Float32BufferAttribute(tex,2));
  geom.setIndex(triangles);
  geom.computeVertexNormals();
  mesh(geom,material(paint),g,[x,0,z]).userData.print=type;
}

// Broad coated-metal panels get a clipped corner and optional sloping
// sides. Flat faces, including the sloping ones, retain a hard cel edge.
// This is just the trim vocabulary used by props.js on a single solid.
export function shell(g, w, d, bottom, top, cut, paint, tuck = 0, height = 0, opening) {
  const x = w / 2, z = d / 2, t = Math.min(x * .92, z * .92, cut);
  const path = new THREE.Shape();
  path.moveTo(-x + t, -z);
  path.lineTo(x - t, -z); path.lineTo(x, t - z);
  path.lineTo(x, z - t); path.lineTo(x - t, z);
  path.lineTo(t - x, z); path.lineTo(-x, z - t);
  path.lineTo(-x, t - z); path.closePath();
  const shape = new THREE.ExtrudeGeometry(path, { depth: top - bottom, bevelEnabled: false });
  shape.rotateX(-Math.PI / 2);
  if (tuck) {
    const pos = shape.attributes.position, q = Math.min(tuck, .6 * x, .6 * z);
    for (let i = 0; i < pos.count; i++) if (pos.getY(i) > (top - bottom) / 2) {
      pos.setX(i, pos.getX(i) * (1 - q / x));
      pos.setZ(i, pos.getZ(i) * (1 - q / z));
    }
    shape.computeVertexNormals();
  }
  const part = mesh(shape, material(paint), g, [0, bottom, 0]);
  return height ? facade(part, height, opening) : part;
}

// Separate the buried foundation from the raised service plinth.
// Only the low casting stays behind after the machinery is gone.
export function plinth(g,w,d,bottom,top,cut,taper,h,x=0) {
  const step=h ? .219 : .244, inset=taper*(step-bottom)/(top-bottom);
  const pad=shell(g,w,d,bottom,step,cut,BASE,inset,h);
  pad.position.x=x;
  pad.userData.footing=true;
  const upper=shell(g,w-2*inset-.028,d-2*inset-.028,step,top,cut,BASE,taper-inset-.014,h);
  upper.position.x=x;
}

// Extrude a folded section (z,y) the length of the ridge. Return the
// lower lip under the gutter instead of letting two roof planes intersect.
export function sheet(g,x,z,width,path,paint) {
  const shape=new THREE.Shape(path.map(([u,v])=>new THREE.Vector2(-u,v)));
  const form=new THREE.ExtrudeGeometry(shape,{ depth:width, bevelEnabled:false });
  form.rotateY(Math.PI/2);
  return mesh(form,material(paint),g,[x-width/2,0,z]);
}
export function panel(g,x,y,z,w,d,h,cut,paint,taper=0) {
  const piece=shell(g,w,d,y,y+h,cut,paint,taper);
  piece.position.x=x;
  piece.position.z=z;
  return piece;
}

export function alongWall(g,first,w,d) {
  if(w>=d) return;
  const turn=new THREE.Matrix4().makeRotationY(-Math.PI/2);
  for(const part of g.children.slice(first)) part.applyMatrix4(turn);
}

// Chamfered concrete toes, deep green uprights and zinc pressings follow
// the Monatiom yard barriers. A protected strip lamp sits under a
// service flange. Keep even the shortest exposed return panel finished.
function barrierPost(g,x,t,h,outer) {
  plinth(g,.679,t,-.612,.783,.105,.062,0,x);
  panel(g,x,.727,0,.592,t-.025,.219,.087,STEEL,.037);
  panel(g,x,.875,0,.427,t-.072,h-.914,.069,PINE);
  panel(g,x,h-.292,0,.518,t-.023,.347,.087,RIM,.012);
  panel(g,x,h+.033,0,.504,t-.008,outer?.209:.139,.079,LID,.093);
  for(const s of [-1,1]){
    const z=s*(t/2-.035);
    box(g,x,h-.914,z,.23,.659,.033,WARN,0);
    box(g,x,h-1.234,z,.398,.096,.082,STEEL,0);
    box(g,x,.978,z,.342,.169,.067,RIM,0);
  }
}

function wallEnd(g,l,t,h,s) {
  const x=s*(l/2-.074);
  const depth=t-1.022;
  plate(g,x,(h+.629)/2,0,t-.437,h-1.019,s*TAU/4,IVORY);
  for(const j of [-1,1]){
    const z=(t/2-.268)*j;
    box(g,x,(h+.735)/2,z,.112,h-1.04,.103,STEEL,0);
    box(g,x+.038*s,.954,z,.125,.446,.182,PINE,0);
  }
  box(g,x+.021*s,h-.667,0,.078,.417,t-.553,PINE,0);
  box(g,x+.064*s,h-.673,0,.067,.163,depth*.86,WARN,0);
  if(h>3){
    const y=1.672;
    box(g,x+.038*s,y,0,.079,.854,depth+.168,RIM,0);
    for (let k=-2;k<=2;k++)
      box(g,x+.103*s,y+.148*k,0,.123,.081,depth,STEEL,0).rotation.z=s*.236;
    box(g,x+.102*s,y+.437,0,.201,.088,depth+.214,PINE,0);
  }
}

function wallLight(g,x,z,h,s) {
  const y=h-.972;
  box(g,x,(h-.079)/2,z+.055*s,.29,h-1.582,.161,PINE,0);
  box(g,x,(h-.371)/2,z+.133*s,.139,h-2.519,.047,LAMP,0);
  box(g,x,.946,z+.104*s,.412,.342,.184,STEEL,0);
  box(g,x,y,z+.112*s,.812,.722,.164,RIM,0);
  // Enamel sits on the pressed flange. It has no reverse face buried
  // inside the casting, even on a run of twenty mirrored panels.
  cylinder(g,x,y,z+.191*s,.389,.103,PINE,8).rotation.x=TAU/4;
  const at=(d,r,paint)=>{
    const disc=mesh(new THREE.CircleGeometry(r,8),material(paint),g,[x,y,z+s*d]);
    disc.rotation.y=s>0?0:Math.PI;
    disc.userData.keepAtRange=r>.15;
  };
  at(.259,.247,IVORY);
  at(.277,.166,RIM);
  at(.291,.078,FLAX);
  // Two lugs and a crown make the same vertical registration as the
  // gauge on the boiler house, with a deliberately small light source.
  for(const j of [-1,1])box(g,x+j*.352,y,z+.209*s,.067,.168,.096,LID,0);
  box(g,x,y+.391,z+.104*s,.908,.087,.391,STEEL,0);
}

export function curtain(g,w,h,d) {
  const l=Math.max(w,d), t=Math.min(w,d), first=g.children.length;
  const n=Math.max(1,Math.round(l/4.576)), span=(l-.591)/n;
  const cap=h-.311, hue="#d5d5c5";
  shell(g,l-.167,t-.388,-.141,cap-.046,.14,hue,0,h);
  for(let i=0;i<=n;i++){
    const x=(i-n*.5)*span;
    barrierPost(g,x,t,h,i===0||i===n);
  }
  for(let i=0;i<n;i++){
    const x=(i+.5-.5*n)*span;
    // Leave dark joints between the covers and the boots. The lip
    // carries on over their ends but the inclined faces end separately.
    plinth(g,span-.413,t,-1.234,.783,.13,.113,h,x);
    panel(g,x,.719,0,span-.471,t-.178,.144,.087,RIM);
    if(h>=3) {
      const a=t/2-.088;
      const shape=[[-a,cap+.057],[-a+.16,cap+.234],[-.423,cap+.234],
        [-.347,cap+.142],[.347,cap+.142],[.423,cap+.234],[a-.16,cap+.234],[a,cap+.057]];
      sheet(g,x,0,span-.436,[...shape,[a,cap-.124],[-a,cap-.124]],STEEL);
      standingSeam(g,x,0,span-.467,shape.map(([z,y])=>[z,y+.019]),hue,PLATE.iron);
      box(g,x,cap+.16,0,span-.465,.054,.241,PINE,0);
    } else {
      for (const s of [-1,1]){
        cylinder(g,x,cap+.092,s*.343,.186,span-.391,TIP,10).rotation.z=TAU/4;
        for(const j of [-1,1])
          cylinder(g,x+j*span*.294,cap+.094,s*.343,.213,.076,STEEL,8).rotation.z=TAU/4;
      }
    }
    for(const s of [-1,1]){
      const z=s*(t/2-.172), height=cap-.987;
      plate(g,x,.837+height/2,z,span-.371,height,s>0?0:Math.PI,hue,PLATE.iron);
      for(const a of [.872,cap-.173]) box(g,x,a,z+s*.052,span-.369,.186,.149,a>1?LID:STEEL,0);
      for (const j of [-1,1]){
        const u=x+j*(span/2-.278);
        box(g,u,(cap+.706)/2,z+.049*s,.132,cap-.884,.123,STEEL,0);
        if(span>2.921){
          beam(g,[u,1.42,z+.044*s],[u-j*.486,.963,z+.062*s],.094,RIM,0);
          for(const y of [1.048,cap-.341])
            cylinder(g,u,y,z+.131*s,.072,.052,LID,6,0).rotation.x=s*TAU/4;
        }
      }
      if(h<3||span<2.1)continue;
      if(i%2===0)wallLight(g,x,z,h,s);
      else {
        const end=x+.343*span;
        pipe(g,[[x-.188*span,cap-.266,z],[x-.147*span,cap-.553,z+.119*s],
          [end,cap-.567,z+.131*s],[end,cap-1.239,z+.136*s]],.041,RIM);
        box(g,end,cap-1.43,z+.093*s,.413,.51,.219,PINE,0);
        box(g,end,cap-1.456,z+.212*s,.217,.174,.053,SIGNAL,0);
        box(g,x,.921,z+.148*s,span-1.433,.197,.079,WARN,0);
      }
    }
  }
  for (const s of [-1,1]) wallEnd(g,l,t,h,s);
  alongWall(g,first,w,d);
}

// A local face from the station, modelled into the maintenance panel.
// Two raised eyes, two cheek lights and a folded smile sit on the same batch.
function meter(g,x,y,z,side) {
  const at=(u,v,d,w,h,c,tilt=0)=>{
    const p=box(g,x+u*side,y+v,z+side*d,w,h,.094,c,0);
    p.rotation.z=tilt*side;
  };
  box(g,x,y,z,2.6,1.7,.33,RIB,.175);
  box(g,x,y,z+side*.125,2.25,1.343,.189,INSET,.105);
  for (const s of [-1,1]) {
    at(.52*s,.096,.219,.157,.396,LAMP);
    at(.745*s,-.162,.22,.259,.106,TIP);
    at(.107*s,-.222,.235+.006*s,.213,.114,LAMP,.61*s);
  }
}

// Oversized dials read from the ramp.
function gauge(g, x, y, z, yaw, r) {
  const face = (dist,rad,c) => {
    const part = cylinder(g,x+Math.sin(yaw)*dist,y,z+Math.cos(yaw)*dist,rad,.105,c,16);
    part.rotation.set(Math.PI/2,yaw,0,"YXZ");
    part.userData.keepAtRange=true;
  };
  face(0,r,RIM); face(.076,.86*r,CREAM); face(.155,.16*r,TIP);
  const tilt = yaw>1 ? -.72 : .63;
  const arm = box(g,x+Math.sin(yaw)*.144-Math.cos(yaw)*Math.sin(tilt)*.286*r,y+Math.cos(tilt)*.286*r,
    z+Math.cos(yaw)*.144+Math.sin(yaw)*Math.sin(tilt)*.286*r,.103,.73*r,.045,INSET,0);
  arm.rotation.set(0,yaw,tilt,"YXZ");
  arm.userData.keepAtRange=true;
}

// Glass wrap and green brow on the twin checkpoint cabins. The lamps
// over the service hatches sit just inside the bevel of the canopy.
export function gatehouse(g,w,h,d) {
  const ledge = h-2.53;
  plinth(g,w,d,-1.6,1.2,.65,.14,h);
  shell(g,w-.2,d-.2,1.04,ledge-.28,.51,IVORY,0,h);
  shell(g,w-.06,d-.06,1.18,1.37,.54,TIP);
  shell(g,w+.08,d+.08,ledge-.44,ledge,.56,PINE);
  shell(g,w+.27,d+.27,ledge,ledge+.24,.57,LID);
  shell(g,w-.37,d-.37,ledge+.21,h-.74,.61,GLASS,-.12,h,[ledge+.24,h-.83]);
  shell(g,w+.63,d+.63,h-.82,h-.62,.73,INSET);
  shell(g,w+.6,d+.6,h-.62,h,.74,PEAR,.46);
  for (const s of [-1,1]) {
    plate(g,s*(w/2-.087),(ledge+.975)/2,0,d-1.364,ledge-1.757,s*Math.PI/2,IVORY);
    for (const j of [-1,1]) {
      box(g,s*(w*.5-.66),ledge*.5,j*(d*.5-.54),.49,ledge-.27,1.11,RIB,0);
      box(g,s*(w*.5-.66),2.23,j*(d*.5-.03),.43,.92,.11,WARN,0);
      box(g,s*(w*.5-.64),h-1.51,j*(d*.5-.61),.86,1.62,.86,PINE,0);
    }
    for (const j of [-1,0,1]) {
      box(g,j*w*.218,h-1.51,s*(d*.5-.099),.12,1.66,.27,CREAM,0);
      box(g,s*(w*.5-.099),h-1.51,j*d*.218,.27,1.66,.12,CREAM,0);
    }
    // A sealed service panel on both faces. The route runs beside
    // this booth, so keep its centre seam pale and its lamps off.
    box(g,0,1.44,s*(d*.5-.061),3.08,3.18,.32,BASE,0);
    box(g,0,1.3,s*(d*.5+.085),2.58,3.17,.165,IVORY,0);
    box(g,0,1.41,s*(d*.5+.15),.052,3.04,.111,IVORY,0);
    for(const j of [-1,1]) box(g,j*.63,2.05,s*(d*.5+.168),.91,.53,.148,STEEL,.073);
    box(g,0,3.28,s*(d*.5+.037),3.55,.32,.78,TIP,0);
    box(g,0,3.968,s*(d*.5-.05),2.2,.66,.279,PINE,.08);
    for (let k=0;k<3;k++){
      const x=(k-1)*.56*s,z=s*(d*.5+.091);
      cylinder(g,x,3.967,z,.201,.129,RIM,10).rotation.x=TAU/4;
      cylinder(g,x,3.967,z+s*.067,.153,.106,[TIP,FLAX,PEAR][k],10).rotation.x=TAU/4;
      box(g,x,4.166,z+s*.09,.409,.056,.283,RIM,0).rotation.x=s*.138;
    }
    box(g,0,3.113,s*(d*.5+.288),1.25,.127,.124,RIM,0);
    box(g,s*(w*.5-.08),2.85,0,.18,2.41,2.62,PINE,.15);
    gauge(g,s*(w*.5+.017),2.86,0,s*Math.PI/2,.88);
    const x=s*(w/2+.129);
    pipe(g,[[x,.482,-1.753],[x,2.614,-1.753],[x,2.816,-1.44],[x,2.84,-.699]],.083,RIB);
    for(const y of [1.121,2.347]) cylinder(g,x,y,-1.753,.122,.142,STEEL,9);
    for(const j of [-1,1]){
      const u=1.267*j, edge=s*(d/2+.26);
      beam(g,[u,2.763,edge-s*.207],[u,3.197,edge+s*.103],.095,RIM,0);
      box(g,u*.257,1.378,edge-.037*s,.079,.434,.097,STEEL,0);
      box(g,1.293*j,.428,edge-.076*s,.213,.829,.127,RIM,0);
    }
  }
}

// Mildly bulged enamel pressure tanks. Bottoms are square to match the
// kerb. The return pipe is captured in the same batch as the vessel.
export function bastion(g,w,h,d,color) {
  const r=Math.min(w,d)*.5, tall=h>7;
  const drum=(a,b,rad,c,r2=rad)=>cylinder(g,0,(a+b)/2,0,rad,b-a,c,16,r2);
  plinth(g,w,d,-1.41,.94,.384,.07,h);
  shell(g,w-.1,d-.1,.94,1.17,.56,RIB);
  drum(1.16,h-1.16,r*.899,tall?(color===LID?LID:JACKET):LID);
  for (const y of [1.37,h-1.3]) drum(y-.133,y+.133,r*.941,tall && color!==LID?RIB:TIP);
  drum(h-1.16,h-.55,r*.908,COIL,r*.802);
  drum(h-.55,h-.24,r*.808,LID,r*.46);
  drum(h-.24,h,r*.38,STEEL);
  const top=h-1.043;
  // A rolled inspection rail is bolted through the shoulder flange,
  // with a catwalk shutter and a twin return running to the valve.
  drum(top-.136,top-.029,r,INSET);
  drum(top-.046,top+.061,r*1.016,STEEL);
  cylinder(g,0,h+.041,0,r*.347,.172,RIM,14,r*.26);
  for(let i=0;i<10;i++){
    const a=TAU*i/10, x=Math.sin(a)*r*.968,z=Math.cos(a)*r*.968;
    box(g,x,top+.393,z,.069,.819,.071,RIM,0);
    beam(g,[x,top+.764,z],[Math.sin(a+TAU/10)*r*.968,top+.764,
      Math.cos(a+TAU/10)*r*.968],.086,FLAX,0);
    beam(g,[x,top-.091,z],[x*.893,top-.575,z*.893],.082,RIM,0);
  }
  for(let i=0;i<12;i++){
    const a = TAU*i/12;
    box(g,Math.sin(a)*r*.898,h/2,Math.cos(a)*r*.898,.128,h-2.57,.11,tall?RIB:STEEL,0).rotation.y=a;
  }
  drum(h*.54-.25,h*.54+.25,r*.928,tall && color!==LID?SIGNAL:TIP);
  for(const s of [-1,1]) {
    const x=s*.707*r;
    pipe(g,[[x,.6,x],[x,h-1.3,x],[x,h-.42,x],[x*.82,h-.24,x*.82],[x*.6,h-.26,x*.6]],
      .19,tall?TIP:STEEL);
    for(const y of [1.65,h-1.56]) cylinder(g,x,y,x,.262,.157,SIGNAL,10);
    if(tall) meter(g,0,h*.54,s*(r*.94),s);
    else gauge(g,0,h*.54,s*(r*.935),s>0?0:Math.PI,.662);
    const x1=s*r*.894;
    // Sight tube between two compression fittings on the tank side.
    box(g,x1,h/2,0,.189,h-3.662,.485,RIM,0);
    cylinder(g,x1+s*.097,h/2,0,.071,h-3.897,LAMP,7);
    for(const j of [-1,1]){
      const y=h/2+j*(h-3.98)*.5;
      cylinder(g,x1+s*.097,y,0,.134,.113,TIP,8);
      box(g,x1+s*.073,y,0,.178,.158,.467,STEEL,0);
    }
    for(let j=0;j<7;j++) box(g,x1+s*.112,2.281+j*(h-4.55)/6,.176,.054,.042,.113,LID,0);
    const z1=s*r*.911, level=1.989;
    cylinder(g,0,level,z1,.381,.328,STEEL,10).rotation.x=TAU/4;
    cylinder(g,0,level,z1+s*.207,.114,.381,RIM,8).rotation.x=TAU/4;
    mesh(new THREE.TorusGeometry(.349,.054,5,16),material(TIP),g,[0,level,z1+s*.403]);
    for(const k of [0,1,2])
      box(g,0,level,z1+s*(.389+.014*k),.649,.068,.067,TIP,0).rotation.z=k*TAU/6;
  }
}

// Open rolled lip, dark refractory lining and an inspection walk on
// the taller stack. The ladder follows the taper down to the flashing.
function flue(g,x,roof,top,tall){
  const turn=(points,paint,n=16)=>{
    const path=points.map(([r,y])=>new THREE.Vector2(r,y));
    mesh(new THREE.LatheGeometry(path,n),material(paint),g,[x,0,0]);
  };
  turn([[.824,top-.484],[.913,top-.419],[1.027,top-.321],[1.037,top-.149],[.946,top-.079],
    [.95,top],[.771,top]],RIM);
  turn([[.771,top],[.768,top-.409],[.025,top-.411]],INSET);
  turn([[1.044,top-.259],[1.044,top-.208]],LID);
  if(!tall)return;
  const level=top-2.273, z=-1.553;
  turn([[1.012,level-.126],[1.493,level-.126],[1.493,level],[.976,level]],RIM);
  turn([[1.475,level+.778],[1.475,level+.862],[1.414,level+.864],[1.411,level+.784]],FLAX);
  turn([[1.465,level+.387],[1.465,level+.442],[1.412,level+.443]],STEEL);
  for(let i=0;i<8;i++){
    const a=(i+.5)*TAU/8,u=Math.sin(a),v=Math.cos(a);
    box(g,x+1.445*u,level+.394,1.445*v,.096,.88,.096,RIM,0).rotation.y=a;
    beam(g,[x+.951*u,level-.58,.951*v],[x+1.417*u,level-.091,1.417*v],.087,RIB,0);
  }
  const rise=level-roof, foot=roof+.017;
  for(const s of [-1,1]){
    const u=x+s*.391;
    cylinder(g,u,foot+.054,z,.117,.161,STEEL,8);
    cylinder(g,u,foot+(rise+.696)/2,z,.054,rise+.759,RIB,7);
    for(const y of [foot+.473,level-1.436,level-.093]) beam(g,[u,y,z],[u,y,-.899],.077,STEEL,0);
    pipe(g,[[u,foot+.111,z],[u,foot+.082,z-.459],[u,foot+.042,z-.725],
      [u-.517,foot+.042,z-.819]],.068,RIM);
  }
  for(let y=foot+.284;y<level+.349;y+=.336) box(g,x,y,z,.788,.052,.05,LID,0);
}

export function chimneys(g,w,h,d) {
  const roof = h*.58;
  plinth(g,w,d,-1.42,.89,.64,.15,h);
  shell(g,w-.2,d-.2,.84,roof-2.86,.63,SIGNAL);
  shell(g,w+.11,d+.11,roof-3.44,roof-3.06,.71,TIP);
  shell(g,w-.04,d-.04,roof-3.04,roof-.98,.55,GLASS,0,h,[roof-3.04,roof-.98]);
  shell(g,w+.33,d+.33,roof-.994,roof-.61,.68,RIM);
  shell(g,w+.32,d+.32,roof-.61,roof,.66,TIP,.48);
  for(const s of [-1,1]){
    // Riveted yellow boiler shields beneath the control room.
    plate(g,0,(roof-2.56)*.5,s*(d*.5-.071),w-1.39,roof-4.297,s>0?0:Math.PI,SIGNAL);
    plate(g,s*(w*.5-.071),(roof-2.56)*.5,0,d-1.379,roof-4.297,s*Math.PI/2,SIGNAL);
    const x = Math.max(1.51,w*.211)*s, top=h+(s<0?-1.8:0);
    const tube=(a,b,r,c,r1=r)=>cylinder(g,x,(a+b)/2,0,r,b-a,c,12,r1);
    tube(roof-.6,roof+1.57,1.49,STEEL,1.21);
    tube(roof+1.17,top-.434,1.11,CREAM,.86);
    for (let i=0;i<3;i++) {
      const f=i/3, y=roof+1.54+(top-roof-1.54)*f;
      tube(y,y+(top-roof-1.54)/6,1.135-.247*f,TIP,1.104-.247*f);
    }
    // The collar takes the two rising steam lines. Short upper bands
    // break the flat meeting of the vermilion strip and the funnel cap.
    for(const a of [roof+.29,roof+1.067,top-.64]) tube(a,a+.087,a>top-1?.968:1.457,RIM);
    pipe(g,[[x,roof+.251,1.381],[x,roof+.72,1.629],[x,roof+2.22,1.598],
      [x,roof+2.634,1.399],[x,roof+2.668,.953]],.098,RIB);
    cylinder(g,x,roof+1.701,1.613,.131,.153,SIGNAL,10);
    flue(g,x,roof,top,s>0);
    const z=s*d*.49;
    box(g,0,roof-2,z,.19,2.31,.31,STEEL,0);
    for(const j of [-1,1]) {
      const u=j*w*.32;
      box(g,u,roof-2,z,.29,2.21,.34,RIM,0);
      pipe(g,[[u,-.19,z],[u,4.86,z],[u,5.85,z],[u*.91,6.2,z],[u*.56,6.3,z],[u*.44,6.4,z*.78]],
        .245,COIL);
      for(const y of [1.31,4.28]) cylinder(g,u,y,z,.306,.157,RIB,10);
    }
    for(const k of [-1,1]){
      const q=s*(w*.5-.032), z=k*d*.339;
      box(g,q,3.146,z,.117,5.42,.308,TIP,0);
      box(g,q,1.028,z,.253,.467,.369,RIM,0);
      box(g,q,5.73,z,.242,.124,.376,RIB,0);
      beam(g,[q,5.756,z],[q+s*.24,roof-3.289,z*.724],.129,STEEL,0);
      box(g,q,roof-1.999,z,.241,2.113,.188,RIM,0);
    }
    box(g,s*w*.514,3.716,0,.156,3.7,d*.543,COIL,0);
    for(let j=-3;j<=3;j++) box(g,s*(w*.5+.169),3.729+j*.412,0,.194,.221,d*.517,STEEL,0).rotation.z=s*.264;
    const hood=s*(w/2+.162);
    box(g,hood,5.554,0,.748,.191,d*.601,RIB,0).rotation.z=-s*.165;
    box(g,hood,1.899,0,.512,.168,d*.578,RIM,0);
    for(const j of [-1,1]){
      const a=j*d*.276;
      box(g,hood,3.751,a,.267,3.549,.116,RIB,0);
      beam(g,[hood-s*.041,1.192,a],[hood+s*.159,1.843,a],.112,STEEL,0);
      beam(g,[hood,5.572,a],[hood,roof-3.262,j*.426],.122,STEEL,0);
    }
    box(g,0,3.11,s*d*.475,2.97,3.08,.44,RIM,0);
    for(let i=0;i<7;i++) box(g,0,2+i*.36,s*d*.507,2.68,.21,.32,STEEL,0);
    const r=s*(d/2+.276), walk=roof-3.176;
    box(g,0,walk,r,w-1.01,.132,.624,INSET,0);
    box(g,0,walk-.072,r+s*.303,w-1.077,.109,.082,SIGNAL,0);
    for(const j of [-1,0,1]) {
      const a=j*(w/2-.649);
      beam(g,[a,walk-.422,r-s*.287],[a,walk-.058,r+s*.253],.091,RIM,0);
      box(g,a,walk+.413,r+s*.262,.077,.988,.078,LID,0);
    }
    for(const y of [walk+.419,walk+.878]) box(g,0,y,r+s*.263,w-1.179,.048,.06,STEEL,0);
    gauge(g,0,5.464,s*d*.505,s>0?0:Math.PI,.58);
    box(g,0,6.123,s*d*.509,1.466,.112,.411,STEEL,0);
    for(const j of [-1,1]){
      const a=1.408*j;
      box(g,a,3.135,s*d*.513,.172,3.266,.212,RIB,0);
      box(g,a,2.235,s*d*.534,.117,.956,.113,WARN,0);
    }
    box(g,0,4.719,s*d*.516,3.105,.169,.516,RIM,0);
    box(g,0,1.556,s*d*.511,3.105,.163,.411,RIM,0);
  }
  // The short chimney's service side carries the flue inspection ladder.
  const a=-.565, z=-d/2-.681, y=roof-3.099;
  for(const s of [-1,1]) {
    const u=a+s*.366;
    cylinder(g,u,y/2,z,.046,y,STEEL,7);
    for(const t of [.926,y*.61,y-.126]) beam(g,[u,t,z],[u,t,z+.673],.069,LID,0);
  }
  for(let i=0;i<y/.316;i++) box(g,a,.292+.316*i,z,.741,.041,.047,LID,0);
}
