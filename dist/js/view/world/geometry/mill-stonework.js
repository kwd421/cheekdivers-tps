// Mill coordinates: the shaft is 27 cm east of the ridge. The recesses in
// the wheel pit and the offset roof lantern are part of the static casting.
import { box, cylinder, beam } from "../../../engine/world/geometry/primitives.js";
import { panel, pipe, sheet, plate, standingSeam } from "./citadel.js";
import { face, pressing, hatch, stud, RIGHT } from "./field-cladding.js";
import { BASE, CAP, IVORY, RIM, DEEP, INSET, STEEL, LID, SIGNAL, FRAME, GLASS, YARD, PLATE } from "./factory-paint.js";

const slate=["#706858","#827863","#9f967e","#817a69"];
const spring=.121;
const arch=(a,out=0)=>[.27+(1.071+out)*Math.cos(a), spring+(.465+out)*Math.sin(a)];

// Flat segmental arch. Blocks narrow into the opening, and the radial
// joints carry through the thickness of the wall. Grate behind the arch
// rather than a flat black shape in front of a complete wall.
export function wheelPit(g) {
  box(g,0,1.961,-.47,4.98,2.118,3.56,IVORY,0);
  box(g,0,.452,-.812,5.192,.931,3.023,BASE,0);
  const span=Math.PI/13;
  const path=[[-2.48,.054],[-.801,.054]];
  for(let j=13;j>=0;j--) path.push(arch(span*j));
  path.push([1.341,.054],[2.48,.054],[2.48,.967],[-2.48,.967]);
  pressing(g,0,0,.973,path,.682,BASE);
  for(let j=0;j<13;j++) {
    const a=j*span+.009,b=(j+1)*span-.009,k=j===6?.217:.172;
    const faceZ=1.365+.011*Math.cos(71*j)+(j===6?.014:0);
    pressing(g,0,0,faceZ-.213,[arch(a),arch(b),arch(b,k),arch(a,k)],.426,
      j===6?CAP:slate[(j*3+1)%4]);
  }
  for(let j=-5;j<=5;j++){
    const x=.27+j*.188, h=.138+.502*Math.sqrt(1-(j*.175)**2);
    box(g,x,h*.5,.931,.042,h,.091,INSET,0);
  }
  box(g,.27,.124,.88,2.116,.268,.468,"#373f43",0);
  for(const s of [-1,1]) {
    const edge=.27+s*1.204;
    for(let j=0;j<3;j++){
      const width=Math.abs(s*2.625-edge)/2;
      for(let i=0;i<2;i++){
        const x=edge+s*(i+.5)*width;
        panel(g,x,.01+j*.284,1.292,width-.014,.177,.268,.024,
          j===0?"#5b6554":slate[(j*3+i+(s+1))%4]);
      }
    }
    const u=.27+s*1.34;
    panel(g,u,.251,1.261,.223,.214,.67,.036,YARD.STONE);
    panel(g,u,.878,1.255,.284,.219,.091,.033,CAP);
  }
  box(g,0,.739,-2.299,5.221,.211,.131,CAP,0);
  box(g,0,.504,-2.247,5.197,.296,.214,BASE,0);
}

// A vented monitor with flashing straddles the tiles. There is a cool
// skylight on the west and a bank of projecting exhaust louvres on the east.
// The pulley hangs clear of the race. A cantilevered repair bay lets
// the millwright lift the shaft bearings above the wheel walk.
function hoist(g,clay) {
  const x=-1.906, back=-.381, front=1.792, depth=front-back, mid=(back+front)*.5;
  const gable=[[-.814,3.017],[.814,3.23],[.814,5.94],[.484,6.309],[0,6.623],[-.484,6.309],[-.814,5.94]];
  pressing(g,x,0,mid,gable,depth,YARD.CLAY);
  panel(g,x,3.286,1.413,1.851,.933,.186,.099,FRAME);
  for(const s of [-1,1]) {
    const a=x+s*.738;
    box(g,a,4.669,1.813,.128,2.623,.181,FRAME,0);
    beam(g,[a,4.548,1.882],[x+s*.166,5.47,2.921],.113,STEEL,0);
    beam(g,[a,2.847,1.244],[a,3.371,1.759],.148,FRAME,0);
    face(g,x+s*.811,0,mid,s*RIGHT,()=>{
      plate(g,0,4.719,.008,depth-.111,2.012,0,SIGNAL);
      for(const u of [-.969,.967]) box(g,u,4.671,.023,.142,2.543,.106,FRAME,0);
      hatch(g,0,4.921,.052,1.729,1.169,.091,.125,FRAME);
      hatch(g,0,4.916,.092,1.501,.952,.111,.069,GLASS);
      for(const u of [-.409,0,.409]) box(g,u,4.935,.159,.061,.984,.057,IVORY,0);
      box(g,0,4.991,.145,1.556,.066,.071,IVORY,0);
    });
  }
  for(const z of [back,front]) face(g,x,0,z,z===back?Math.PI:0,()=>{
    hatch(g,0,4.428,.018,1.36,1.936,.102,.073,DEEP);
    for(const s of [-1,1]) {
      const a=s*.303;
      plate(g,a,4.439,.074,.567,1.828,0,SIGNAL);
      beam(g,[a+s*.26,5.173,.103],[a-s*.249,3.733,.103],.083,FRAME,0);
      for(const v of [3.698,5.134]) box(g,a,v,.119,.551,.111,.076,FRAME,0);
      stud(g,s*.111,4.277,.115,.053,RIM);
    }
    hatch(g,0,5.815,.039,1.216,.548,.087,.084,INSET);
    for(let j=0;j<4;j++) box(g,0,5.64+.119*j,.114,1.056,.065,.127,STEEL,0).rotation.x=-.36;
  });
  const ridge=[[-1.043,5.83],[-.596,6.347],[0,6.744],[.596,6.347],[1.043,5.83]];
  const arc=dy=>ridge.map(([u,y])=>[u,y+dy]);
  pressing(g,x,0,mid,[...ridge,...arc(-.168).reverse()],depth+.741,clay);
  face(g,x,0,mid,RIGHT,()=>standingSeam(g,0,0,depth+.748,arc(.012),clay,PLATE.iron));
  for(const s of [-1,1]) {
    const edge=dy=>arc(dy).map(([u,y])=>[u*1.028,y]);
    pressing(g,x,0,mid+s*(depth+.809)/2,[...edge(.033),...edge(-.154).reverse()],.144,IVORY);
    cylinder(g,x,6.729,mid+s*1.492,.117,.235,FRAME,10).rotation.x=RIGHT;
  }
  // Pulley cheeks, belayed rope, lower block and hook.
  box(g,x,5.432,2.491,.195,.203,1.856,FRAME,0);
  for(const s of [-1,1]) {
    box(g,x+s*.099,5.29,3.212,.071,.4,.205,STEEL,0);
    cylinder(g,x+s*.122,5.131,3.213,.164,.059,RIM,12).rotation.z=RIGHT;
    cylinder(g,x+s*.136,5.131,3.213,.073,.102,SIGNAL,10).rotation.z=RIGHT;
    cylinder(g,x+s*.071,4.331,3.217,.024,1.55,BASE,7);
  }
  hatch(g,x,3.604,3.218,.249,.315,.189,.058,SIGNAL);
  pipe(g,[[x,3.519,3.211],[x,3.415,3.211],[x-.104,3.276,3.211],
    [x-.042,3.194,3.211],[x+.069,3.231,3.211],[x+.113,3.316,3.211]],.038,STEEL);
}

export function turbineLantern(g,clay) {
  hoist(g,clay);
  const mid=-1.051;
  for(const s of [-1,1]) {
    const profile=[[0,4.579],[.967,4.067],[1.176,4.123],[1.144,4.239],[.854,4.491],
      [.814,5.155],[.62,5.283],[0,5.297]];
    pressing(g,0,0,mid,profile.map(([x,y])=>[s*x,y]),1.615+s*.024,DEEP);
    face(g,s*.848,0,mid,s*RIGHT,()=>{
      hatch(g,0,4.896,0,1.491,.671,.103,.059,FRAME);
      hatch(g,0,4.897,.071,1.319,.537,.073,.044,s===1?INSET:GLASS);
      if(s===1) for(let j=0;j<4;j++){
        const y=4.671+.125*j;
        sheet(g,0,.097,1.211,[[0,y+.125],[.153,y+.036],[.171,y-.012],[.001,y+.059]],LID);
      } else for(const u of [-.39,0,.39]) box(g,u,4.876,.137,.048,.595,.077,IVORY,0);
      for(const v of [-.699,.699]) stud(g,v,4.899,.079,.041,SIGNAL);
    });
    const cover=panel(g,.506*s,5.165,mid,1.15,2.012+s*.026,.164,.086,clay);
    cover.rotation.z=-s*.396;
    for(const z of [mid-.971,mid+.971]){
      if(s===1) {
        pressing(g,0,0,z,[[-1.117,4.879],[0,5.288],[1.117,4.879],[1.089,5.04],[0,5.446],[-1.089,5.04]],.156,FRAME);
        pressing(g,0,0,z,[[-1.123,4.996],[0,5.422],[1.123,4.996],[1.148,5.058],[0,5.501],[-1.148,5.058]],.169,SIGNAL);
      }
      box(g,.683*s,4.886,z*.93+mid*.07,.108,.526,.148,FRAME,0);
    }
    const side=mid+s*.81;
    pressing(g,0,0,side,[[-.82,4.321],[0,4.795],[.82,4.321],[.807,5.041],[0,5.362],[-.807,5.041]],.096,FRAME);
    face(g,0,0,side,s===1?0:Math.PI,()=>{
      hatch(g,0,5.004,.05,1.229,.295,.092,.05,IVORY);
      for(let j=-2;j<=2;j++) hatch(g,j*.211,5.009,.112,.103,.208,.051,.037,RIM);
    });
  }
  cylinder(g,0,5.519,mid,.111,2.18,FRAME,12).rotation.x=RIGHT;
  for(const z of [-1.587,-.594]){
    pipe(g,[[-1.091,4.212,z],[-1.251,4.266,z],[-1.406,4.118,z],[-2.17,3.633,z],[-2.621,3.315,z]],.053,STEEL);
  }
}
