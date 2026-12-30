// Precast 2 m slabs on graded courts. A sealed expansion joint, a
// worn edge band and the concrete are one opaque, shadow-receiving mesh.
import * as THREE from "three";
import { mesh } from "../../../engine/world/geometry/primitives.js";
import { factoryFinish } from "./factory-paint.js";

const dye = ["#979297","#827e88","#a59da2","#8f8b92","#989397","#847e84"].map(v=>new THREE.Color(v));
const rubber=new THREE.Color("#39323d"), sill=new THREE.Color("#726d75"),
  bevel=new THREE.Color("#bbb4b0"), chalk=new THREE.Color("#ebe5dc"), toe=new THREE.Color("#564f5b");
const deck=new THREE.Color("#575566"), track=new THREE.Color("#827d8b"),
  shoulder=new THREE.Color("#73476b"), trim=new THREE.Color("#c596b6");

// The concrete surface is the actual metre grid. Use a depth bias to
// draw its finish without lifting feet, cargo or a bullet over the slab.
let finish;
function apronFinish() {
  if(finish) return finish;
  const base=factoryFinish();
  finish=base.clone();
  finish.onBeforeCompile=base.onBeforeCompile;
  finish.customProgramCacheKey=base.customProgramCacheKey;
  finish.polygonOffset=true;
  finish.polygonOffsetUnits=-3;
  finish.polygonOffsetFactor=-1;
  return finish;
}

// Pit-mounted axle scale. Three transverse platforms between the two
// worn tyre strips, with a load cell cover at either end of each beam.
function axlePlate(band,edges,alongX) {
  const i=alongX?1:0, j=1-i;
  const side=edges & (alongX?1:2) ? -1 : edges & (alongX?4:8) ? 1 : 0;
  const strip=(u,v,a,b,h,k,c)=>side<0 ? band(i,j,u,v,-b,-a,k,h,c) : band(i,j,u,v,a,b,h,k,c);
  for (const u of [-1,0]) {
    const a=u+.043,b=u+.964;
    if(!side) {
      for(const v of [-1,0]) {
        band(i,j,a,b,v,v+1,.093,.093,deck);
        band(i,j,a,b,v+.13,v+.87,.101,.101,toe);
        for(let n=0;n<5;n++)
          band(i,j,a+.09+n*.163,a+.118+n*.163,v+.179,v+.813,.108,.108,sill);
      }
      continue;
    }
    strip(a,b,-1,-.027,.093,.093,deck);
    strip(a,b,-.027,.035,.093,.063,rubber);
    strip(a,b,-.901,-.088,.106,.106,track);
    for(let n=0;n<6;n++)
      strip(a+.054+n*.151,a+.099+n*.151,-.837,-.155,.115,.115,bevel);
    strip(a,b,.086,.471,.07,.07,rubber);
    strip(a+.078,b-.078,.112,.417,.091,.091,sill);
    for(const x of [a+.143,b-.221]) strip(x,x+.078,.174,.265,.098,.098,bevel);
    strip(u,u+1,.51,.553,.069,.161,toe);
    strip(u,u+1,.553,.717,.161,.161,shoulder);
    strip(u,u+1,.717,.772,.161,.066,sill);
    strip(a+.09,b-.09,.558,.708,.169,.169,u<0?chalk:trim);
  }
}

export function hardstand(root, top, yards) {
  for (const cells of yards) {
    const [[cx,cz]]=cells;
    const points=[],colors=[],coats=[],faces=[];
    let x,z,level;
    function vertex(u,v,y,c,k) {
      points.push(x+u-cx,level+y,z+v-cz);
      colors.push(k*c.r,k*c.g,k*c.b);
      coats.push(.25,.42);
    }
    // Mitred joints close each corner instead of leaving a pinhole of
    // soil between four slabs. Platforms and painted bands stay square.
    function band(i,j,start,end,lo,hi,h1,h2,c,k=1,miter=false) {
      const n=points.length/3;
      const a=miter ? start*lo : start, b=miter ? start*hi : start;
      const t=miter ? end*hi : end, u=miter ? end*lo : end;
      vertex(i*a-j*lo,j*a+i*lo,h1,c,k);
      vertex(i*b-j*hi,j*b+i*hi,h2,c,k*.94);
      vertex(i*t-j*hi,j*t+i*hi,h2,c,k*.94);
      vertex(i*u-j*lo,j*u+i*lo,h1,c,k);
      faces.push(n,n+1,n+3,n+1,n+2,n+3);
    }
    for (const [px,pz,edges,scaleAxis] of cells) {
      x=px; z=pz; level=top(x,z);
      const tint=Math.abs((x*157)^(z*239)),c=dye[tint%dye.length];
      const start=points.length/3;
      for(let j=-1;j<=1;j++) for(let i=-1;i<=1;i++){
        vertex(.968*i,.968*j,0,scaleAxis?rubber:c,1.06-.076*(i*i+j*j)+.022*i);
        if(i<1&&j<1) {
          const m=start+3*(j+1)+i+1;
          faces.push(m,m+3,m+1,m+3,m+4,m+1);
        }
      }
      if(scaleAxis) axlePlate((i,j,a,b,lo,hi,h1,h2,c)=>
        band(i,j,a,b,lo,hi,(h1-.06)*.24,(h2-.06)*.24,c),edges,scaleAxis===2);
      for(let i=-1,j=0,bit=1;bit<16;bit*=2,[i,j]=[-j,i]){
        const outside=edges&bit;
        for(const side of [-1,0]) {
          band(i,j,side,side+1,.968,.986,0,.004,bevel,1,true);
          band(i,j,side,side+1,.986,1,.004,0,outside?sill:rubber,1,true);
          if (!outside || scaleAxis) continue;
          // Worn lane stripe, cut short where the bolt recess breaks it.
          const from=tint%9===0 ? .31 : .017;
          band(i,j,side ? -.646 : from,side ? -from : .646,.783,.863,.006,.006, chalk,.84);
          band(i,j,side ? -.746 : .663,side ? -.663 : .746,.778,.859,.005,.005,toe);
        }
        if (outside && !scaleAxis && tint%4===0) {
          // A flush drainage grate in the outer course.
          for(let k=-8;k<=7;k++) band(i,j,.052*k,.052*(k+1),.454,.659,
            .008,.008,k%2 ? toe : rubber);
        }
      }
    }
    const geo=new THREE.BufferGeometry();
    geo.setAttribute("position",new THREE.Float32BufferAttribute(points,3));
    geo.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
    geo.setAttribute("uv",new THREE.Float32BufferAttribute(coats,2));
    geo.setIndex(faces);
    geo.computeVertexNormals();
    const made=mesh(geo,apronFinish(),root,[cx,0,cz]);
    made.name="Precast apron";
    made.castShadow=false;
  }
}
