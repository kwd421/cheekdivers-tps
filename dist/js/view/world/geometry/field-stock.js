// Service items on the flat pads share the carpenter's actual logs and
// the field finish. Damage removes the rack and the secured load together.
import * as THREE from "three";
import { box, cylinder, beam, mesh } from "../../../engine/world/geometry/primitives.js";
import { material } from "../../../engine/world/materials.js";
import { PLATE } from "./factory-paint.js";
import { R41 as P } from "./garrison-paint.js";
import { face, pressing, RIGHT } from "./field-cladding.js";
import { unstrap } from "./load-failure.js";

// The bark, narrow cambium and pale cut follow the same lobed section.
// Small variations in radius and radial splits persist at either end.
export function timberLog(p,x,y,z,r,length,wood,bark,phase,standing=false, detail=19) {
  const n=standing ? 32 : detail, form=new THREE.CylinderGeometry(r,r,length,n,detail<19?2:6,true);
  const {position,uv}=form.attributes;
  const radius=(a,u)=>r*(.979+.036*Math.sin(5*a+u+phase)+.021*Math.cos(8*a-2*u)+.017*Math.cos(3*a+phase));
  const part=(geometry,paint,tile)=>{
    const m=mesh(geometry,material(paint),p,[x,y,z]);
    if(!standing) m.rotation.z=Math.PI/2;
    m.userData.print=tile;
  };
  for(let i=0;i<position.count;i++) {
    const a=2*Math.PI*uv.getX(i),q=radius(a,uv.getY(i));
    position.setX(i,q*Math.sin(a));
    position.setZ(i,q*Math.cos(a));
  }
  form.computeVertexNormals();
  part(form,bark,PLATE.bark);
  for(const sign of [-1,1]) {
    const end=new THREE.CircleGeometry(r,n), rim=new THREE.RingGeometry(.864*r,r,n);
    for(const g of [end,rim]){
      const v=g.attributes.position;
      for(let i=0;i<v.count;i++) {
        const a=2*Math.PI*(g===end ? i-1 : i%(n+1))/n, outer=g===rim && i>n;
        const q=g===end && !i ? 0 : radius(a,sign>0 ? 1 : 0)*(outer ? 1 : .874);
        const u=Math.sin(a), w=Math.cos(a);
        v.setXYZ(i,q*u,sign*(length*.5+(g===end ? .001 : .002)),q*w);
        g.attributes.uv.setXY(i,.5+.493*q*u/r,.5+.493*q*w/r);
      }
      if(sign<0) {
        const index=g.index.array;
        for(let j=0;j<index.length;j+=3) [index[j+1],index[j+2]]=[index[j+2],index[j+1]];
      }
      g.computeVertexNormals();
      part(g,g===end ? wood : bark,g===end ? PLATE.end : PLATE.bark);
    }
    const crack=new THREE.Shape([[-.05,.904],[.014,.378],[.038,.62],[.157,.448],[.028,.734],[.052,.904]]
      .map(([u,v])=>new THREE.Vector2(u*r,v*r)));
    const g=new THREE.ShapeGeometry(crack);
    g.rotateX(-sign*Math.PI/2);
    g.rotateY(phase+sign*.517);
    g.translate(0,sign*(length*.5+.005),0);
    part(g,bark,PLATE.bark);
  }
}

function pallet(g,w,d) {
  for(const s of [-1,1]) {
    const z=s*(d/2-.136);
    box(g,0,.116,z,w,.223,.242,P.carbon,0);
    box(g,0,.196,z,w-.138,.11,.254,P.grey,0);
    for(const x of [-1.167,1.167]){
      box(g,x,.102,z+s*.135,.454,.203,.065,P.rubber,0);
      box(g,x,.127,z+s*.161,.348,.092,.034,P.armour,0);
    }
    box(g,s*2.647,.135,.011,.269,.308,d-.102,P.armour,0);
  }
  for(let i=0;i<5;i++){
    const m=box(g,0,.303,(i-2)*(d-.156)/5,w-.299,.105,(d-.201)/5,"#907767",0);
    m.userData.print=PLATE.board;
  }
}

export function timberBay(g,w,h,d) {
  pallet(g,w,d);
  // The lower runners fit two layers and one loose top log, left
  // staggered so the circular cut ends show through the side stakes.
  for(let j=0;j<3;j++) for(let i=0;i<3-j;i++) {
    const first=g.children.length;
    timberLog(g,0,.679+j*.552,(i-1+j*.5)*.651,.327,
      w-.303-.303*Math.cos(2*i+4*j),i%2?"#d1ab78":"#bb985d","#82613d",j+5*i,false,12);
    const s=i===0?-1:1;
    unstrap(g,first,{move:[s*(j+.5),s*(.593+.421*j)],rot:[s*(j+.18),.334*Math.cos(i*7+j*3),.031],
      size:[.671,1,1],flight:.458+.187*j+.053*i});
  }
  for(const s of [-1,1]){
    const x=s*1.939;
    for(const v of [-1,1]){
      const z=v*(d*.5-.084);
      box(g,x,.809,z,.22,1.331,.142,P.housing,0);
      box(g,x,.356,z,.318,.386,.182,P.armour,0);
      box(g,x,1.284,z,.234,.11,.151,P.ceramic,0);
      beam(g,[x,1.021,z],[x,2.068,.163*v],.122,P.felt,0);
      box(g,x,1.184,z*.883,.159,.202,.118,P.hinge,0).rotation.x=-v*.647;
    }
    box(g,x,2.092,0,.115,.081,.381,P.felt,0);
  }
}

// Sweep an open duct with real thickness and raised flanges around X.
function duct(g,y,z,profile,paint,count=16) {
  const geo=new THREE.LatheGeometry(profile.map(([x,r])=>new THREE.Vector2(r,x)),count);
  geo.rotateZ(-RIGHT);
  return mesh(geo,material(paint),g,[0,y,z]);
}

export function penstocks(g,w,h,d) {
  pallet(g,w,d);
  const first=g.children.length;
  const a=w*.5-.099,r=1.007;
  duct(g,1.386,0,[[-a,r],[a,r],[a,.883]],P.housing);
  duct(g,1.386,0,[[a,.883],[-a,.883],[-a,r]],P.rubber);
  unstrap(g,first,{move:[-.586,.681],rot:[-.048,-.328,-.037],size:[.7,.233,.792],flight:.547});
  for(const s of [-1,1]){
    const collar=g.children.length;
    const x=s*(a-.136);
    duct(g,1.386,0,[[x-.117,.997],[x-.102,1.064],[x+.089,1.064],[x+.104,.996]],P.hinge);
    for(let i=0;i<12;i++){
      const angle=(i+.13)*Math.PI/6;
      cylinder(g,x,1.386+.957*Math.cos(angle),.957*Math.sin(angle),.051,.335,P.zinc,6).rotation.z=RIGHT;
    }
    const j=s*1.742;
    duct(g,1.386,0,[[j-.166,.956],[j-.142,1.042],[j+.14,1.042],[j+.172,.975]],P.armour);
    unstrap(g,collar,{move:[s*.806,s*1.047],rot:[-.169,.409*s,1.62*s],size:[.33,.646,.797],flight:s>0?.632:.733});
    for(const v of [-1,1]){
      beam(g,[j,.248,v*1.039],[j,1.131,v*.91],.221,P.grey,0);
      box(g,j,.456,v*1.069,.322,.231,.154,P.carbon,0);
    }
  }
  duct(g,1.386,0,[[-.287,1.002],[-.223,1.022],[.206,1.022],[.284,1.002]],P.ceramic);
}

// Newsprint comes on end with a crimped edge protector. Follow the
// facets of the roll with its steel bands, including the upper cross.
export function newsprint(g,w,h,d) {
  pallet(g,w,d);
  for(let j=0;j<3;j++) face(g,(j-1)*1.864,.366,0,[.077,-.529,.693][j],()=>{
    const first=g.children.length;
    const top=[1.837,1.48,1.72][j];
    const kraft=["#c7966b","#ac7c58","#b58862"][j];
    // The middle reel is already open. The end grain and hollow
    // cardboard tube are visible from the press and when it tips over.
    const edge=j===1?.508:.169;
    const wrap=(coat,path,n=22)=>{
      const form=new THREE.LatheGeometry(path.map(([r,y])=>new THREE.Vector2(r,y)),n);
      mesh(form,material(coat),g);
    };
    wrap(kraft,[[.172,0],[.83,0],[.83,top-edge],[.818,top-edge+.048],[.78,top-edge+.064]],18);
    wrap("#f7f2dc",[[.787,top-edge],[.787,top+.021],[.756,top+.037],[.201,top+.037],
      [.201,top-edge*.47]]);
    wrap("#bd895a",[[.196,top],[.196,top+.063],[.153,top+.063],[.153,top-.023]]);
    wrap("#4d3741",[[.153,top-.023],[.153,.039],[.172,0]]);
    for(const r of [.745,.621,.411]) wrap("#deccae",[[r,top+.043],[r-.014,top+.043]]);
    for(const y of [.021,.25,top-edge-.063]) wrap(y>.1?P.felt:"#87624a",
      [[.825,y-.017],[.842,y],[.842,y+.034],[.821,y+.05]],18);
    for(const s of [-1,1]) {
      box(g,s*.381,top+.054,0,.051,.041,1.518,P.armour,0);
      for(const t of [-1,1]) box(g,s*.381,top*.5,.728*t,.044,top+.092,.032,P.armour,0);
    }
    face(g,0,top*.585,0,Math.PI/18,()=>{
      box(g,0,0,.819,.248,.429,.028,P.ivory,0);
      box(g,-.038,-.091,.839,.108,.096,.02,P.plum,0);
      for(let i=0;i<6;i++) box(g,(i-2.5)*.033,.076,.841,i%3?.012:.026,.136,.018,P.rubber,0);
    });
    const s=j===1?-1:1;
    unstrap(g,first,{move:[(j-1)*.592,s*(1.291+j*.343)],rot:[s*(1.53+j*.047),.532*j-.491,.019],
      size:[.969,.863,.49+.032*j],flight:[.611,.773,.725][j]});
  });
}

export function spools(g,w,h,d) {
  pallet(g,w,d);
  for(const sign of [-1,1]) face(g,1.44*sign,1.248,0,0,()=>{
    const first=g.children.length;
    const r=sign<0?.793:.614;
    const layers=[];
    for(let i=0;i<=10;i++) layers.push([i*.176-.88,r-.047],[i*.176-.803,r],[i*.176-.736,r-.004]);
    duct(g,0,0,layers,P.rubber,12);
    cylinder(g,0,0,0,r-.031,2.239,P.seal,12).rotation.z=RIGHT;
    for(const s of [-1,1]){
      const x=s*1.11;
      cylinder(g,x,0,0,.951,.116,P.grey,16).rotation.z=RIGHT;
      cylinder(g,x+s*.057,0,0,.815,.069,P.carbon,16).rotation.z=RIGHT;
      cylinder(g,x+s*.139,0,0,.297,.227,P.zinc,10).rotation.z=RIGHT;
      cylinder(g,x+s*.188,0,0,.182,.168,P.plum,10).rotation.z=RIGHT;
      for(let j=0;j<6;j++){
        const a=j*Math.PI/3+.411*sign;
        beam(g,[x+s*.092,0,0],[x+s*.108,.863*Math.cos(a),.863*Math.sin(a)],.089,P.housing,0);
      }
    }
    unstrap(g,first,{move:[sign*.737,sign*1.111],rot:[.045,.622,sign*1.494],
      size:[.18,.772,.861],flight:sign>0?.743:.669});
    for(const v of [-1,1]) {
      pressing(g,0,-.904,.856*v,[[-.601,0],[.601,0],[.426,.412],[-.404,.412]],.193,P.armour);
      box(g,0,-.638,v*.966,.445,.073,.038,P.ceramic,0);
    }
  });
}
