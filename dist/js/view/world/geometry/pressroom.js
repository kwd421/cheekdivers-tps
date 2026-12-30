// Civilian newspaper works. Keep both service openings in the press
// batch, all the illustrated pages in the existing edition atlas and
// the reel arbor on the same clock as the four press pulleys.
import * as THREE from "three";
import { box, cylinder, mesh, beam } from "../../../engine/world/geometry/primitives.js";
import { material } from "../../../engine/world/materials.js";
import { sheet, standingSeam, panel, plate } from "./citadel.js";
import { hatch, pressing, stud, RIGHT } from "./field-cladding.js";
import { INSET, RIM, EDGE, SIGNAL, STEEL, COIL, RIB, DEEP, LID, GLASS,
  IVORY, RED, LAMP, FRAME, PLATE } from "./factory-paint.js";

const WHITE="#fff7dc", PAPER="#f6ecc9", CLAY="#d04e46";
export const SPINDLE=[-6.5,1.853,2.649];

function turned(g,x,y,z,profile,paint,n=24) {
  const lathe=new THREE.LatheGeometry(profile.map(p=>new THREE.Vector2(...p)),n);
  return mesh(lathe,material(paint),g,[x,y,z]).rotateX(RIGHT);
}

function reelRoom(g) {
  const [x,y]=SPINDLE;
  // The stock runs off the left tangent over a tensioner, then into
  // the dark slot in the machine partition. Leave the hub hollow.
  turned(g,x,y,1.952,[[.126,-.554],[.852,-.553],[.861,-.512],[.862,.371],
    [.844,.411],[.668,.416],[.513,.409],[.339,.415],[.125,.407],[.126,-.554]],PAPER,32);
  for(const r of [.434,.511,.733,.806]) {
    turned(g,x,y,2.369,[[r-.011,-.012],[r-.007,.01],[r,.014],[r+.008,-.01]],IVORY,28);
  }
  const path=[[-.857,-.021],[-.927,.941],[-.856,1.124],[-.677,1.203],
    [1.437,1.088],[1.43,1.122],[-.693,1.246],[-.892,1.153],[-.966,.953],[-.894,-.022]];
  pressing(g,x,y,1.917,path,.743,WHITE);
  for(const [u,v,r] of [[-.678,.966,.233],[.741,.946,.147]]) {
    cylinder(g,x+u,y+v,1.928,r,1.041,STEEL,14).rotation.x=RIGHT;
    cylinder(g,x+u,y+v,2.442,r*.684,.102,COIL,10).rotation.x=RIGHT;
    stud(g,x+u,y+v,2.499,r*.466,SIGNAL);
  }
  // An A-shaped nose bearing, with an open web through to the roll.
  const link=[[.081,.129],[.237,.145],[.979,-1.016],[.964,-1.264],[.671,-1.169],[.117,-.237]];
  for(const s of [-1,1]){
    pressing(g,x,y,2.476,link.map(([u,v])=>[u*s,v]),.154,RIB);
    hatch(g,x+s*.813,.693,2.452,.426,.23,.265,.037,STEEL);
    stud(g,x+s*.811,.699,2.586,.062,EDGE);
  }
  cylinder(g,x,y,1.978,.098,1.502,STEEL,12).rotation.x=RIGHT;
  turned(g,x,y,2.424,[[.126,-.071],[.332,-.014],[.364,.111],[.224,.165],[.137,.142]],COIL);
  turned(g,x,y,2.624,[[.514,-.208],[.632,-.2],[.643,.066],[.572,.098],
    [.503,.063],[.498,-.024],[.514,-.208]],RIM);
  turned(g,x,y,2.697,[[.604,-.097],[.618,.013],[.569,.031],[.546,-.029]],SIGNAL);
  stud(g,x,y,2.74,.156,SIGNAL);
}

function copyDesk(g,x) {
  // A sloped reading rack with a glazed inner door. The open newspaper
  // and the edges of both collected stacks use this same seat profile.
  hatch(g,x,2.119,1.574,2.219,2.471,.522,.197,RIB);
  hatch(g,x,2.404,1.842,2.082,1.556,.182,.149,GLASS);
  plate(g,x,2.404,1.941,1.967,1.39,0,LID,PLATE.wiredGlass);
  sheet(g,x,0,2.157,[[1.458,.552],[2.597,.551],[2.623,.816],[2.551,1.118],
    [2.301,1.201],[1.574,1.198]],FRAME);
  for(const s of [-1,1]) {
    const u=x+.946*s;
    sheet(g,u,0,.106,[[1.425,.673],[2.709,.687],[2.746,1.123],[2.28,1.749],
      [2.184,2.419],[1.992,2.957],[1.873,2.996],[1.892,1.588]],DEEP);
    beam(g,[u,2.183,1.871],[u,1.245,2.671],.059,SIGNAL,0);
    stud(g,u,1.067,2.722,.063,SIGNAL);
    for(let j=0;j<4;j++)
      panel(g,x+s*.441+(j%2?.014:0),1.235+j*.048,2.302,.799,.535,.043,.023,j%2?IVORY:WHITE);
  }
  sheet(g,x,0,1.917,[[1.836,1.45],[2.254,1.464],[2.057,2.769],[1.849,2.913]],DEEP);
  cylinder(g,x,2.847,2.077,.078,1.972,STEEL,10).rotation.z=RIGHT;
  for(const s of [-1,1]) stud(g,x+.928*s,2.85,2.161,.04,SIGNAL);
  panel(g,x,1.198,2.348,2.294,.856,.067,.084,STEEL);
  hatch(g,x,1.258,2.747,1.966,.137,.091,.044,SIGNAL);
  for(let i=0;i<4;i++) {
    const z=2.212+i*.055;
    box(g,x,3.172+i*.089,z,2.274,.094,.108,i===0 ? SIGNAL : FRAME,0).rotation.x=.352;
  }
}

export function publicBay(g,x,wing,s) {
  const w=wing-.518;
  hatch(g,x,1.97,1.256,wing-.064,3.63,.139,.106,INSET);
  panel(g,x,-.103,1.886,wing,.973,.599,.11,DEEP);
  panel(g,x,.471,1.983,w+.107,1.359,.163,.168,RIM,.064);
  sheet(g,x,0,w+.073,[[1.167,3.386],[2.529,3.292],[2.648,3.53],[2.468,3.819],[1.113,3.846]],FRAME);
  hatch(g,x,3.328,2.319,1.42,.088,.437,.028,LAMP);
  for(const t of [-1,1]) {
    const at=x+t*(wing*.5-.144);
    panel(g,at,.221,1.874,.282,1.197,3.587,.07,DEEP);
    hatch(g,at-.104*t,1.013,2.465,.168,.816,.202,.063,RIM);
    sheet(g,at-.122*t,0,.133,[[2.202,2.643],[2.467,2.713],[2.719,3.224],
      [3.105,3.556],[2.636,3.58],[2.269,3.44]],STEEL);
  }
  if(s<0) reelRoom(g);
  else copyDesk(g,x);
}

// The displayed copy is held by the top roller and curls back at the
// foot. Its two stacks have separate creases, and each sheet is printed
// on the existing daily tile. No new material or canvas is allocated.
export function newsstand(plateUV) {
  const panes=[];
  const profile=[[2.159,2.837],[2.165,2.689],[2.201,2.26],[2.283,1.969],
    [2.351,1.817],[2.376,1.754],[2.343,1.616]];
  const page=new THREE.PlaneGeometry(1,1,1,profile.length-1);
  for(const [i,[z,y]] of profile.entries()){
    for(const j of [0,1]) page.attributes.position.setXYZ(i*2+j,6.5+(j-.5)*1.782,y,z);
  }
  page.computeVertexNormals();
  plateUV(page.attributes.uv,0,9,profile.length-1);
  panes.push(page);
  for(const s of [-1,1]) {
    const stack=new THREE.PlaneGeometry(.751,.434).rotateX(-RIGHT).rotateY(.023*s)
      .translate(6.512+s*.441,1.429,2.303);
    plateUV(stack.attributes.uv,0,9);
    panes.push(stack);
  }
  return panes;
}

// The front face of the banner is the common tangent of the two
// rollers. Continue it around each end without cutting into the roll.
function headline(g,h,plateUV) {
  const paper=new THREE.PlaneGeometry(9.04,1,1,16),{position,uv}=paper.attributes;
  const top=h-.667, bottom=h-2.201, z=3.034, foot=z+.529;
  const angle=Math.atan2(foot-z,top-bottom);
  for(let i=0;i<=16;i++) {
    const t=Math.max(0,Math.min(1,(i-2)/12)), bend=angle+.327*(2+12*t-i);
    for(let j=0;j<2;j++) position.setXYZ(2*i+j,(j-.5)*9.04,
      top+t*(bottom-top)+.316*Math.sin(bend),z+t*(foot-z)+.316*Math.cos(bend));
  }
  paper.computeVertexNormals();
  plateUV(uv,0,0,16,.005,.006,.99,.281);
  for(const [v,f] of [[top,z],[bottom,foot]]) {
    cylinder(g,0,v,f,.298,9.267,IVORY,20).rotation.z=RIGHT;
    for(const s of [-1,1]) {
      const x=s*4.897;
      cylinder(g,4.769*s,v,f,.368,.442,STEEL,16).rotation.z=RIGHT;
      cylinder(g,4.677*s,v,f,.392,.101,SIGNAL,16).rotation.z=RIGHT;
      cylinder(g,5.131*s,v,f,.295,.209,RIB,12).rotation.z=RIGHT;
      cylinder(g,5.241*s,v,f,.159,.114,SIGNAL,8).rotation.z=RIGHT;
      cylinder(g,x,v,f+.334,.219,.181,INSET,12).rotation.x=RIGHT;
      stud(g,x,v,f+.433,.133,EDGE);
      stud(g,x,v,f+.458,.073,FRAME);
    }
  }
  return paper;
}

// An arched zinc crown with a five-hole film reel rises above the
// clerestory. The shoulders transfer the load back to the two piers.
function reelCrown(g,h) {
  const crest=[[0,1.159],[1.313,.986],[1.941,.62],[3.825,.428],[4.712,.358],
    [5.133,.046],[5.372,-.275],[5.358,-.427],[4.113,-.381],[1.129,-.178],[0,-.297]];
  const mirror=points=>points.slice(1).reverse().map(([u,v])=>[-u,v]);
  const edge=crest.slice(0,7), cap=[...mirror(edge),...edge].map(([u,v])=>[u,v+.038]);
  pressing(g,0,h,2.345,[...mirror(crest.slice(0,-1)),...crest],1.369,DEEP);
  pressing(g,0,h,3.081,[...cap,...cap.slice().reverse().map(([u,v])=>[u,v-.132])],.265,SIGNAL);
  for(const s of [-1,1]) {
    const wing=curve=>curve.map(([x,v])=>[x*s,v]);
    for(const [i,upper] of [.49,.193,-.081].entries()) {
      const end=2.319+.874*i;
      const profile=[[.603,upper+.113],[end,upper-.043],[end-.159,upper-.137],[.62,upper-.036]];
      pressing(g,0,h,3.118,wing(profile),.213,i===0?IVORY:RED);
    }
    for(const x of [1.219,3.841]) {
      const high=x>2?.183:.621;
      sheet(g,x*s,0,.214,[[1.009,h-.021],[1.143,h-.057],[2.347,h+high-.154],
        [2.55,h+high],[2.24,h+high+.088]],STEEL);
    }
  }
  const y=h+.513;
  cylinder(g,0,y,3.048,.942,.472,FRAME,28,.871).rotation.x=RIGHT;
  cylinder(g,0,y,3.315,.852,.17,INSET,28).rotation.x=RIGHT;
  turned(g,0,y,3.424,[[.81,-.142],[.873,-.078],[.861,.076],[.768,.11],[.765,-.093]],SIGNAL,28);
  const plate=new THREE.Shape();
  plate.absarc(0,0,.798,0,2*Math.PI,false);
  for(let i=0;i<5;i++) {
    const angle=i*2*Math.PI/5;
    const hole=new THREE.Path();
    hole.absarc(.494*Math.sin(angle),.494*Math.cos(angle),.206,0,2*Math.PI,true);
    plate.holes.push(hole);
  }
  mesh(new THREE.ExtrudeGeometry(plate,{depth:.11,curveSegments:6,bevelEnabled:false}),material(IVORY),g,[0,y,3.396]);
  cylinder(g,0,y,3.543,.216,.154,CLAY,12,.129).rotation.x=RIGHT;
  stud(g,0,y,3.625,.089,SIGNAL);
}

export function masthead(g,h,plateUV) {
  reelCrown(g,h);
  for(const s of [-1,1]) {
    const x=s*4.895;
    sheet(g,x,0,.398,[[1.933,h-.056],[2.897,h+.146],[3.473,h-.48],[3.583,h-.939],
      [3.997,h-2.096],[3.849,h-2.51],[3.242,h-2.689],[2.446,h-2.734],[1.963,h-2.402]],DEEP);
    sheet(g,x,0,.256,[[3.46,h-.697],[3.563,h-.679],[3.994,h-2.091],[3.852,h-2.206]],SIGNAL);
    sheet(g,x,0,.443,[[2.073,4.092],[2.954,4.434],[3.786,4.949],[3.603,5.107],
      [3.061,4.927],[2.119,4.607]],FRAME);
    const strut=[[4.936,5.172],[5.179,5.231],[5.786,4.779],[6.822,4.541],
      [7.566,4.504],[7.781,4.052],[6.699,4.279],[5.554,4.503],[4.963,4.708]];
    pressing(g,0,0,2.516,strut.map(([u,v])=>[s*u,v]),.406,DEEP);
    beam(g,[x,4.522,3.079],[6.129*s,4.359,2.652],.102,SIGNAL,0);
    for(const [u,v] of [[5.371,4.769],[6.903,4.387]]) stud(g,s*u,v,2.742,.082,EDGE);
    hatch(g,s*6.378,4.034,2.589,2.331,.389,.091,.106,FRAME);
    for(const y of [3.946,4.063])
      hatch(g,s*6.38,y,2.65,1.943,.056,.058,.021,y>4?SIGNAL:RED);
  }
  hatch(g,0,4.112,2.833,3.453,1.133,.159,.084,INSET);
  return headline(g,h,plateUV);
}

// Web, axle and bearings share a centre even as paper is consumed.
export const SUPPLY={ y:3.184, z:2.216, radius:.224 };

export function bearing(g,x) {
  turned(g,x,SUPPLY.y,SUPPLY.z,[[.179,-.037],[.248,-.037],[.259,-.019],
    [.261,.021],[.236,.037],[.179,.037],[.179,-.037]],STEEL,16).rotation.set(0,0,-RIGHT);
}

// Flared feet carry two hollow cast side frames. The bore and end cap
// of each one are coaxial to the rotating 5.12 metre impression drum.
function sideFrame(g,s) {
  const x=s*2.633,y=1.268,z=1.707;
  const points=[[1.204,.179],[2.621,.18],[2.737,.293],[2.723,.47],[2.532,.594],
    [2.139,.663],[2.012,1.037],[2.189,1.318],[2.187,1.544],[2.001,1.748],
    [1.786,1.913],[1.707,2.658],[1.85,2.885],[2.207,3.026],[2.243,3.189],
    [2.135,3.342],[1.411,3.361],[1.253,3.249],[1.199,2.907],[1.291,1.991],
    [1.184,1.566],[1.23,1.022]];
  const cheek=new THREE.Shape(points.map(([u,v])=>new THREE.Vector2(-u,v)));
  const bore=new THREE.Path();
  bore.absarc(-z,y,.241,0,Math.PI*2,true);
  cheek.holes.push(bore);
  const form=new THREE.ExtrudeGeometry(cheek,{depth:.32,bevelEnabled:false,curveSegments:10});
  mesh(form.rotateY(RIGHT),material(COIL),g,[x-.16,0,0]);
  panel(g,x,-.079,1.978,.768,1.61,.296,.134,RIM,.043);
  panel(g,x,.184,1.937,.673,1.547,.123,.102,STEEL);
  for(const a of [-1,1])
    cylinder(g,x+a*.236,.344,2.53,.061,.096,EDGE,6);
  sheet(g,x+s*.138,0,.113,[[1.381,.236],[2.598,.238],[2.446,.443],[1.668,.569],
    [1.571,1.021],[1.397,1.193]],RIB);
  const ring=turned(g,x,y,z,[[.198,-.205],[.26,-.205],[.297,-.154],
    [.306,.155],[.266,.225],[.212,.226],[.198,.215],[.198,-.205]],STEEL,20);
  ring.rotation.set(0,0,-RIGHT*s);
  cylinder(g,x+.152*s,y,z,.173,.418,INSET,12).rotation.z=RIGHT;
  cylinder(g,x+.337*s,y,z,.131,.064,SIGNAL,8).rotation.z=RIGHT;
  // The oil line enters the drilling above the bearing. Support the
  // two idlers on the back face of a web, clear of the paper guide.
  for(const v of [1.451,3.109]){
    cylinder(g,x,v,v<2?2.193:2.246,.096,.137,RIM,10).rotation.x=RIGHT;
    stud(g,x,v,v<2?2.268:2.317,.061,SIGNAL);
  }
  const head=[[1.416,3.131],[1.825,3.307],[2.549,3.363],[2.671,3.043],[2.527,2.526],
    [2.296,2.753],[2.212,2.998],[1.485,2.953]];
  pressing(g,0,0,1.748,head.map(([u,v])=>[s*u,v]),.383,COIL);
  sheet(g,s*1.596,0,.117,[[1.516,2.894],[2.119,2.976],[2.263,3.172],
    [2.148,3.336],[1.711,3.269],[1.513,3.164]],RIB);
  cylinder(g,1.616*s,SUPPLY.y,SUPPLY.z,.111,.194,SIGNAL,10).rotation.z=RIGHT;
  sheet(g,x,0,.092,[[1.943,.904],[2.561,.419],[2.648,.471],[2.073,1.086]],STEEL);
}

export function printingBed(g) {
  for(const s of [-1,1]) {
    sideFrame(g,s);
    // Plinth returns carry the two selector cabinets and the uncoiler
    // control. The latter leaves the path of the binding clamp open.
    const x=s*3.85;
    panel(g,x,-.103,2.039,1.657,1.081,.431,.192,RIM,.054);
    hatch(g,x,.262,2.546,1.292,.146,.141,.044,STEEL);
    panel(g,s*1.34,-.067,2.021,1.122,1.148,.462,.122,RIB,.059);
    for (const t of [-1,1]) {
      const u=1.34*s+.374*t;
      sheet(g,u,0,.116,[[1.412,.331],[2.433,.339],[2.443,.687],[2.28,.771],
        [2.007,.626],[1.865,1.012],[1.553,1.024]],COIL);
      stud(g,u,.481,2.453,.072,STEEL);
    }
    // Small roller bears against the underside, outside the edge
    // collars. The axle passes through the cheek into its grease cup.
    sheet(g,.751*s,0,.13,[[1.419,.386],[1.941,.554],[1.934,1.003],[1.868,1.058],
      [1.689,1.059],[1.593,.962]],STEEL);
    cylinder(g,.751*s,.977,1.707,.092,.116,INSET,12).rotation.z=RIGHT;
    stud(g,.748*s,.971,1.939,.059,SIGNAL);
  }
  // Folded ink-return tray and a rounded front lip. Neither covers the
  // discharge rollers, nor the sloping braces under the pick-up shelf.
  const curve=[[1.455,.321],[1.883,.136],[2.49,.145],[2.768,.234],[2.796,.338],[2.732,.376]];
  sheet(g,0,0,1.556,[...curve,[2.641,.307],[2.418,.264],[1.914,.258],[1.497,.469]],RIM);
  standingSeam(g,0,0,1.54,curve.map(([z,v])=>[z+.012,v-.008]),STEEL,PLATE.iron);
  cylinder(g,0,.344,2.747,.051,1.594,EDGE,10).rotation.z=RIGHT;
  for(let i=-3;i<=3;i++)
    box(g,i*.198,.284,2.782,.098,.061,.059,INSET,0).rotation.x=.288;
}

// Enamel indicator housings under the scalloped awning. Keep the lens
// ahead of the painted face and set a lip over its rubber gasket.
export function indicator(g,x) {
  hatch(g,x,2.62,2.361,.491,.609,.127,.116,RIM);
  turned(g,x,2.62,2.427,[[.157,-.021],[.247,-.034],[.239,.026],[.212,.091],
    [.161,.084],[.154,.06]],STEEL,16);
  turned(g,x,2.62,2.472,[[.148,-.008],[.17,-.006],[.184,.039],[.152,.061]],SIGNAL,16);
  cylinder(g,x,2.62,2.469,.15,.126,LAMP,16,.133).rotation.x=RIGHT;
  sheet(g,x,0,.459,[[2.302,2.926],[2.463,2.958],[2.678,2.906],
    [2.699,2.842],[2.659,2.826],[2.398,2.881]],FRAME);
  stud(g,x,2.377,2.433,.031,EDGE);
}

export function ironDesk(g,x,wheel) {
  const body=[[-.479,.313],[-.461,.567],[-.444,1.368],[-.419,1.649],[-.374,1.71],
    [.374,1.71],[.419,1.649],[.444,1.368],[.461,.567],[.479,.313],[.397,.29],[-.397,.29]];
  pressing(g,x,0,2.31,body,.242,STEEL);
  hatch(g,x,1.04,2.439,.82,1.257,.082,.077,INSET);
  // The working rod descends through the right opening. Both panels
  // share the same toe kick and grease access below the drive.
  hatch(g,x,.202,2.568,.927,.283,.087,.053,RIM);
  plate(g,x,.199,2.619,.689,.163,0,STEEL,PLATE.louvre);
  for(const s of [-1,1]) {
    sheet(g,x+.43*s,0,.077,[[2.298,.068],[2.676,.067],[2.648,.229],
      [2.547,.38],[2.343,.451]],STEEL);
    for(const y of [.483,1.581]) stud(g,x+.34*s,y,2.487,.021,EDGE);
  }
  if(wheel)
    turned(g,x,1.04,2.475,[[.197,-.018],[.38,-.013],[.382,.027],[.336,.051],
      [.281,.041],[.231,.083],[.196,.061]],RIB,18);
}
