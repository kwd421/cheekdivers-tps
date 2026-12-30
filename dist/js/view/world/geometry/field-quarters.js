import { detail as interior, repairBench, quarters } from "./bay-fittings.js";
import { unstrap } from "./load-failure.js";
// R41 quarters, checkpoint and service hall. The footprint and the
// transverse bracing differ. Only the pressed roof detail is shared.
import { box, beam, cylinder } from "../../../engine/world/geometry/primitives.js";
import { pipe, shell, sheet, panel, standingSeam, plate } from "./citadel.js";
import { brow, face, grille, hatch, inset, pressing, rib, stud, RIGHT as halfPi } from "./field-cladding.js";
import { R41 as P } from "./garrison-paint.js";
import { INSET, RIM, SIGNAL, STEEL, LID, PLATE } from "./factory-paint.js";

function roof(g,w,h,d,overhang=.264) {
  const lip=h-.803,z=d/2+overhang;
  shell(g,w-.067,d-.059,lip-.082,lip+.277,.179,P.seal,-.157);
  shell(g,w+.354,d+.304,lip+.132,lip+.394,.235,P.armour,-.073);
  // Fold the roof sheet back on itself. The longitudinal seams continue
  // over both planes. A short raised service duct runs along the ridge.
  const ridge=[[-z,lip+.374],[-z+.257,lip+.506],[-.863,h-.124],[.167,h-.124],
    [z-.212,lip+.479],[z,lip+.32]];
  sheet(g,0,0,w+.243,[...ridge,[z,lip+.266],[-z,lip+.273]],P.carbon);
  standingSeam(g,0,0,w+.23,ridge.map(([a,b])=>[a,b+.012]),P.housing,PLATE.iron);
  panel(g,0,h-.173,-.263,w*.618,.953,.166,.095,P.armour);
  for(let i=-1;i<2;i++) panel(g,i*w*.182,h-.054,-.276,w*.162,.635,.099,.052,P.grey,.022);
  brow(g,w+.504,lip+.273,z-.042);
  for (const s of [-1,1]) {
    const x=s*(w/2-.216);
    // Downpipes and return flanges sit against the back wall.
    pipe(g,[[x,.189,-z-.147],[x,.264,-z-.058],[x,.486,-z+.104],
      [x,lip-.14,-z+.099],[x,lip+.346,-z+.083]],.073,P.hinge);
    for(const y of [.521,lip-.316]) box(g,x,y,-z+.165,.234,.091,.317,P.carbon,0);
    hatch(g,x*.552,lip+.234,-z+.086,w*.412,.231,.278,.041,P.grey);
  }
}

// Blank end walls terminate in the end buttresses. Inspection access,
// spill vent, overhead cable on the service side, louvres on the other.
function sides(g,w,h,d) {
  const x=w/2,z=d/2;
  for(const s of [-1,1]) face(g,s*x,0,0,s*halfPi,()=>{
    const high=h-.622;
    box(g,0,(high+.149)/2,-.214,d-.477,high-.149,.309,P.armour,0);
    plate(g,0,(high+.147)/2,-.052,d-.485,high-.204,0,P.housing);
    for(const k of [-1,1]) {
      box(g,k*(z-.574),high*.511,-.043,.183,high-.126,.153,P.carbon,0);
      stud(g,k*(z-.574),high-.308,.044);
      stud(g,k*(z-.574),.469,.044);
    }
    if(s>0) {
      hatch(g,0,high*.462,.063,1.327,1.631,.221,.146,P.grey);
      grille(g,0,high*.462+.11,.179,1.055,.837,6);
      for(const k of [-1,1]) {
        pipe(g,[[k*.353,high*.462-.662,.194],[k*.364,high*.462-.896,.137],
          [k*.644,.304,.086],[k*.66,.117,.072]],.049,P.rubber);
        stud(g,k*.513,high*.462-.676,.168);
      }
      hatch(g,0,high*.462-.507,.178,.517,.117,.051,.029,P.carbon);
    } else {
      grille(g,0,high*.651,.021,Math.min(2.789,d*.44),.724,5);
      box(g,0,high*.342,-.002,d-.954,.157,.132,P.carbon,0);
    }
    for(const q of [-1,1]) {
      box(g,0,high-.039+q*.092,.054,d-.491,.082,.094,P.grey,0);
      hatch(g,q*(z-.793),high-.049,.074,.148,.362,.132,.017,P.armour);
    }
  });
}

// Open lights match cover.js. No quad, painted glass or roof overhang
// plugs the grenade opening. The fixed pane slides behind the left jamb.
function quarterWindow(g,u,pitch,z,i,room) {
  const c=u+pitch*.5;
  hatch(g,c,1.789,z-2.954,pitch-.003,1.999,.247,.056,P.rubber);
  box(g,c,1.061,z-.843,pitch-.012,.079,1.903,P.grey,0);
  box(g,c,2.64,z-.729,pitch-.017,.291,1.865,P.seal,0);
  box(g,c,2.46,z-1.117,pitch*.566,.078,.207,P.ceramic,0);
  box(g,c,2.406,z-1.118,pitch*.482,.042,.161,P.ivory,0);
  for (const a of [u+.072,u+pitch-.073]) box(g,a,1.795,z-.106,.137,1.6,.277,P.housing,0);
  // Parked sash and fixed mullion.
  const sash=hatch(g,u+.314,1.797,z-.061,.403,1.487,.089,.053,P.grey);
  const glass=hatch(g,u+.308,1.817,z-.01,.276,1.289,.044,.043,P.window);
  if(i===0) glass.userData.section=sash.userData.section=3;
  box(g,c+.702,1.8,z+.033,.157,1.484,.17,P.armour,0);
  quarters(g,c+.046,z-2.028,i,room);
  // Blind is drawn up, with end stops and an uneven hanging webbing loop.
  cylinder(g,c,2.514,z-.166,.081,pitch-.223,P.hinge,8).rotation.z=halfPi;
  const l=u+.206;
  pressing(g,l,2.478,z+.044,[[0,0],[.202,0],[.204,-.24],[.129,-.29],[.009,-.231]],.021,P.plum);
  box(g,c,1.087,z+.092,pitch-.018,.032,.174,P.zinc,0);
}

function entry(g,x,z) {
  panel(g,x,-.163,z-.296,1.946,1.612,.274,.081,P.toe);
  for(let i=0;i<4;i++) box(g,x,.112,z+.381-i*.149,1.531,.037,.069,P.hinge,0);
  hatch(g,x,1.323,z-1.002,1.927,2.927,.133,.084,P.rubber);
  for(const s of [-1,1]) {
    box(g,x+s*.861,1.332,z-.409,.244,2.589,1.188,P.seal,0);
    box(g,x+s*.814,1.32,z+.136,.106,2.503,.144,P.grey,0);
    stud(g,x+s*.808,2.196,z+.216);
  }
  hatch(g,x,2.516,z-.069,1.91,.187,.452,.059,P.armour);
  inset(g,x,2.513,z+.162,.661,.052,0,P.core);
  sheet(g,x,z,2.085,[[-.279,2.828],[.334,2.818],[.649,2.638],[.648,2.583],
    [.29,2.723],[-.279,2.738]],P.housing);
  hatch(g,x-.895,1.31,z+.214,.181,.417,.144,.035,P.carbon);
  for(const k of [0,1]) stud(g,x-.895,1.22+k*.161,z+.287,.046,k ? P.lamp : P.hinge);
}

export function barracks(g,w,h,d,_color,room) {
  const x=w/2,z=d/2, count=w>11?3:2;
  shell(g,w,d,-.469,.151,.193,P.concrete,.028,h).userData.footing=true;
  sides(g,w,h,d);
  // Continuous rear wall and a recessed passage behind the bunk alcoves.
  box(g,0,1.759,.184-z,w-.449,3.303,.314,P.armour,0);
  plate(g,0,1.673,-z+.019,w-.577,2.947,Math.PI,P.grey);
  box(g,0,2.939,z-.37,w-.437,.719,.663,P.housing,0);
  const run=w-2.774;
  box(g,-.916,.612,z-.244,run+.224,.865,.471,P.housing,0);
  plate(g,-.915,.648,z+.003,run+.197,.783,0,P.grey);
  for(let i=0;i<count;i++) quarterWindow(g,-x+.471+run*i/count,run/count,z,i,room);
  for(let i=0;i<=count;i++) {
    const u=.47-x+run*i/count;
    box(g,u,.608,z,.113,.849,.113,P.carbon,0);
    stud(g,u,.431,z+.051,.038);
  }
  entry(g,x-1.355,z);
  roof(g,w,h,d);
  for(const s of [-1,1]) {
    face(g,0,0,z-.049,0,()=>rib(g,s*(x-.241),h-.53,s,.279,.122));
    face(g,0,0,.104-z,Math.PI,()=>rib(g,s*(x-.241),h-.512,s,.311,.145));
    face(g,0,0,0,Math.PI,()=>grille(g,s*x*.462,2.288,z+.011,1.878,.734,6));
  }
  // Offset exhaust and service spines mark the rear of the dormitory.
  panel(g,-x*.593,h-.302,-.881,1.52,1.039,.483,.119,P.armour);
  for(const dx of [-.384,.344]){
    const a=dx-x*.593;
    cylinder(g,a,h+.146,-.886,.283,.351,P.grey,10);
    cylinder(g,a,h+.319,-.886,.328,.079,P.carbon,10,.269);
    cylinder(g,a,h+.377,-.886,.194,.084,P.seal,10);
  }
}

// Remote zero readout and hooded stop signal. Both are fastened to
// the kiosk, not the breakaway arm. They fold with its wall.
function scaleHead(g,z) {
  face(g,0,1.88,z,0,()=>{
    for(const s of [-1,1]) {
      box(g,s*.878,-.058,-.048,.136,1.237,.344,P.carbon,0);
      for(const y of [-.406,.28]) stud(g,s*.878,y,.116,.068,P.hinge);
    }
    hatch(g,0,.012,.195,2.227,.926,.23,.125,P.hinge);
    hatch(g,.018,.006,.318,2.175,.836,.091,.11,P.armour);
    hatch(g,.143,-.015,.377,1.664,.647,.083,.063,P.rubber);
    sheet(g,0,0,2.338,[[.027,.441],[.515,.419],[.601,.347],[.622,.408],[.543,.487],[.029,.532]],P.carbon);
    // Stamped 0.00 t, in the resting state of the display.
    for (const x of [-.403,.067,.443]) {
      for(const s of [-1,1]) {
        box(g,x,s*.182-.017,.431,.184,.043,.022,P.core,0);
        box(g,x+s*.113,-.017,.433,.044,.309,.021,P.core,0);
      }
    }
    cylinder(g,-.182,-.185,.434,.039,.025,P.core,8).rotation.x=halfPi;
    pressing(g,.736,0,.432,[[-.022,.118],[.022,.118],[.022,.035],[.119,.035],
      [.119,-.009],[.022,-.009],[.022,-.17],[.117,-.17],[.117,-.208],[-.022,-.208],
      [-.022,-.009],[-.065,-.009],[-.065,.035],[-.022,.035]],.021,P.ceramic);
    for (const s of [-1,1]) {
      cylinder(g,-.875,s*.164-.017,.391,.157,.115,P.seal,12).rotation.x=halfPi;
      cylinder(g,-.875,s*.164-.017,.459,.116,.054,s>0?P.lamp:P.window,10,.102).rotation.x=halfPi;
    }
    pipe(g,[[-.588,-.348,.218],[-.474,-.568,.186],[.068,-.527,.197],[.132,-.541,-.02]],.036,P.rubber);
  });
}

export function booth(g,w,h,d,_color,room) {
  const x=w/2,z=d/2;
  shell(g,w,d,-.377,.408,.277,P.toe,.111,h).userData.footing=true;
  // Four returns carry the glazing. Leave the room hollow so pulling
  // the rear leaf off its hinges opens a view of the opposite desk.
  for(const u of [-1,1]) for(const v of [-1,1])
    panel(g,u*(x-.279),.367,v*(z-.283),.42,.43,2.176,.129,P.seal,.068);
  for(let j=0;j<4;j++) {
    const side=j%2 ? x : z, a=j%2 ? z : x;
    face(g,0,0,0,j*halfPi,()=>{
      if (j!==2) {
        const span=a-.437;
        box(g,0,.793,side-.216,2*a-.705,.932,.219,P.armour,0);
        box(g,0,1.902,side-.293,2*a-.728,1.34,.18,P.seal,0).rotation.x=-.072;
        if(j===0) interior(g,()=>{
          box(g,-.29,1.165,side-.625,2.394,.094,.654,P.housing,0);
          for(const s of [-1,1]) box(g,s*.912-.29,.772,side-.567,.102,.758,.487,P.carbon,0);
          hatch(g,.487,1.504,side-.646,.832,.578,.186,.082,P.carbon).rotation.x=.17;
          hatch(g,.487,1.51,side-.729,.715,.441,.064,.051,P.window).rotation.x=.17;
          box(g,.321,1.248,side-.833,.712,.081,.197,P.grey,0).rotation.x=-.152;
        });
        if(j===1) interior(g,()=>{
          // Breaker box next to the desk, visible through the torn door.
          hatch(g,.462,1.47,side-.448,.827,1.135,.228,.09,P.rubber);
          hatch(g,.462,1.49,side-.582,.733,.959,.063,.061,P.housing);
          for(let i=0;i<3;i++) box(g,.462,1.209+.143*i,side-.62,.543,.036,.055,P.seal,0);
          box(g,.283,1.783,side-.631,.208,.061,.047,P.film,0);
        });
        for(const s of [-1,1]) {
          const u=s*span*.5;
          hatch(g,u,1.909,side-.173,span-.073,1.162,.196,.082,P.window).rotation.x=-.073;
          box(g,u+s*(span/2-.022),1.853,side-.129,.103,1.337,.203,P.grey,0).rotation.x=-.066;
        }
        hatch(g,0,1.263,side-.047,2*a-.481,.153,.254,.064,P.housing);
        box(g,0,1.877,side-.116,.09,1.298,.221,P.carbon,0).rotation.x=-.078;
        grille(g,0,.918,side-.061,.857,.317,3);
        for(const s of [-1,1]) {
          hatch(g,s*(a-.481),.724,side-.119,.301,.671,.109,.091,P.grey);
          stud(g,s*(a-.481),.54,side-.042);
        }
      } else {
        const u=-.357;
        // One continuous folded lining with angled shoulders. The
        // threshold stays with the slab when the rear wall folds.
        const l=.385-a,r=a-.385;
        pressing(g,0,0,side-.294,[[l,.35],[l,2.532],[r,2.532],[r,.35],
          [u+.68,.35],[u+.68,2.128],[u+.542,2.274],
          [u-.542,2.274],[u-.68,2.128],[u-.68,.35]],.243,P.armour);
        for(const s of [-1,1]) {
          box(g,u+s*.724,1.284,side-.192,.103,1.834,.068,P.hinge,0);
          for(const y of [.746,1.964]) hatch(g,u+s*.892,y,side-.153,.094,.178,.093,.024,P.grey);
        }
        box(g,u,.389,side-.438,1.453,.052,.469,P.zinc,0).userData.footing=true;
        const leaf=g.children.length;
        hatch(g,u,1.411,side-.071,1.599,1.981,.164,.171,P.carbon);
        hatch(g,-.36,1.389,side+.018,1.377,1.861,.072,.13,P.housing);
        hatch(g,-.353,1.827,side+.038,.974,.647,.134,.091,P.window);
        stud(g,.147,1.298,side+.064,.114);
        for(let i=leaf;i<g.children.length;i++) g.children[i].userData.section=3;
        grille(g,.924,1.737,side-.049,.658,1.24,7);
      }
    });
  }
  roof(g,w,h,d,.236);
  if(room==="scale") scaleHead(g,z);
  panel(g,-1.372,h-.201,-.461,.527,.533,.381,.051,P.carbon);
  cylinder(g,-1.372,h+.308,-.461,.079,.523,P.hinge,7);
  cylinder(g,-1.372,h+.994,-.461,.028,1.119,P.carbon,6,.015);
  cylinder(g,-1.372,h+.641,-.461,.074,.176,P.lamp,8);
}

export function service(g,w,h,d,_color,room) {
  const x=w/2,z=d/2, span=Math.min(w>=12?7.918:4.887,w-3.411);
  shell(g,w,d,-.508,.226,.172,P.concrete,.056,h).userData.footing=true;
  sides(g,w,h,d);
  box(g,0,2.239,.216-z,w-.406,4.143,.324,P.housing,0);
  plate(g,0,2.141,.036-z,w-.632,3.811,Math.PI,P.grey);
  for(const s of [-1,1]) {
    const a=span/2, margin=x-a;
    box(g,s*(x-margin*.5),2.219,z-.349,margin-.255,4.116,.539,P.armour,0);
    const b=x-.37;
    face(g,0,0,z-.089,0,()=>{
      // Splayed legs and the replaceable light shields return under the fascia.
      pressing(g,0,0,0,[[s*(a+.341),.127],[s*(b+.287),.127],[s*(b-.048),3.412],
        [s*(b-.77),4.44],[s*(a+.442),4.242]],.428,P.carbon,.036);
      pressing(g,0,0,.216,[[s*(a+.518),.553],[s*(b+.059),.553],[s*(b-.109),2.726],
        [s*(a+.612),3.681]],.052,P.grey);
      const fin=Math.min(.98,(b-a)*.35)+a+.44;
      pressing(g,0,0,.256,[[s*(a+.594),.671],[s*fin,.824],
        [s*(a+.842),2.583],[s*(a+.661),2.806]],.046,P.seal,.011);
      pressing(g,0,0,.286,[[s*(a+.666),1.114],[s*(a+.795),1.23],
        [s*(a+.743),2.436],[s*(a+.702),2.477]],.022,P.lamp);
      for(let n=0;n<4;n++){
        const t=.991+n*.294;
        box(g,s*(b-.508),t,.262,.345,.061,.041,P.armour,0).rotation.z=-.24*s;
      }
      hatch(g,s*(a+.152),1.998,.071,.25,3.922,.337,.058,P.hinge);
      for(let k=0;k<4;k++) stud(g,s*(a+.158),.436+.987*k,.251,.046);
      box(g,s*(b+.092),.918,.094,.138,1.439,.591,P.ceramic,0).rotation.z=.089*s;
    });
    face(g,0,0,0,Math.PI,()=>grille(g,s*x*.48,2.799,z-.022,x*.654,1.396,9));
  }
  repairBench(g,w,z,span,room);
  hatch(g,0,3.862,z-.146,span+.605,.591,.458,.102,P.housing);
  grille(g,0,3.903,z+.094,span-.357,.357,3);
  roof(g,w,h,d,.374);
  for(let i=-2;i<=2;i++){
    const a=i*w*.116;
    hatch(g,a,h-.078,.412,w*.11,.474,.601,.031,P.carbon);
    hatch(g,a,h-.017,.719,w*.093,.267,.069,.029,P.window);
  }
  panel(g,0,h+.146,.417,w*.616,.776,.091,.072,P.ceramic);
}

// Field freight: two locking drawers on a steel lift cradle. The fork
// openings are actual gaps, with an end cleat and straps tied down to it.
export function skid(g,w,h,d,turned=false) {
  const wide=Math.max(w,d),depth=Math.min(w,d),count=Math.round(wide/1.7);
  if(d>w) return face(g,0,0,0,halfPi,()=>skid(g,d,h,w,true));
  const pitch=(wide-.142)/count, z=depth/2;
  for(const s of [-1,1]) {
    const b=s*(z-.197);
    for(let i=0;i<=count;i++) panel(g,(wide-.386)*(i/count-.5),-.224,b,.33,.327,.457,.037,P.toe);
    box(g,0,.236,b,wide-.061,.119,.301,P.housing,0);
  }
  shell(g,wide,depth-.077,.249,.342,.111,P.carbon);
  for (let i=0;i<count;i++) {
    const x=pitch*(i-(count-1)/2),coat=i%2?P.armour:P.grey;
    for (let j=0;j<2;j++) {
      const first=g.children.length, y=.333+j*.878;
      panel(g,x,y,0,pitch-.061,depth-.375,.719,.122,j?coat:P.housing,.036);
      panel(g,x,y+.676,0,pitch-.035,depth-.339,.084,.087,P.carbon);
      panel(g,x,y+.729,0,pitch-.04,depth-.277,.128,.119,coat,.021);
      for (const s of [-1,1]) {
        const v=(z-.217)*s;
        hatch(g,x,y+.398,v+s*.014,pitch*.389,.268,.057,.06,P.seal);
        box(g,x,y+.457,v+s*.037,pitch*.326,.073,.084,P.hinge,0);
        for(const k of [-1,1]) {
          const a=x+k*pitch*.342;
          box(g,a,y+.429,v+s*.092,.114,.847,.055,P.felt,0);
          hatch(g,a,y+.608,v+s*.129,.164,.237,.079,.024,P.hinge);
          stud(g,a,y+.618,v+s*.171,.036,P.ceramic);
        }
      }
      if(j) {
        for(const k of [-1,1]) box(g,x+k*pitch*.342,2.075,0,.119,.071,depth-.173,P.felt,0);
        hatch(g,x,1.384,z-.144,.389,.118,.036,.019,P.ceramic);
      }
      const s=(i+j)%2?1:-1, dx=x*(j?.109:.034), dz=s*depth*(j?.245:.054);
      const tip=s*(j?.336/depth:.024), yaw=.042*s*(i+1);
      unstrap(g,first,{move:turned?[dz,-dx]:[dx,dz],rot:turned?[.017,yaw,-tip]:[tip,yaw,.017],
        lift:j?.381:.209,size:[.921,j?.465:.258,.911],flight:.378+.245*j+.063*i});
    }
  }
  g.userData.spill[0]={rot:[.006,.037,.004],size:[1,.328,1],flight:.288};
}

export function transfer(g,w,h,d) {
  shell(g,w,d,-.345,.326,.321,P.toe,.053,h);
  shell(g,w-.107,d-.142,.303,.611,.329,P.armour,.068);
  for (const k of [-1,1]) {
    const x=1.144*k;
    // Twin bladders, welded neck rings and a clamped high-pressure return.
    cylinder(g,x,.89,.196,.704,.576,P.carbon,12,.624);
    cylinder(g,x,1.759,.196,.653,1.377,P.grey,14);
    cylinder(g,x,2.498,.196,.651,.326,P.housing,14,.393);
    for(const [y,r,paint] of [[.696,.753,P.hinge],[1.104,.691,P.rubber],
      [1.371,.664,P.plum],[2.363,.685,P.armour],[2.678,.386,P.hinge]]){
      cylinder(g,x,y,.196,r,.111,paint,14);
    }
    cylinder(g,x,1.41,.196,.687,.061,P.ceramic,14);
    pipe(g,[[x,2.637,.196],[x,3.12,.196],[x*.87,3.36,.196],
      [x*.554,3.394,.196],[0,3.394,.196]],.171,P.armour);
    cylinder(g,x*.595,3.394,.196,.231,.134,P.zinc,10).rotation.z=halfPi;
    pipe(g,[[x,.743,.791],[x,.721,1.088],[x*.882,.703,1.259],[x*.219,.718,1.297]],
      .107,P.hinge);
    panel(g,x,.562,-1.075,.983,1.086,2.226,.116,P.housing,.073);
    grille(g,x,1.471,-1.616,.622,.935,7);
    for(const u of [-.364,.364]) box(g,x+u,1.634,-1.617,.122,2.236,.11,P.carbon,0);
    pipe(g,[[x,2.663,-1.101],[x,2.919,-1.101],[x*.891,3.263,-1.101],
      [x*.426,3.452,-1.101]],.11,P.grey);
    // Base has no unexplained air underneath the pipes.
    for(const z of [-1.181,1.449]) panel(g,k*1.647,.303,z,.373,.383,.569,.065,P.grey);
  }
  panel(g,0,.573,-.522,1.014,2.169,3.105,.119,P.housing);
  panel(g,0,3.659,-.524,1.168,2.26,.305,.161,P.carbon,.078);
  for (const s of [-1,1]) {
    const z=s>0?.616:-1.667;
    hatch(g,0,2.236,z,.813,2.48,.168,.167,P.seal);
    inset(g,0,2.838,z+s*.094,.422,.138);
    for (let k=0;k<4;k++) box(g,0,1.658+k*.118,z+s*.094,.449,.043,.023,P.grey,0);
  }
  panel(g,0,.396,1.216,1.079,.879,1.157,.117,P.armour);
  hatch(g,0,1.124,1.627,.713,.484,.137,.039,P.rubber);
  for(const k of [-1,1]) stud(g,.153*k,1.114,1.716,.127,k>0?P.lamp:P.zinc);
}
// Transport cases sit in the same 1 × .83 × .84 transport cradle as
// the handheld stock. Stack recesses line up with the four moulded feet.
export function transportCase(g) {
  const body="#ac9d89", lid="#f1e3d3";
  panel(g,0,.027,0,.952,.727,.517,.081,body,-.013);
  panel(g,0,.526,0,.998,.786,.073,.077,STEEL);
  panel(g,0,.589,0,.988,.778,.034,.076,INSET);
  panel(g,0,.616,0,.991,.779,.191,.073,lid,.039);
  for(const s of [-1,1]) {
    const z=s*.38;
    // Ribbed lift pocket, folded carry handle and pivot studs.
    panel(g,s*.477,.313,0,.031,.401,.146,.014,INSET);
    pipe(g,[[s*.478,.431,-.146],[s*.507,.432,-.127],[s*.509,.429,.116],
      [s*.479,.432,.145]],.026,LID);
    box(g,0,.316,z,.438,.236,.038,INSET,0);
    box(g,0,.317,s*.395,.399,.181,.019,lid,0);
    for(let j=-1;j<=1;j++) box(g,.092*j,.322,s*.406,.047,.123,.009,STEEL,0).rotation.z=-.21;
    for(const t of [-1,1]) {
      const x=t*.346;
      panel(g,x,.002,s*.305,.181,.179,.069,.031,RIM);
      panel(g,x,.795,s*.303,.181,.174,.035,.021,STEEL);
      box(g,x,.297,z,.091,.462,.053,STEEL,0);
      box(g,x,.502,s*.392,.151,.246,.034,INSET,.012);
      box(g,x,.514,s*.407,.118,.147,.032,LID,0);
      cylinder(g,x,.443,s*.409,.013,.147,SIGNAL,6).rotation.z=halfPi;
      box(g,x,.391,s*.415,.078,.077,.018,STEEL,0);
      box(g,x,.7,z,.095,.175,.052,STEEL,0);
    }
    box(g,s*.346,.784,0,.084,.077,.715,STEEL,0);
    box(g,0,.806,s*.209,.522,.026,.054,LID,0);
  }
  panel(g,0,.805,0,.293,.201,.009,.012,INSET);
  for(let i=-2;i<=2;i++) box(g,i*.046,.815,0,.018,.009,.119,SIGNAL,0).rotation.y=-.263;
}

// The restock kit keeps the three candy rounds and cream lid. The latch
// plates, lifting strap and side gussets follow the tapered red shell.
export function restockCase(g) {
  const coral="#eb233f", seam="#6e171a", cream="#ffe9c9", strap="#ecc4a4";
  panel(g,0,.013,0,.917,.621,.143,.119,seam,-.03);
  panel(g,0,.087,0,.941,.636,.393,.099,coral,-.029);
  panel(g,0,.451,0,1.017,.704,.066,.091,seam);
  panel(g,0,.502,0,1.029,.718,.144,.122,cream,.05);
  pipe(g,[[-.177,.612,0],[-.175,.716,0],[-.112,.748,0],[.134,.748,0],
    [.179,.712,0],[.179,.613,0]],.039,seam);
  for(const x of [-.344,.344])
    sheet(g,x,0,.085,[[-.329,.067],[-.372,.512],[-.334,.662],[.334,.662],[.372,.512],[.329,.067]],strap);
  for(const s of [-1,1]) {
    cylinder(g,s*.179,.667,0,.029,.117,SIGNAL,7).rotation.x=halfPi;
    for(const x of [-.344,.344]) {
      box(g,x,.459,s*.371,.138,.167,.044,seam,.016);
      box(g,x,.448,s*.398,.086,.089,.021,cream,0);
      cylinder(g,x,.411,s*.413,.014,.109,STEEL,7).rotation.z=halfPi;
    }
    for(const x of [-.115,0,.115]) {
      cylinder(g,x,.273,s*.331,.045,.222,cream,8,.031);
      cylinder(g,x,.164,s*.331,.051,.037,cream,8);
      cylinder(g,x,.377,s*.331,.031,.051,cream,8,.014);
    }
  }
}

// Maintenance jib. Its head reaches past the plinth, high enough for
// a vehicle, and is mechanically tied to the rotating riser.
export function derrick(g,w,h,d) {
  shell(g,w,d,-.437,.47,.344,P.concrete,.103,h);
  shell(g,w-.232,d-.232,.421,1.132,.291,P.armour,.071);
  shell(g,w-.319,d-.342,1.057,1.179,.327,P.grey);
  for(let j=0;j<4;j++) face(g,0,0,0,j*halfPi,()=>{
    grille(g,0,.777,1.849,1.878,.473,3);
    for(const s of [-1,1]) hatch(g,1.361*s,.791,1.872,.227,.702,.149,.066,P.carbon);
  });
  cylinder(g,0,1.315,0,1.518,.312,P.hinge,16);
  cylinder(g,0,1.573,0,1.421,.32,P.seal,16);
  cylinder(g,0,1.692,0,1.489,.076,P.grey,16);
  for(let i=0;i<10;i++){
    const a=i*Math.PI/5;
    cylinder(g,1.214*Math.sin(a),1.744,1.214*Math.cos(a),.072,.089,P.hinge,7);
  }
  face(g,0,0,0,-.328,()=>{
    for(const k of [-1,1]) {
      const z=k*.709;
      pressing(g,0,0,z,[[.883,1.679],[1.082,2.328],[.811,3.087],[.324,3.173],
        [-.871,2.155],[-.92,1.683]],.369,P.housing,.041);
      cylinder(g,.543,2.614,z*1.235,.312,.182,P.seal,12).rotation.x=halfPi;
      cylinder(g,.543,2.614,z*1.346,.201,.133,P.zinc,12).rotation.x=halfPi;
      beam(g,[-.607,2.129,z],[-2.056,3.596,z],.202,P.hinge,0);
      beam(g,[-.636,2.092,z],[-1.412,2.918,z],.297,P.carbon,0);
    }
    pressing(g,0,0,0,[[1.009,2.403],[1.137,2.977],[-.314,4.759],[-.844,4.631],
      [-1.094,4.128],[.122,2.341]],.873,P.armour,.046);
    panel(g,1.521,3.083,0,1.351,1.326,.827,.106,P.grey,.067);
    for(const k of [-1,1]){
      const z=k*.447;
      const pts=[[-3.78,3.389],[-3.64,3.83],[.226,4.418],[2.163,4.08],[2.339,3.833],
        [2.166,3.463],[.411,3.792],[-3.427,3.339]];
      pressing(g,0,0,z,pts,.191,P.carbon,.023);
      pressing(g,0,0,z+k*.095,[[-3.434,3.69],[.196,4.237],[.303,3.943],[-3.217,3.527]],
        .044,P.ceramic);
      beam(g,[-3.393,3.694,z],[-.493,4.899,z],.058,P.hinge,0);
      beam(g,[-.493,4.899,z],[1.894,3.818,z],.063,P.hinge,0);
      hatch(g,1.263,3.92,k*.574,.983,.128,.057,.033,P.zinc).rotation.z=-.178;
      cylinder(g,-3.455,3.6,k*.57,.142,.086,P.grey,9).rotation.x=halfPi;
    }
    for(let j=0;j<5;j++) box(g,-3.282+.617*j,3.579+.084*j,0,.114,.283,.922,P.hinge,0);
    cylinder(g,-.493,4.895,0,.171,1.199,P.housing,9).rotation.x=halfPi;
    cylinder(g,-3.474,3.59,0,.229,.806,P.hinge,12).rotation.x=halfPi;
    for(const s of [-1,1]) cylinder(g,-3.476+s*.179,3.053,0,.032,1.128,P.rubber,6);
    hatch(g,-3.468,2.449,0,.492,.372,.244,.14,P.grey);
    pressing(g,-3.462,2.376,0,[[-.062,0],[-.071,-.181],[-.2,-.324],[-.167,-.482],
      [-.018,-.56],[.158,-.512],[.187,-.349],[.049,-.442],[-.066,-.386],
      [.074,-.169],[.074,0]],.095,P.hinge);
  });
}
