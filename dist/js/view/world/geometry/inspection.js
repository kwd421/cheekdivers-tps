// Headquarters entry. The plinth and access level support the overhanging
// watch gallery. The two independent aerial vanes sit on a service spine.
// Sections are baked and fall with the same four-bay frame as the HQ.
import * as THREE from "three";
import { box, beam, cylinder, mesh } from "../../../engine/world/geometry/primitives.js";
import { material } from "../../../engine/world/materials.js";
import { shell, panel, plate, pipe } from "./citadel.js";
import { face, hatch, pressing, stud, grille, RIGHT } from "./field-cladding.js";
import { R41 as P } from "./garrison-paint.js";

export const AERIAL_BASE=6.79;

// Cracked insulating rubbers, unlit transmitter rails and the sheared
// aerial. The long sections rest on the broken side walls, off the path.
export function foldedAerial(g) {
  for(const s of [-1,1]){
    const start=g.children.length;
    const edge=[[-.82,.03],[-.94,.26],[-.53,.437],[-.18,.327],
      [.295,.604],[.45,.487],[.743,.668],[.77,.316],[.511,.16],[-.113,.023]];
    pressing(g,0,0,0,edge,.317,P.carbon);
    pressing(g,0,0,-.025,[[-.873,.203],[-.53,.405],[-.197,.308],[.33,.533],
      [.367,.207],[-.097,.101],[-.69,.077]],.359,P.armour);
    pressing(g,0,0,-.057,[[-.676,.212],[-.53,.342],[-.132,.218],
      [.223,.35],[.197,.2],[-.214,.148]],.332,P.plum);
    beam(g,[.152,.413,-.12],[.619,.809,-.2],.057,P.zinc,0);
    beam(g,[.613,.803,-.201],[.796,.778,-.174],.059,P.zinc,0);
    const m=new THREE.Matrix4().makeRotationY(1.33+s*.353).setPosition(s*.833,.012,.337*s);
    for(const part of g.children.slice(start)) part.applyMatrix4(m);
  }
}

// Raised enamel version of the white print on props/monatium-flag.png.
// Its wheel centre is at 127/384, off to the left of the flying edge.
function enamel(g,z) {
  const x=-.569,y=9.103,r=.523;
  hatch(g,0,y,z,3.678,2.521,.167,.216,P.carbon);
  hatch(g,0,y,z+.103,3.508,2.345,.104,.141,P.zinc);
  hatch(g,0,y,z+.152,3.441,2.277,.092,.122,"#803766");
  const rim=mesh(new THREE.RingGeometry(.384,r,32),material(P.ivory),g,[x,y,z+.213]);
  rim.userData.keepAtRange=true;
  for(const s of [-1,1]){
    const end=s*1.698,span=end-x-s*.512;
    box(g,end-.5*span,y,z+.213,Math.abs(span),.109,.019,P.ivory,0);
  }
  for(let i=0;i<8;i++){
    const a=i*Math.PI*.25+.024;
    const m=box(g,x+.334*Math.cos(a),y+.334*Math.sin(a),z+.212,.136,.077,.018,P.ivory,0);
    m.rotation.z=a;
    m.userData.keepAtRange=true;
  }
  const key=pressing(g,x,y,z+.211,[[-.041,-.423],[-.041,-.12],[-.109,-.083],[-.126,.012],
    [-.102,.073],[-.053,.104],[-.053,.012],[0,-.026],[.063,.011],[.063,.115],
    [.112,.072],[.126,.002],[.102,-.089],[.05,-.12],[.05,-.423]],.024,P.ivory);
  key.userData.keepAtRange=true;
  for(const s of [-1,1]) for(const v of [-1,1]) stud(g,1.598*s,y+v*.932,z+.203,.042,P.seal);
}

function aerial(g,s) {
  const vane=(z,outline,d,paint,bevel)=>pressing(g,0,0,z,outline.map(([x,y])=>[x*s,y]),d,paint,bevel);
  // This fin is thicker at the root. The tip and the sheared transmitter
  // inside it are distinct in silhouette even seen from the loading road.
  vane(-.39,[[.213,7.085],[2.773,6.96],[2.706,10.567],[1.744,15.89],
    [1.284,16.158],[.866,15.752],[.093,10.045]],1.183,P.armour,.037);
  vane(-.375,[[2.775,8.017],[3.119,8.818],[2.751,11.334],[1.792,15.763],
    [1.928,11.17]],.718,P.housing);
  for(const v of [-1,1]){
    const z=v===1?.221:-.997;
    vane(z,[[.832,10.743],[2.163,11.732],[1.668,14.746],[1.32,15.179]],.053,P.rubber);
    vane(z+v*.037,[[1.421,11.867],[1.986,12.307],[1.607,14.408],[1.409,14.655]],.027,P.lamp);
    vane(z+v*.052,[[1.881,12.299],[1.979,12.385],[1.611,14.332]],.018,P.core);
    vane(z+v*.149,[[.361,7.296],[3.085,7.188],[2.119,11.737],[.926,10.416]],.352,P.grey,.023);
    vane(z+v*.334,[[1.394,8.121],[2.82,7.764],[2.09,11.367],[1.286,10.242]],.058,P.carbon);
    vane(z+v*.38,[[2.14,8.281],[2.518,8.11],[1.982,10.931],[1.566,10.563]],.047,P.ceramic);
  }
  for(const dx of [.163,.562]){
    const x=s*(.91+dx);
    pipe(g,[[s*2.858,6.821,-1.332],[s*2.474,7.627,-1.778],[x,8.117,-1.792],
      [x,9.876,-1.382],[x,10.742,-1.061]],.077,P.hinge);
  }
  for(const k of [0,1]) cylinder(g,s*(1.192+.724*k),7.244,-1.541,.154,.828,P.zinc,8);
}

function gallery(g,w) {
  const a=w/2;
  hatch(g,0,4.942,-.263,w-.813,1.731,.365,.155,P.rubber);
  // Single inclined sheet split into mullions and two layers of metal
  // flashing. The actual field glass finish supplies the sky reflection.
  const glass=box(g,0,5.015,-.018,w-1.143,1.543,.094,P.window,0);
  glass.rotation.x=.132;
  for(let j=-1;j<=1;j++)
    beam(g,[j*(a-.647)*.485,4.207,-.043],[j*(a-.647)*.485,5.887,.164],.113,P.seal,0);
  for(const s of [-1,1]){
    const side=(z,path,depth,c)=>pressing(g,0,0,z,path.map(([x,y])=>[x*s,y]),depth,c);
    side(.031,[[a-.994,4.198],[a-.594,5.916],[a-.229,5.949],[a-.617,4.219]],.392,P.armour);
    side(.191,[[a-.961,4.236],[a-.776,4.236],[a-.457,5.681],[a-.534,5.727]],.065,P.grey);
    side(.227,[[.46,6.31],[a-.315,6.174],[a+.174,5.633],[1.03,5.715]],.774,P.carbon);
    side(.627,[[1.138,6.16],[a-.485,6.054],[a-.329,5.853],[1.41,5.889]],.044,P.ceramic);
    side(.204,[[.049,3.537],[a-1.118,3.574],[a-.17,4.264],[.048,4.155]],.381,P.armour);
    side(.409,[[1.282,3.827],[a-1.136,3.852],[a-.8,4.063],[1.417,4.041]],.061,P.housing);
  }
}

export function inspection(g,w,h,d) {
  shell(g,w,d,-.432,.436,.562,P.toe,.104,h).userData.footing=true;
  shell(g,w-.31,d-.284,.313,3.73,.59,P.armour,.127,h);
  const z=d/2;
  hatch(g,0,1.797,z-.116,3.242,2.967,.356,.276,P.rubber);
  for(const s of [-1,1]){
    hatch(g,s*.719,1.788,z+.077,1.397,2.686,.153,.11,P.housing);
    hatch(g,s*.742,2.616,z+.16,1.073,.541,.063,.088,P.carbon);
    hatch(g,s*.751,2.621,z+.195,.927,.418,.04,.052,P.window);
    box(g,s*.217,1.573,z+.178,.061,.522,.18,P.zinc,0);
    const shoe=outline=>outline.map(([x,y])=>[x*s,y]);
    pressing(g,0,0,z-.082,shoe([[1.666,.246],[3.677,.246],[3.668,3.274],
      [3.172,3.74],[2.252,3.711],[1.642,2.311]]),.963,P.grey,.041);
    pressing(g,0,0,z+.423,shoe([[2.201,.49],[3.286,.49],[3.364,2.823],[2.806,3.298],[2.25,2.271]]),.127,P.carbon);
    grille(g,s*2.795,1.37,z+.504,.697,1.227,6);
    face(g,s*w*.5,0,0,s*RIGHT,()=>{
      plate(g,0,2.181,-.177,d-1.577,2.841,0,P.grey);
      for(const k of [-1,1]) hatch(g,1.913*k,1.97,-.073,.377,3.162,.516,.121,P.carbon);
      grille(g,0,1.83,.007,2.675,1.936,8);
    });
    face(g,0,0,-z,Math.PI,()=>{
      hatch(g,2.589*s,1.946,-.114,1.747,3.058,.383,.173,P.carbon);
      grille(g,2.589*s,2.171,.056,1.28,1.684,8);
    });
    aerial(g,s);
  }
  for(let i=0;i<3;i++) panel(g,0,i*.112,z+.324-.102*i,3.81-i*.252,.755-.164*i,.126,.091,P.concrete);
  hatch(g,0,2.028,-z+.114,3.255,3.042,.278,.193,P.housing);
  shell(g,w-.323,d,3.448,4.168,.399,P.carbon,-.549);
  shell(g,w+.749,d+.969,4.095,4.299,.514,P.hinge,.079);
  shell(g,w-.111,d-.112,4.271,6.162,.517,P.seal);
  for(let i=0;i<4;i++)
    face(g,0,0,0,i*RIGHT,()=>face(g,0,0,((i%2?w:d)+.677)/2,0,()=>gallery(g,(i%2?d:w)+.517)));
  shell(g,w+.917,d+.996,5.84,6.423,.473,P.armour,.476);
  shell(g,w+.054,d+.117,6.246,6.737,.604,P.grey,.433);
  shell(g,5.995,3.997,6.677,7.205,.481,P.carbon,.167);
  shell(g,2.715,2.957,7.1,10.54,.263,P.seal,.415);
  grille(g,0,9.543,-1.436,1.933,2.787,9);
  hatch(g,0,9.044,1.035,2.115,2.305,1.226,.219,P.hinge);
  enamel(g,1.718);
  pressing(g,0,5.98,z+.957,[[-1.488,.708],[1.488,.708],[.951,-.687],[0,-1.136],[-.951,-.687]],.589,P.housing,.062);
  for(const [size,depth,coat] of [[.916,1.296,P.rubber],[.628,1.337,P.lamp],[.36,1.37,P.core]]){
    const p=pressing(g,0,5.861,z+depth,[[-size,.345*size],[size,.345*size],[0,-.772*size]],.061,coat);
    p.userData.keepAtRange=true;
  }
}
