// Folded meter housings and the transfer path between the remote
// receivers and the central station. One batch per existing assembly.
import * as THREE from "three";
import { material } from "../../../engine/world/materials.js";
import { box, cylinder, beam, mesh } from "../../../engine/world/geometry/primitives.js";
import { panel, pipe, plate, sheet, standingSeam } from "./citadel.js";
import { face, hatch, pressing, stud, RIGHT } from "./field-cladding.js";
import { disconnect } from "./utility-houses.js";
import { INSET, RIM, EDGE, SIGNAL, STEEL, BLUE, COIL, RIB, LID, FRAME, DEEP,
  IVORY, TIP, RED, LAMP, PLATE } from "./factory-paint.js";

function roofLink(g,a,b,h) {
  // Follow the actual coping all the way round, including the returns.
  for(const s of [-1,1]) {
    for(const x of [-a,0,a]) {
      panel(g,x,h-.036,s*b,.173,.172,.095,.037,STEEL);
      box(g,x,h+.347,s*b,.082,.681,.074,DEEP,0);
      box(g,x,h-.496,s*(b+.208),.083,.488,.065,FRAME,0);
    }
    for(const y of [.312,.638]) {
      box(g,0,h+y,s*b,2*a-.021,.061,.069,FRAME,0);
      box(g,s*a,h+y,0,.067,.064,2*b-.047,FRAME,0);
    }
    box(g,s*a,h+.321,0,.081,.67,.077,DEEP,0);
    for(const x of [-1,1]) {
      const u=x*a*.831;
      beam(g,[u,h+.026,s*(b-.4)],[x*.449,h+1.323,s*.312],.111,STEEL,0);
      panel(g,u,h-.013,s*(b-.4),.267,.279,.133,.044,RIM);
    }
  }
  // Both whips share an outboard bracket. Stay outside the 2.48 m
  // turning radius of the large dish even when it tips and spins.
  const x=-a-.114,z=-b-.102;
  panel(g,x,h-.197,z,1.058,1.253,.192,.157,RIB);
  panel(g,x,h-.047,z,1.082,1.266,.093,.139,STEEL);
  for(const s of [-1,1]){
    const u=x+.243*s,v=z-.281*s,length=s<0?6.8:4.2;
    beam(g,[-a+.137,h-.788,-b+.145],[u,h-.131,v],.109,FRAME,0);
    cylinder(g,u,h+.139,v,.149,.212,RIM,8,.096);
    cylinder(g,u,h+length*.5,v,.087,length,STEEL,8,.046);
    for(const y of [.347,1.514,3.392]) cylinder(g,u,h+y,v,.096,.123,SIGNAL,8);
    cylinder(g,u,h+length,v,.127,.251,TIP,8,.079);
    cylinder(g,u,h+length+.13,v,.078,.069,IVORY,8);
  }
  for(const y of [1.512,3.39])
    beam(g,[x-.243,h+y,z+.281],[x+.243,h+y,z-.281],.066,DEEP,0);
  pipe(g,[[x,h+.012,z],[x+.061,h+.319,z+.452],[-1.441,h+.146,-.964],
    [-1.011,h+.194,-.669]],.061,INSET);
}

export function exchange(g,w,h,d) {
  const a=w/2,b=d/2;
  cylinder(g,0,h+4.211,0,.287,.354,RIM,12,.159);
  roofLink(g,a-.204,b-.233,h);
  headCasting(g,b);
  mastGear(g,h);
  for(const s of [-1,1]) shoulder(g,s,a,b,h);
  // Rain-proof trays underneath the side air intakes. The rear
  // switchgear has one insulated lead per branch to the roof rack.
  face(g,0,0,-b,Math.PI,()=>{
    disconnect(g,0,1.601,.006,1.134,2.173,BLUE);
    for(const s of [-1,1]) {
      const x=s*.702;
      pipe(g,[[x,2.331,.016],[x,2.625,.139],[x,3.118,.146],[x,h-.819,.126],
        [x,h-.19,.129],[x,h+.119,-.029],[x,h+.125,-.74]],.054,INSET);
      for(const y of [2.554,3.039,4.147,4.811]) {
        cylinder(g,x,y,.133,.079,.096,STEEL,8);
        box(g,x,y,.007,.127,.062,.238,RIM,0);
      }
      sheet(g,s*1.221,0,1.051,[[-.117,2.511],[.194,2.432],[.219,2.359],[.154,2.328],[-.117,2.451]],FRAME);
    }
  });
  for(const s of [-1,1]) {
    face(g,s*a,0,0,s*RIGHT,()=>{
      cooler(g,s);
      sheet(g,0,0,3.517,[[-.111,2.608],[.219,2.443],[.251,2.372],[.208,2.332],[-.117,2.431]],FRAME);
      sheet(g,0,0,3.479,[[-.129,.697],[.114,.651],[.125,.843],[.066,.831],[.026,.732],[-.123,.786]],STEEL);
      for(const x of [-1.545,-.026,1.545]) {
        pressing(g,x,0,.106,[[-.035,2.39],[.035,2.39],[.065,2.121],[.064,1.079],[0,.703],[-.063,1.073],[-.068,2.131]],.096,DEEP);
        for(const y of [.971,2.196]) stud(g,x,y,.166,.036,LID);
      }
      for(const x of [-1,1])
        beam(g,[x*1.511,3.001,-.018],[x*1.421,3.942,-.071],.086,FRAME,0);
    });
    const x=s*1.51;
    sheet(g,x,b,.5,[[-.136,1.729],[.124,1.679],[.142,1.634],[.101,1.597],[-.13,1.642]],FRAME);
    for(const y of [1.898,2.609])
      cylinder(g,x-s*(y<2?.024:.122),y,b+.027,.094,.074,SIGNAL,8);
  }
  // Through-bolted hoist cheeks tie the upper bank of meters to the cast rails.
  for(const s of [-1,1]) {
    const x=s*1.607;
    hatch(g,x,3.523,b-.024,.209,1.153,.235,.08,FRAME);
    for(const y of [3.124,3.917]) stud(g,x,y,b+.101,.051,EDGE);
    sheet(g,x,b,.114,[[-.123,3.662],[.354,4.031],[.31,4.091],[-.107,3.831]],STEEL);
  }
}

// Riveted ribs follow the reflector's actual stations. Bake in the same
// tilted frame as the feed so its bearing and the return do not shear apart.
export function reflectorRibs(g,pivot) {
  const first=g.children.length;
  for(let k=0;k<12;k++) face(g,0,0,0,k*Math.PI/6,()=>{
    pressing(g,0,0,0,[[.333,-.319],[.371,-.124],[.717,-.076],[1.467,.122],
      [2.296,.689],[2.294,.556],[1.482,.014],[.771,-.219]],.067,k%3 ? STEEL : RIB);
    cylinder(g,2.199,.526,0,.057,.103,EDGE,6).rotation.z=.574;
  });
  cylinder(g,0,-.225,0,.498,.146,STEEL,16,.571);
  cylinder(g,0,-.294,0,.465,.066,SIGNAL,16);
  for(let i=first;i<g.children.length;i++) g.children[i].applyMatrix4(pivot);
}

// Two pin-ended yokes point along the actual receiver bearings. The
// beacon itself is still driven by the corresponding west/east link.
export function targetMast(g,{x,y,z},angle,paint) {
  panel(g,x,-.119,z,1.819,1.819,.39,.212,RIM,.055);
  panel(g,x,.248,z,1.721,1.721,.929,.166,COIL,.056);
  panel(g,x,1.105,z,1.74,1.74,.161,.144,SIGNAL,.063);
  face(g,x,0,z,0,()=>{
    hatch(g,0,.677,.833,1.357,.673,.132,.073,STEEL);
    hatch(g,0,.681,.901,1.219,.531,.053,.062,RIM);
    for(let k=0;k<4;k++)
      box(g,0,.515+.109*k,.95,1.127,.056,.115,INSET,0).rotation.x=.531;
    for(const s of [-1,1]) face(g,s*.816,0,0,s*RIGHT,()=>{
      hatch(g,0,.69,.014,1.207,.726,.112,.061,RIB);
      plate(g,0,.689,.077,1.07,.56,0,STEEL,PLATE.iron);
    });
  });
  face(g,x,0,z,angle,()=>{
    // Form a flared foot and a recessed cable spine with steel cross ties.
    cylinder(g,0,1.423,0,.762,.346,STEEL,10,.572);
    cylinder(g,0,(1.501+y-.693)/2,0,.519,y-.693-1.501,COIL,10,.271);
    for(const s of [-1,1]) {
      const side=[[.408,1.426],[.727,1.217],[.751,1.459],[.578,2.174],
        [.393,y-1.894],[.318,y-1.896]].map(([u,v])=>[s*u,v]);
      pressing(g,0,0,0,side,.327,RIB);
      beam(g,[s*.697,1.447,.143],[s*.354,y-1.847,.138],.083,LID,0);
      stud(g,s*.562,1.735,.214,.053,SIGNAL);
      const cheek=[[.312,y-.808],[.711,y-.834],[.881,y-.612],[.869,y+.053],
        [.741,y+.367],[.69,y+.201],[.644,y-.266],[.375,y-.604]];
      pressing(g,0,0,0,cheek.map(([u,v])=>[s*u,v]),.337,paint);
      cylinder(g,s*.761,y,0,.134,.254,IVORY,10).rotation.z=RIGHT;
      cylinder(g,s*.899,y,0,.078,.072,STEEL,6).rotation.z=RIGHT;
    }
    pipe(g,[[0,1.228,-.664],[0,1.703,-.541],[0,y-2.431,-.427],[0,y-1.081,-.405],
      [0,y-.276,-.343],[0,y-.039,-.042]],.073,INSET);
    for(let k=0;k<3;k++) cylinder(g,0,y-1.04-k*.37,0,.479,.148,k===1?IVORY:paint,12,.455);
    panel(g,0,y-.815,0,1.638,.683,.176,.163,STEEL,.061);
    cylinder(g,0,y-.747,0,.432,.265,RIB,10);
  });
}

// A die-cast casing shades both dials, but leaves the needles and the
// centre tape visible from the operating step. The brow comes back to
// the upper gallery on two bowed brackets, well outside the meter faces.
function headCasting(g,b) {
  const curve=[[-.293,4.326],[.189,4.515],[.546,4.463],[.923,4.278],[1.012,4.177]];
  sheet(g,0,b,3.834,[...curve,[.971,4.056],[.724,4.113],[.202,4.171],[-.265,3.883]],FRAME);
  standingSeam(g,0,b,3.716,curve.map(([u,v])=>[u,v+.019]),RED,PLATE.iron);
  pressing(g,0,0,b+.959,[[-1.911,4.032],[-1.926,4.171],[-.501,4.174],
    [-.229,4.266],[.229,4.266],[.501,4.174],[1.926,4.171],[1.911,4.032],
    [.504,4.045],[.283,4.129],[-.283,4.129],[-.504,4.045]],.112,DEEP);
  hatch(g,0,4.187,b+1.011,.487,.284,.087,.092,RIM);
  for(const s of [-1,1]) {
    const x=s*1.576;
    const elbow=[[-.271,2.772],[.261,2.867],[.456,3.09],[.443,3.568],[.626,3.851],
      [.926,4.039],[.958,4.231],[.674,4.331],[.036,4.237],[-.225,3.827]];
    sheet(g,x,b,.291,elbow,RIB);
    sheet(g,x+s*.131,b,.086,[[-.216,2.811],[.234,2.866],[.326,3.043],[.331,3.735],
      [.81,4.153],[.642,4.209],[.053,3.977],[-.163,3.797]],STEEL);
    sheet(g,x+s*.244,b,.114,[...curve.map(([z,y])=>[z,y+.046]),[.911,4.064],
      [.47,4.246],[-.19,4.111]],SIGNAL);
    for(const v of [3.149,3.541]) stud(g,x,v,b+.452,.068,LID);
    box(g,s*1.127,4.072,b+1.019,1.506,.046,.032,IVORY,0);
    box(g,s*1.038,4.106,b+.814,.975,.038,.113,LAMP,0);
    // A tapered snout carries the two gauge circuits to the control desk.
    const web=[[.878,2.608],[1.44,2.561],[1.816,2.983],[1.633,3.351],[1.343,3.064],[.814,2.789]];
    pressing(g,0,0,b+.181,web.map(([u,v])=>[s*u,v]),.382,COIL);
    const cheek=[[1.133,2.706],[1.39,2.676],[1.639,2.916],[1.584,3.113],[1.386,2.951]];
    pressing(g,0,0,b+.383,cheek.map(([u,v])=>[s*u,v]),.042,STEEL);
    stud(g,1.437*s,2.846,b+.408,.057,EDGE);
  }
  hatch(g,0,2.948,b+.207,2.823,.186,.163,.069,INSET);
  hatch(g,0,2.936,b+.296,1.798,.064,.023,.029,SIGNAL);
}

function rolled(g,x,y,z,profile,tone,n=24) {
  const shape=new THREE.LatheGeometry(profile.map(p=>new THREE.Vector2(...p)),n);
  return mesh(shape,material(tone),g,[x,y,z]).rotateX(RIGHT);
}

// Hollow bezels expose the real dial art. The face has to be deep enough
// for the two moving needles and pivots to stay in front of their paper.
export function meterRim(g,x) {
  rolled(g,x,3.504,2.073,[[.39,-.093],[.545,-.087],[.55,.037],[.503,.126],
    [.446,.129],[.395,.024],[.39,-.093]],RIM);
  rolled(g,x,3.504,2.073,[[.513,.101],[.512,.136],[.474,.167],[.427,.153],
    [.401,.079],[.447,.111]],SIGNAL);
  for(let i=0;i<4;i++){
    const a=(i+.5)*RIGHT;
    stud(g,x+.473*Math.sin(a),3.504+.473*Math.cos(a),2.232,.027,INSET);
  }
}

// The blower and the liquid return have different housings. The pair of
// screened intake bays behind them still takes air through the flank.
function cooler(g,s) {
  const x=-s*.817;
  hatch(g,x,1.591,.169,1.629,1.611,.173,.236,INSET);
  if(s<0) {
    hatch(g,x,1.575,.252,1.508,1.532,.176,.162,RIB);
    for(let i=-3;i<=3;i++){
      const u=x+i*.188;
      pressing(g,u,1.566,.427,[[-.079,-.516],[-.073,.556],[-.042,.64],[.042,.64],[.069,.529],
        [.073,-.55],[.046,-.621],[-.039,-.621]],.229,STEEL);
    }
    for(const v of [-1,1]){
      const y=1.567+.587*v;
      cylinder(g,x,y,.546,.09,1.511,SIGNAL,10).rotation.z=RIGHT;
      for(const u of [-.504,.504]) box(g,x+u,y,.473,.061,.281,.326,RIB,0);
    }
    pipe(g,[[x-.641,2.161,.514],[x-.871,2.02,.517],[x-.919,1.856,.453],
      [x-.92,1.242,.351],[x-.716,.934,.503]],.066,RIM);
    return;
  }
  const y=1.586;
  rolled(g,x,y,.251,[[.393,-.069],[.773,-.072],[.799,.073],[.716,.287],[.573,.291],
    [.563,.231],[.597,.139],[.609,-.019]],COIL,20);
  rolled(g,x,y,.251,[[.734,.237],[.729,.274],[.689,.322],[.577,.317],[.569,.273]],STEEL,20);
  for(let j=0;j<7;j++) {
    const blade=pressing(g,x,y,.384,[[.073,.041],[.224,.118],[.374,.244],[.485,.289],
      [.573,.16],[.384,.087],[.222,.007],[.082,.008]],.059,RIM);
    blade.rotation.z=j*Math.PI*2/7;
  }
  cylinder(g,x,y,.437,.195,.212,STEEL,12,.141).rotation.x=RIGHT;
  for(const a of [0,1,-1]){
    const width=a?1.025:1.217;
    box(g,x,y+a*.291,.564,width,.067,.067,LID,0);
  }
  stud(g,x,y,.602,.113,SIGNAL);
}

export function receiverLeads(g,x) {
  // The two flexible tails leave below the azimuth bearing. They cross
  // the gap behind the controls with a low loop and enter separate glands.
  const s=Math.sign(x);
  for(const k of [-1,1]) {
    const z=k*.139-.056, y=k>0?.771:.454;
    const start=x-.746*s;
    pipe(g,[[start,y,z],[start-s*.176,y-.019,z-.012],[s*3.013,y*.528,z-.023],
      [s*2.782,.121,z+.108],[s*2.413,.169,z+.176],[s*2.213,y*.808,z+.122],
      [s*1.937,y+.077,z+.091]],.067,k<0?RIM:INSET);
    for(const u of [start,2.034*s]){
      const v=u===start?y:y+.077, t=u===start?z:z+.091;
      cylinder(g,u,v,t,.123,.257,STEEL,10).rotation.z=RIGHT;
      cylinder(g,u+(u===start?-.131:.136)*s,v,t,.119,.063,SIGNAL,10).rotation.z=RIGHT;
    }
  }
  // Heavy grommets cover the opening in the azimuth case.
  hatch(g,x,1.168,.748,.851,.297,.066,.075,RIM);
}

function mastGear(g,h) {
  for(const side of [-1,1]) {
    // A pair of forked legs brace the mast outside the lower bearing.
    const cheek=[[.343,.774],[1.076,.431],[.943,.893],[.631,1.514],[.355,3.339],
      [.22,3.374],[.29,2.353],[.519,1.381]];
    pressing(g,0,h,0,cheek.map(([u,y])=>[side*u,y]),.265,DEEP);
    for(const y of [1.265,2.086,2.943])
      stud(g,side*(y>2.25?.469:.583),h+y,.192,.084,STEEL);
  }
  pipe(g,[[.951,h+.32,-.476],[.599,h+1.288,-.385],[.467,h+2.183,-.267],
    [.412,h+2.764,-.308],[.19,h+3.626,-.243]],.056,INSET);
}

// On the sides the same red brow returns to the mast deck. A rolled
// drip rail sheds water over the cooler. The foot splays out underneath
// the ventilation cassette and is tied to the front service runner.
function shoulder(g,s,a,b,h) {
  const crown=[[-b-.043,h-.381],[-1.369,h-.038],[-.631,h+.079],
    [.813,h+.134],[1.402,h+.033],[b+.461,4.532],[b+.762,4.375]];
  sheet(g,s*(a-.081),0,.588,[...crown,[b+.674,4.259],[b-.433,4.157],
    [.856,4.18],[-1.562,4.201],[-b-.032,4.377]],DEEP);
  standingSeam(g,s*(a-.084),0,.549,crown.map(([z,y])=>[z,y+.021]),RED,PLATE.iron);
  sheet(g,s*(a+.169),0,.132,[...crown.map(([z,y])=>[z,y+.044]),
    ...crown.slice().reverse().map(([z,y])=>[z,y-.065])],SIGNAL);
  for(let j=-1;j<=1;j++) {
    const z=j*.936;
    sheet(g,s*(a+.188),z,.09,[[-.404,4.392],[.257,4.403],[.407,4.544],
      [-.181,4.528],[-.407,4.469]],RED);
  }
  const x=s*(a-.438);
  sheet(g,x,b,.558,[[-.249,-.107],[.421,-.107],[.534,.104],[.372,.442],
    [.18,.653],[-.17,.559]],RIM);
  sheet(g,x,b,.417,[[.342,.061],[.462,.091],[.521,.151],[.389,.422],
    [.287,.504],[.286,.198]],STEEL);
  box(g,x,.261,b+.478,.336,.041,.055,SIGNAL,0).rotation.x=-.449;
  panel(g,s*(a+.023),.066,.816,1.042,1.576,.289,.215,RIB,.074);
  for(const z of [.277,1.311]) {
    face(g,s*a,0,z,s*RIGHT,()=>{
      sheet(g,0,0,.151,[[-.021,.27],[.396,.153],[.506,.474],[.493,.703],
        [.315,.782],[.17,.544],[-.051,.389]],FRAME);
      stud(g,0,.487,.501,.047,SIGNAL);
    });
  }
}
