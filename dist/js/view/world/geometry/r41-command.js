// Upper works. A shaded gallery looks down the maintenance cut, and a
// two-pronged carrier rises above the motor yard. Local +Z faces the cut.
import { box, cylinder, beam } from "../../../engine/world/geometry/primitives.js";
import { face, pressing, hatch, inset, grille, stud, RIGHT } from "./field-cladding.js";
import { shell, panel, plate, pipe, sheet } from "./citadel.js";
import { R41 as P } from "./garrison-paint.js";

function entrance(g,z) {
  hatch(g,0,1.68,z-.266,5.21,3.355,.28,.347,P.rubber);
  for(const s of [-1,1]) {
    const x=1.158*s;
    hatch(g,x,1.689,z-.091,2.277,2.97,.164,.147,P.housing);
    hatch(g,x,1.705,z+.012,2.068,2.804,.079,.234,P.armour);
    pressing(g,x,2.249,z+.061,[[-s*.884,-.216],[s*.616,-.216],[s*.877,.147],[-s*.717,.147]],.053,P.ceramic);
    inset(g,s*.567,1.399,z+.068,.831,.072,RIGHT,P.lamp);
    for(let k=0;k<3;k++)
      box(g,x+.308*s,.724+k*.173,z+.054,.553,.076,.057,P.seal,0);
    // Canted jamb and intake below the observation gallery.
    pressing(g,0,0,z-.31,[[2.241*s,.178],[6.117*s,.178],[6.638*s,3.996],
      [5.76*s,4.687],[2.817*s,4.57],[2.123*s,2.823]],.843,P.armour,.046);
    pressing(g,0,0,z+.168,[[2.635*s,.338],[5.167*s,.338],[5.264*s,3.571],
      [3.123*s,3.571]],.099,P.grey);
    pressing(g,0,0,z+.207,[[5.153*s,.071],[5.978*s,.071],[6.397*s,2.978],
      [5.915*s,2.978],[5.561*s,.541],[5.353*s,.541]],.073,P.ceramic);
    grille(g,4.124*s,1.691,z+.233,1.626,2.191,10);
    for (const j of [-1,1]) stud(g,(4.183+.76*j)*s,3.211,z+.223,.079,P.carbon);
    const lamp=box(g,5.722*s,.8,z+.26,.288,.166,.061,P.lamp,0);
    lamp.rotation.z=-s*.689;
  }
  for(let k=0;k<3;k++) panel(g,0,k*.107,z+.262-.102*k,5.36-k*.188,.612-.094*k,.134,.11,k===2?P.toe:P.concrete);
}

function returnWall(g,d) {
  plate(g,0,2.198,-.352,d-1.514,3.083,0,P.housing);
  for(const s of [-1,1]) {
    const x=(d*.5-.94)*s;
    hatch(g,x,1.991,-.277,.413,3.222,.261,.102,P.carbon);
    hatch(g,x,1.913,-.146,.227,2.48,.118,.082,P.ceramic);
  }
  hatch(g,-.382,2.327,-.208,3.5,1.788,.346,.196,P.carbon);
  grille(g,-.419,2.333,-.03,3.052,1.306,6);
  pipe(g,[[1.626,.153,-.221],[1.676,1.227,-.123],[1.692,3.381,-.102],[2.064,3.932,-.322]],.094,P.zinc);
  for(const y of [.92,2.282,3.186]) hatch(g,1.677,y,-.146,.389,.157,.286,.051,P.grey);
}

function gallery(g,w,z) {
  const a=w*.5;
  face(g,0,0,z,0,()=>{
    for(const s of [-1,1]){
      const x=a-.829;
      // Lipped ceramic return beneath the shadow line. Keep both
      // daylight and electric light confined to the recessed slot.
      pressing(g,0,4.302,.019,[[s*.715,-.198],[s*(a-.863),-.198],
        [s*(a-.179),.277],[s*1.649,.277]],.274,P.ceramic);
      inset(g,s*a*.531,4.378,.159,a*.507,.081,0,P.lamp);
      pressing(g,0,0,-.239,[[s*(x-.24),4.766],[s*(x+.263),4.766],
        [s*(x+.542),7.147],[s*(x-.216),7.147]],.431,P.carbon,.034);
    }
    const count=w>10?8:4;
    for(let i=1;i<count;i++) {
      const x=(i/count-.5)*(w-1.764);
      beam(g,[x,4.745,-.377],[x,7.257,-.051],.142,P.carbon,0);
    }
  });
}

export function command(g,w,h,d) {
  const a=w/2,z=d/2;
  shell(g,w,d,-.581,.504,.57,P.concrete,.102,h).userData.footing=true;
  shell(g,w-.738,d-.738,.362,4.414,.361,P.armour,0,h);
  entrance(g,z);
  for(const s of [-1,1]) face(g,s*a,0,0,s*RIGHT,()=>returnWall(g,d));
  face(g,0,0,-z,Math.PI,()=>{
    returnWall(g,w);
    for(const s of [-1,1]){
      grille(g,s*4.318,2.365,-.243,2.615,1.46,6);
      box(g,s*4.23,1.124,-.214,2.483,.263,.369,P.seal,0);
    }
  });
  shell(g,w-.613,d-.613,3.758,4.629,.56,P.carbon,-.177,h);
  shell(g,w-.124,d-.158,4.581,4.912,.6,P.grey,.087);
  shell(g,w-.795,d-.795,4.847,7.249,.555,P.window,-.327,h,[4.847,7.249]);
  for(const side of [-1,1]) face(g,side*a,0,0,side*RIGHT,()=>gallery(g,d,0));
  gallery(g,w,z);
  face(g,0,0,0,Math.PI,()=>gallery(g,w,z));
  shell(g,w+.086,d+.127,7.06,7.698,.732,P.carbon,-.19);
  shell(g,w+.494,d+.509,7.583,h,.733,P.housing,.399);
  shell(g,w-.769,d-.758,h-.086,h+.066,.522,P.seal);
  // A slim inverted triangle marks the joint over the double doors.
  for(const [width,top,depth,t,coat] of [[1.514,4.94,.217,.329,P.carbon],
    [1.052,4.756,.395,.052,P.lamp],[.584,4.641,.431,.042,P.rubber]]){
    pressing(g,0,top,z+depth,[[-width,0],[0,-.831*width],[width,0]],t,coat);
  }
  for(const s of [-1,1]){
    const x=(a-1.836)*s;
    for(const t of [-1,1]) {
      const y=z-1.149;
      const start=t*y;
      pressing(g,x,h,start,[[s*(-.967),-.283],[s*.599,1.465],[s*.758,1.359],
        [s*1.079,-.251]],.418,P.carbon,.051);
      face(g,x,h,start,t>0?0:Math.PI,()=>{
        const u=t*s;
        pressing(g,0,0,.269,[[-.313*u,.054],[.513*u,1.066],[.605*u,.866],[.347*u,.041]],.044,P.lamp);
      });
    }
    panel(g,x,h+.027,0,1.421,d-1.944,.426,.155,P.armour);
    for(let i=-2;i<=2;i++)
      box(g,x,h+.473,i*.688,1.199,.143,.339,P.grey,0);
  }
  sheet(g,0,0,4.132,[[-1.766,h+.033],[-1.781,h+.248],[-.112,h+.608],
    [1.437,h+.217],[1.437,h+.032]],P.housing);
}

export function forkRelay(g,w,h,d) {
  shell(g,w,d,-.518,.532,.356,P.concrete,.089,h).userData.footing=true;
  shell(g,w-.281,d-.28,.358,2.183,.419,P.armour,.086,h);
  shell(g,w-.31,d-.312,2.144,2.893,.289,P.housing,.498,h);
  shell(g,w-1.623,d-1.622,2.816,7.849,.54,P.carbon,.35,h);
  for(let i=0;i<4;i++) face(g,0,0,0,i*RIGHT,()=>{
    grille(g,0,1.354,1.869,2.226,1.278,6);
    box(g,0,1.939,1.972,2.387,.224,.313,P.grey,0);
    for(const side of [-1,1]) {
      const x=side*1.014;
      beam(g,[x*.857,2.339,1.367],[x*.576,7.494,.846],.189,P.hinge,0);
    }
    const rail=hatch(g,0,5.127,1.039,.546,4.819,.144,.092,P.seal);
    rail.rotation.x=-.071;
    const slit=hatch(g,0,5.137,1.111,.242,4.49,.078,.087,P.lamp);
    slit.rotation.x=-.071;
  });
  for(let i=0;i<4;i++)
    shell(g,2.584-i*.184,2.581-i*.184,3.162+i*1.346,3.39+i*1.346,.463,P.grey);
  for(const s of [-1,1]) {
    pressing(g,0,0,0,[[s*.289,6.263],[s*1.125,6.788],[s*2.074,h-.826],
      [s*1.797,h],[s*.584,8.63]],1.014,P.carbon,.063);
    for(const t of [-1,1]) face(g,0,0,0,t<0?Math.PI:0,()=>{
      const u=t*s;
      pressing(g,0,0,.587,[[u*.849,7.293],[u*1.036,7.657],
        [u*1.88,h-.888],[u*1.774,h-.343],[u*.797,8.608]],.103,P.housing);
      pressing(g,0,0,.642,[[u*.994,8.07],[u*1.742,h-.914],
        [u*1.67,h-.711],[u*1.03,8.779]],.036,P.lamp);
    });
  }
  cylinder(g,0,8.055,0,.157,.896,P.zinc,6);
  pressing(g,0,8.791,0,[[-.571,0],[0,-.641],[.571,0],[0,.641]],.759,P.armour,.035);
  for(const t of [-1,1]) pressing(g,0,8.794,t*.407,[[-.428,0],[0,-.481],[.428,0],[0,.481]],.067,P.core);
}
