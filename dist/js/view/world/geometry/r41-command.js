// Upper works. A shaded gallery looks down the maintenance cut, and a
// two-pronged carrier rises above the motor yard. Local +Z faces the cut.
import { box, cylinder, beam } from "../../../engine/world/geometry/primitives.js";
import { face, pressing, hatch, inset, grille, stud, RIGHT } from "./field-cladding.js";
import { shell, panel, plate, pipe, sheet } from "./citadel.js";
import { controlCab } from "./station-roofs.js";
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
  shoulder(g,d);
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

function gallery(g,w,z,bridge=false) {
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
    sunbreak(g,w,bridge);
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
  interlock(g,z);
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
  gallery(g,w,z,true);
  officerBay(g,z);
  face(g,0,0,0,Math.PI,()=>gallery(g,w,z));
  shell(g,w+.086,d+.127,7.06,7.698,.732,P.carbon,-.19);
  shell(g,w+.494,d+.509,7.583,h,.733,P.housing,.399);
  shell(g,w-.769,d-.758,h-.086,h+.066,.522,P.seal);
  // A slim inverted triangle marks the joint over the double doors.
  for(const [width,top,depth,t,coat] of [[1.514,4.94,.217,.329,P.carbon],
    [1.052,4.756,.395,.052,P.lamp],[.584,4.641,.431,.042,P.rubber]]){
    pressing(g,0,top,z+depth,[[-width,0],[0,-.831*width],[width,0]],t,coat);
  }
  {
    const s=-1, x=(a-1.836)*s;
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
  controlCab(g,h);
  bridgePlant(g,h);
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
  relaySeat(g);
  cylinder(g,0,8.055,0,.157,.896,P.zinc,6);
  pressing(g,0,8.791,0,[[-.571,0],[0,-.641],[.571,0],[0,.641]],.759,P.armour,.035);
  for(const t of [-1,1]) pressing(g,0,8.794,t*.407,[[-.428,0],[0,-.481],[.428,0],[0,.481]],.067,P.core);
}

// Project the watch officer's bay out over the recessed doors. The
// lower cant clears the lintel. A folded visor, intermediate mullions
// and small cheek returns give the tinted strip real depth in profile.
function officerBay(g,z) {
  face(g,0,0,z,0,()=>{
    sheet(g,0,0,5.482,[[-.418,4.695],[.114,4.662],[.359,4.927],
      [.654,6.916],[.497,7.153],[-.326,7.111]],P.carbon);
    const pitch=1.253;
    for(let i=-1.5;i<=1.5;i++) {
      const x=i*pitch;
      hatch(g,x,5.951,.483,1.216,1.911,.202,.089,P.window).rotation.x=.142;
      box(g,x,5.146,.531,1.236,.064,.167,P.hinge,0);
      box(g,x,6.758,.709,1.235,.133,.168,P.seal,0);
    }
    for(const s of [-1,1]) {
      pressing(g,0,0,.402,[[s*2.442,4.691],[s*2.747,4.715],[s*3.119,5.185],
        [s*2.846,6.823],[s*2.529,7.081],[s*2.453,5.957]],.423,P.armour,.027);
      beam(g,[s*2.517,4.964,.601],[s*2.706,6.992,.684],.127,P.hinge,0);
      for(const x of [s*pitch,0]) {
        if(!x && s<0) continue;
        beam(g,[x,4.942,.479],[x,6.831,.763],.092,P.grey,0);
      }
      pressing(g,0,0,.317,[[s*.626,4.45],[s*2.527,4.421],[s*2.821,4.9],
        [s*.968,4.969]],.337,P.housing);
      grille(g,s*1.751,4.719,.488,1.314,.32,3);
    }
    sheet(g,0,0,6.063,[[-.253,7.536],[.715,7.436],[1.121,7.022],[1.12,6.874],
      [.85,6.803],[.646,7.048],[-.116,7.115]],P.carbon);
    for(const s of [-1,1]){
      pressing(g,0,0,1.116,[[.164*s,6.893],[2.613*s,6.893],[2.921*s,7.046],
        [.47*s,7.041]],.063,P.ceramic);
      pressing(g,0,0,.762,[[2.982*s,6.887],[3.933*s,7.378],
        [3.316*s,7.491],[2.857*s,7.347]],.659,P.housing);
    }
  });
}

function interlock(g,z) {
  const cased=2.263;
  for(const s of [-1,1]) {
    // Guide shoes run above the recessed threshold. Each sliding leaf
    // has a replaceable kick plate and diagonal grip, kept clear of it.
    pressing(g,0,0,z+.098,[[s*.172,.486],[s*1.915,.486],[s*1.992,.653],
      [s*.692,.817],[s*.302,.768]],.095,P.carbon);
    const x=s*cased;
    hatch(g,x,1.726,z+.084,.298,2.856,.295,.081,P.seal);
    beam(g,[x,.663,z+.253],[x,2.936,z+.257],.098,P.hinge,0);
    for(const y of [.596,1.958,2.922])
      hatch(g,x,y,z+.211,.437,.182,.215,.056,P.housing);
    beam(g,[s*.213,1.366,z+.104],[s*.313,1.904,z+.113],.084,P.grey,0);
    sheet(g,s*4.111,z,2.223,[[.132,2.862],[.382,2.811],[.549,2.715],
      [.514,2.634],[.334,2.726],[.151,2.733]],P.carbon);
    for(const j of [-1,1]) {
      const x=s*(4.116+j*.873);
      box(g,x,1.471,z+.232,.11,2.14,.151,P.armour,0);
      stud(g,x,.648,z+.318,.055,P.hinge);
    }
  }
  hatch(g,0,3.262,z+.189,4.689,.334,.436,.111,P.carbon);
  hatch(g,0,3.304,z+.393,3.849,.167,.109,.045,P.grey);
  const x=2.814;
  hatch(g,x,1.431,z+.273,.438,.826,.196,.051,P.armour);
  hatch(g,x,1.577,z+.382,.283,.278,.041,.044,P.window);
  for(let k=-1;k<=1;k++) box(g,x+k*.08,1.287,z+.388,.047,.079,.059,k===1 ? P.film : P.grey,0);
  pipe(g,[[x,1.123,z+.277],[x,.892,z+.257],[x-.395,.691,z+.205],[x-.514,.638,z+.064]],.037,P.seal);
}

// Field antenna and coaxial feeder on the lee side of the cab.
function bridgePlant(g,h) {
  const x=-3.131,z=-1.059;
  panel(g,x,h+.027,z,1.41,1.579,.537,.213,P.housing,.133);
  cylinder(g,x,h+.787,z,.581,.542,P.carbon,8,.389);
  cylinder(g,x,h+2.691,z,.158,3.605,P.hinge,8,.069);
  for(const t of [-1,1]) {
    beam(g,[x,h+2.219,z],[x+1.14*t,h+.009,z+.761],.074,P.grey,0);
    for(let i=0;i<3;i++) {
      const b=h+2.48+i*.626;
      beam(g,[x,b,z],[x+t*(1.12-i*.211),b+.118,z],.091,P.armour,0);
      cylinder(g,x+t*(1.12-i*.211),b+.111,z,.058,.536,P.hinge,7);
    }
  }
  pipe(g,[[x+.37,h+.516,z],[x+.905,h+.118,z],[x+1.618,h+.109,z],
    [x+1.894,h+.18,z],[x+2.063,h+.341,z]],.061,P.seal);
  cylinder(g,x,h+4.413,z,.106,.219,P.lamp,7);

}

// Shade the outer glazing without running a second visor through the
// centre of the projected bridge. Each leaf has a sill drain and knee.
function sunbreak(g,width,bridge) {
  const n=width>10?8:4, pitch=(width-1.764)/n;
  for(let i=0;i<n;i++) {
    const x=(i+.5-n/2)*pitch;
    if(bridge && Math.abs(x)<2*pitch) continue;
    const long=i===0 || i===n-1;
    const lip=long?.323:.189;
    sheet(g,x,0,pitch-.038,[[-.199,6.955],[lip,6.782],[lip,6.684],
      [lip-.079,6.691],[-.211,6.855]],P.armour);
    box(g,x,4.963,-.176,pitch-.04,.088,.467,P.housing,0);
    if(long) {
      const side=Math.sign(x);
      beam(g,[x+.29*side,6.352,-.156],[x+.29*side,6.731,.248],.082,P.hinge,0);
      const span=pitch*.699;
      hatch(g,x,5.223,-.238,span,.341,.323,.04,P.carbon);
      box(g,x,5.314,-.062,span*.729,.041,.047,P.grey,0);
    }
  }
}

function shoulder(g,d) {
  const a=d/2;
  for(const s of [-1,1]) {
    const x=a-1.257;
    pressing(g,0,0,-.011,[[s*(x-.763),.427],[s*(x+.343),.427],
      [s*(x+.456),3.846],[s*(x+.121),3.847],[s*(x-.236),1.249]],.25,P.housing);
    box(g,s*x,.88,.138,.289,.473,.106,P.seal,0);
  }
  sheet(g,0,0,4.291,[[-.463,3.591],[.01,3.512],[.156,3.33],
    [.091,3.308],[-.116,3.411],[-.454,3.507]],P.armour);
  if(d>9) {
    for(const s of [-1,1]){
      const x=s*3.173;
      hatch(g,x,1.048,-.211,.697,.945,.369,.096,P.seal);
      hatch(g,x,1.062,-.019,.557,.832,.076,.071,P.housing);
      stud(g,x,1.066,.029,.132,P.hinge);
      for(let i=0;i<2;i++) pipe(g,[[x,1.152,-.166],[x+s*.657,.807+i*.162,-.071],
        [x+s*1.926,.776+i*.149,-.096],[s*5.244,1.457,-.198-i*.068],[s*5.257,1.791,-.281]],.053,P.hinge);
    }
  } else {
    hatch(g,-.258,.936,-.194,2.221,.659,.343,.084,P.armour);
    for(const s of [-1,1]) hatch(g,s*.491-.256,.939,-.008,.877,.433,.069,.057,P.housing);
    box(g,-.254,.936,.054,.237,.199,.127,P.hinge,0);
  }
}

// A fixed optical yoke in the fork, seated on a ring that returns down
// to both transformer sides. Keep the two dark raked tips clear against
// the sky. Only the recessed slit is emissive.
function relaySeat(g) {
  const y=8.694;
  for(const s of [-1,1]) {
    cylinder(g,s*.602,y,0,.23,.397,P.housing,10,.191).rotation.z=RIGHT;
    cylinder(g,s*.691,y,.001,.124,.224,P.grey,8).rotation.z=RIGHT;
    beam(g,[s*.693,y,.013],[s*.913,8.133,.015],.117,P.armour,0);
    for(const k of [-1,1]) {
      pressing(g,0,0,k*.55,[[s*1.189,7.684],[s*1.763,10.392],[s*1.91,10.526],
        [s*1.649,9.146],[s*1.427,7.941]],.086,P.grey);
    }
    pipe(g,[[s*.342,2.657,1.071],[s*.488,3.152,1.307],[s*.494,4.118,1.176],
      [s*.41,5.077,1.102],[s*.463,6.683,.997],[s*.418,7.346,.876],
      [s*.707,7.851,.264]],.069,P.seal);
  }
  hatch(g,0,1.091,1.939,1.487,1.578,.353,.122,P.carbon);
  hatch(g,0,1.174,2.112,1.201,1.318,.136,.141,P.housing);
  grille(g,0,1.211,2.193,.949,.611,4);
  stud(g,.406,.693,2.19,.069);
  inset(g,-.216,1.687,2.184,.297,.051);
}
