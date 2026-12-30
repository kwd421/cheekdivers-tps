// Inside-facing fittings. Built once with the shell. Keep the broad load
// across the repair sill at range and cull the tools and cloth as a set.
import { box, beam, cylinder } from "../../../engine/world/geometry/primitives.js";
import { repairHull, slungBogie } from "./repair-hull.js";
import { pipe, sheet, plate } from "./citadel.js";
import { face, hatch, pressing, stud, RIGHT } from "./field-cladding.js";
import { R41 as P } from "./garrison-paint.js";

export function detail(g,draw) {
  const start=g.children.length;
  draw();
  for(let i=start;i<g.children.length;i++) g.children[i].userData.interior=true;
}

function wheel(g,x,y,z,r) {
  const parts=[
    [1,-.08,.51,P.rubber,.932],[.862,.121,.178,P.seal,.827],
    [.655,.21,.091,P.rubber,.667],[.566,.254,.11,P.hinge,.604],
    [.447,.31,.053,P.seal],[.192,.347,.147,P.grey,.153],
  ];
  for(const [radius,p,d,color,top=radius] of parts){
    const m=cylinder(g,x,y,z+r*p,r*radius,d*r,color,12,r*top);
    m.rotation.x=RIGHT;
  }
  for(let j=0;j<6;j++){
    const a=j*Math.PI/3+.321;
    stud(g,x+r*.339*Math.cos(a),y+r*.339*Math.sin(a),z+r*.35,r*.049);
  }
}

function cabinet(g,x,y,z,w,h,colour) {
  hatch(g,x,y,z,w,h,.694,.079,colour);
  box(g,x,y+h*.5,z,w+.135,.108,.803,P.hinge,0);
  for(let i=0;i<3;i++){
    const v=y+(i-1)*h*.27;
    hatch(g,x,v,z+.348,w-.139,h*.237,.061,.031,P.seal);
    box(g,x,v+h*.059,z+.396,w*.744,.052,.082,P.grey,0);
  }
  for(const j of [-1,1])
    cylinder(g,x+j*w*.376,y-h*.5-.076,z+.273,.117,.091,P.rubber,8).rotation.x=RIGHT;
}

function checker(g,x,v,z) {
  hatch(g,x,v,z,.76,.532,.468,.075,P.housing);
  hatch(g,x,v+.038,z+.245,.575,.294,.05,.039,P.rubber);
  box(g,x,v+.087,z+.271,.463,.114,.034,P.window,0);
  for(const s of [-1,1]) stud(g,x+.217*s,v-.055,z+.287,.031,s>0?P.ivory:P.hinge);
  pipe(g,[[x-.374,v-.066,z+.113],[x-.591,v-.119,z+.204],
    [x-.632,1.207,z+.329],[x-.466,1.192,z+.419],[x-.235,1.191,z+.343],
    [x-.261,v-.124,z+.163]],.037,P.rubber);
}

function tooling(g) {
  // The press has a split bed for the axle. The wheel sits between it
  // and the punch. The mobile test set and the spanners share the left bay.
  hatch(g,-.994,1.932,-1.451,2.412,.962,.093,.142,P.housing);
  detail(g,()=>{
    for(let k=0;k<7;k++){
      const x=-1.851+.28*k,y=2.169, length=.419-(k%4)*.043;
      // Forged open jaw above a narrowed shank. The ring on the other
      // end catches light at an angle just above the toolboard.
      const t=k<3? .11 : .087;
      pressing(g,x,y,-1.349,[[-t,.058],[-t*.63,.102],[-t*.51,.024],
        [t*.027,-.017],[t*.61,.014],[t*.748,.091],[t,.039],[t,-.038],
        [.031,-.117],[.032,-length],[-.024,-length],[-.033,-.113],[-t,-.023]],.059,P.hinge);
      if(k<5) {
        stud(g,x,y-length,-1.348,.073,P.grey);
        stud(g,x,y-length,-1.329,.041,P.rubber);
      } else {
        hatch(g,x,y-length+.067,-1.349,.087,.219,.092,.032,P.plum);
      }
      stud(g,x,y+.028,-1.337,.029,P.carbon);
    }
    for(const s of [-1,1]){
      box(g,1.142+s*.767,1.503,-1.269,.198,2.577,.298,P.grey,0);
      beam(g,[1.142+s*.526,1.047,-1.136],[1.142+s*.813,1.492,-1.218],.197,P.armour,0);
    }
    box(g,1.14,1.112,-.997,1.849,.143,.61,P.hinge,0);
    box(g,1.076,2.687,-1.218,1.886,.176,.36,P.armour,0);
    cylinder(g,1.13,2.502,-1.073,.098,.347,P.zinc,8);
    wheel(g,1.146,1.728,-.949,.579);
    cabinet(g,-1.223,.753,-.321,1.913,.563,P.plum);
    checker(g,-.581,1.409,-.45);
    for(let i=0;i<3;i++) {
      const x=-1.961+.305*i;
      cylinder(g,x,1.236,-.199,.131,.227,i?P.hinge:P.armour,9);
      cylinder(g,x,1.363,-.198,.101,.044,P.zinc,9);
    }
    for(const s of [-1,1]) hatch(g,1.158+s*.837,.758,-.088,.128,.453,.263,.031,P.housing);
    hatch(g,1.158,.704,.027,1.393,.34,.119,.058,P.carbon);
    for(let i=0;i<4;i++) box(g,.689+i*.311,.703,.101,.12,.31,.044,P.ceramic,0).rotation.z=-.44;
  });
}

function motorCradle(g) {
  // Separate bench for power packs. Two saddles, a gearbox, filter pair
  // and return lines under a half-open roller door.
  const base=1.684;
  cylinder(g,-.526,base,-.879,.531,2.114,P.housing,12).rotation.z=RIGHT;
  cylinder(g,-1.29,base,-.879,.553,.62,P.grey,12,.419).rotation.z=RIGHT;
  box(g,.989,base,-.973,1.073,.782,.815,P.armour,0);
  for(const x of [-.999,.188]){
    box(g,x,1.249,-.806,.214,.293,1.064,P.plum,0);
    cylinder(g,x,base,-.879,.553,.129,P.zinc,12).rotation.z=RIGHT;
  }
  detail(g,()=>{
    for(let i=0;i<6;i++)
      box(g,.621+i*.154,base,-.561,.065,.687,.18,P.hinge,0);
    for(const x of [.715,1.061]){
      cylinder(g,x,base+.086,-.239,.131,.494,P.grey,9,.151);
      cylinder(g,x,base+.353,-.239,.143,.069,P.seal,9);
      pipe(g,[[x,2.083,-.239],[x,2.242,-.243],[x,2.254,-.872],[x,2.073,-.911]],.047,P.rubber);
    }
    hatch(g,-.438,base+.051,-.351,.719,.266,.104,.056,P.seal);
    for(let i=0;i<3;i++) box(g,-.437,base+.114-.064*i,-.296,.552,.022,.023,P.hinge,0);
    pipe(g,[[-1.48,1.675,-.61],[-1.761,1.362,-.237],[-1.792,1.212,.098],
      [-1.721,1.086,.207],[-1.61,.766,.229],[-.93,.631,.248],[-.526,1.084,.211],
      [-.472,1.229,.117],[-.439,1.576,-.314]],.065,P.rubber);
    cabinet(g,.937,.755,-.301,1.712,.563,P.housing);
  });
}

function trackHoist(g,span) {
  // Keep the runner, trolley and the suspended axle on one load line.
  const a=span/2-.258, hook=2.265;
  for(const s of [-1,1]){
    box(g,s*a,1.815,-.617,.24,3.522,.316,P.grey,0);
    beam(g,[s*a,2.571,-.647],[s*(a-.821),3.21,-.647],.143,P.hinge,0);
    hatch(g,s*a,.361,-.62,.498,.377,.621,.068,P.armour);
  }
  box(g,0,3.144,-.583,2*a,.304,.289,P.plum,0);
  for(const s of [-1,1]) box(g,0,3.148+.141*s,-.583,2*a+.087,.059,.433,P.zinc,0);
  hatch(g,hook,3.174,-.508,.931,.443,.617,.093,P.grey);
  cylinder(g,hook,2.877,-.58,.184,.667,P.housing,9).rotation.z=RIGHT;
  for(const s of [-1,1]) {
    cylinder(g,hook+s*.262,2.876,-.576,.217,.059,P.hinge,10).rotation.z=RIGHT;
    beam(g,[hook+s*.126,2.765,-.584],[hook+s*.049,2.653,-.589],.038,P.rubber,0);
  }
  slungBogie(g);
  repairHull(g);
  detail(g,()=>{
    cabinet(g,2.954,.936,-.487,1.061,.821,P.plum);
    hatch(g,3.126,1.464,-.511,.575,.179,.382,.05,P.armour);
    checker(g,3.167,1.815,-.494);
    // One service lead, under its own weight. Return to the socket on
    // the cart, clear of both the drawer fronts and the lifted wheels.
    pipe(g,[[3.637,2.183,-.503],[3.492,2.066,-.287],[3.591,1.284,-.148],
      [3.482,.489,-.093],[3.133,.423,-.041],[2.818,.584,-.054],
      [2.523,1.194,-.073],[2.513,1.309,-.383]],.041,P.rubber);
    for(const s of [-1,1]) stud(g,2.947+s*.459,1.311,-.066,.044,P.hinge);
  });
}

// Field line store. The drum is held off the surface by two feet.
// A loose end feeds the tester, a second cable is ready to deploy.
function lineStore(g) {
  const r=.569, y=1.819;
  for (const s of [-1,1]) {
    const x=1.627*s;
    face(g,x,0,-.733,-.87*s,()=>{
      for(const k of [-1,1]) {
        beam(g,[-.542,1.16,.423*k],[.556,1.16,.423*k],.057,P.hinge,0);
        beam(g,[-.52,1.16,.423*k],[0,y,.423*k],.051,P.zinc,0);
        beam(g,[.52,1.16,.423*k],[0,y,.423*k],.064,P.hinge,0);
      }
      cylinder(g,0,y,0,.112,.972,P.grey,8).rotation.x=RIGHT;
      const cable=s>0?P.felt:P.plum;
      for(let i=0;i<6;i++)
        cylinder(g,0,y,(i-2.5)*.095,r-.137,.094,i%2?P.rubber:cable,12).rotation.x=RIGHT;
      for(const k of [-1,1]) {
        const z=k*.337;
        cylinder(g,0,y,z,r,.071,P.carbon,14).rotation.x=RIGHT;
        for(let j=0;j<7;j++){
          const a=(j+.067*s)*Math.PI*2/7;
          const spoke=hatch(g,.33*Math.cos(a),y+.33*Math.sin(a),z+.046,.435,.096,.063,.032,P.housing);
          spoke.rotation.z=a;
        }
        cylinder(g,0,y,z+.047,r*.33,.074,P.rubber,8).rotation.x=RIGHT;
      }
    });
  }
  checker(g,.234,1.395,-.557);
  pipe(g,[[1.423,1.585,-.573],[1.037,1.426,-.36],[.81,1.211,-.069],
    [.56,1.183,.066],[.39,1.089,.184],[.234,.81,.28],[-.582,.714,.245],
    [-.722,1.097,.173],[-.846,1.192,.051],[-1.28,1.474,-.686]],.049,P.plum);
}

function signalBench(g) {
  // Open service cases behind the mat. A short lead hangs from the
  // tester on the sill, while the handset lies on top of the field set.
  box(g,0,1.148,-.501,4.191,.043,.949,P.plum,0);
  for(const [x,y] of [[-1.671,1.415],[-1.471,1.909]]) {
    hatch(g,x,y,-.917,1.103,.476,.903,.097,P.rubber);
    hatch(g,x,y+.148,-.914,1.157,.066,.928,.026,P.hinge);
    for(const s of [-1,1]) {
      box(g,x+s*.372,y+.127,-.435,.128,.177,.077,P.seal,0);
      box(g,x+s*.361,y+.128,-.393,.069,.066,.023,P.grey,0);
    }
    hatch(g,x,y-.014,-.446,.365,.088,.11,.037,P.carbon);
  }
  hatch(g,.236,1.223,-1.048,1.405,.161,.726,.056,P.grey);
  hatch(g,.236,1.654,-1.048,1.287,.709,.704,.08,P.armour);
  hatch(g,.207,1.64,-.715,1.099,.533,.122,.043,P.grey);
  hatch(g,.162,1.672,-.635,.598,.337,.063,.033,P.window);
  checker(g,1.641,1.4,-.38);
  detail(g,()=>{
    pipe(g,[[.57,1.96,-.833],[.753,1.883,-.498],[.812,1.348,-.36],
      [.737,1.192,-.167],[.459,1.181,-.317],[.517,1.557,-.618]],.024,P.rubber);
    for(const s of [-1,1]) {
      const x=.129+s*.454;
      stud(g,x,1.742,-.645,.083,P.seal);
      stud(g,x,1.515,-.635,.047,P.zinc);
      hatch(g,x,2.038,-.961,.273,.222,.394,.076,P.seal);
      hatch(g,x,1.604,-1.047,.084,.791,.763,.032,P.felt);
    }
    hatch(g,.129,2.107,-.964,.793,.15,.209,.055,P.seal);
    // The rear task lamp clears the lowest roller slat.
    const y=2.254;
    beam(g,[-.992,1.16,-.629],[-.951,y,-.722],.059,P.hinge,0);
    beam(g,[-.951,y,-.722],[-.494,y+.099,-.645],.052,P.carbon,0);
    cylinder(g,-.481,y,-.649,.186,.179,P.zinc,8,.097).rotation.z=.326;
    cylinder(g,-.452,y-.079,-.643,.153,.037,P.ivory,8).rotation.z=.326;
    for(let k=0;k<3;k++) {
      const x=-.914+k*.181;
      cylinder(g,x,1.214,-.194,.046,.208,P.housing,6).rotation.x=RIGHT;
      cylinder(g,x,1.213,-.39,.022,.208,P.zinc,6).rotation.x=RIGHT;
    }
  });
}

export function repairBench(g,w,z,span,room) {
  const heavy=w>=12, lifts=heavy?13:w>=10?10:9;
  const head=.24+lifts*.242;
  // The room is recessed far enough to see the return and its window
  // jamb in an oblique approach. Across the front sits a fixed hoist.
  face(g,0,0,z,0,()=>{
    const depth=heavy ? 2.805 : 1.597;
    hatch(g,0,2.211,-depth-.139,span+.179,4.092,.251,.178,P.rubber);
    plate(g,0,2.235,-depth,span-.243,3.788,0,P.carbon);
    for(const s of [-1,1]) box(g,s*(span*.5+.031),1.946,-depth/2-.1555,.152,3.819,depth-.201,P.carbon,0);
    if(heavy){
      box(g,0,.251,-depth/2-.0275,span-.079,.15,depth+.13,P.hinge,0).userData.footing=true;
      trackHoist(g,span);
    }else{
      box(g,0,.68,-.665,span-.055,.87,1.256,P.seal,0);
      box(g,0,1.051,-.577,span-.061,.154,1.296,P.grey,0);
      if(room==="radio") {
        for(const s of [-1,1]) {
          const x=s*(span*.5-1.049);
          hatch(g,x,.607,.003,1.692,.584,.129,.093,P.housing);
          hatch(g,x,.629,.069,1.526,.424,.073,.061,P.armour);
          for(let i=0;i<3;i++)
            box(g,x+s*.241,.549+i*.086,.124,.514,.043,.049,P.seal,0);
          box(g,x-s*.479,.617,.145,.057,.281,.078,P.hinge,0);
        }
        detail(g,()=>w>8 ? lineStore(g) : signalBench(g));
      }
      else if(w<10) motorCradle(g);
      else tooling(g);
    }
    for(let i=lifts;i<14;i++) {
      const y=.36+i*.242;
      sheet(g,0,0,span-.011,[[-.295,y-.12],[-.102,y-.12],[-.12,y+.077],
        [-.177,y+.117],[-.305,y+.117]],P.housing);
      box(g,0,y+.026,-.101,span-.102,.035,.021,P.grey,0);
    }
    hatch(g,0,head,-.081,span,.163,.233,.047,P.carbon);
    box(g,-.511,head-.093,-.217,2.463,.089,.249,P.reflector,0);
  });
}

function coat(g,x,z,cloth=P.grey) {
  beam(g,[x-.481,2.294,z],[x+.481,2.297,z],.039,P.hinge,0);
  for (const s of [-1,1])
    beam(g,[x+s*.439,2.292,z],[x+s*.443,2.262,z-.478],.044,P.zinc,0);
  pipe(g,[[x+.07,2.293,z],[x+.038,2.344,z],[x-.034,2.329,z],[x,2.214,z]],.016,P.hinge);
  pressing(g,x,2.204,z,[[0,.054],[-.315,-.068],[-.447,-.297],[-.398,-.552],
    [-.291,-.542],[-.227,-.277],[-.238,-.607],[-.277,-.732],[-.037,-.7],
    [.003,-.642],[.04,-.696],[.239,-.739],[.202,-.267],
    [.314,-.543],[.445,-.521],[.377,-.322],[.39,-.248],[.324,-.061]],.13,cloth);
  pressing(g,x,2.204,z+.081,[[-.128,.028],[0,-.144],[.127,.03],[.098,-.116],[0,-.297],[-.102,-.099]],.061,P.seal);
  box(g,x,1.758,z+.07,.027,.523,.028,P.felt,0);
  for(const s of [-1,1]){
    const a=x+s*.372;
    box(g,a,1.749,z+.059,.109,.039,.03,P.ceramic,0).rotation.z=s*.18;
    box(g,a-s*.046,2.049,z+.036,.105,.094,.097,P.seal,0).rotation.z=s*.37;
  }
  hatch(g,x+.136,1.883,z+.093,.13,.144,.041,.032,P.housing);
  box(g,x+.137,1.931,z+.124,.151,.032,.02,P.seal,0);
  hatch(g,x-.121,1.919,z+.082,.111,.089,.037,.025,P.armour);
}

function helmet(g,x,y,z) {
  cylinder(g,x,y+.183,z,.242,.263,P.armour,10,.191);
  cylinder(g,x,y+.032,z,.248,.062,P.rubber,10,.239);
  cylinder(g,x,y+.333,z,.191,.076,P.housing,10,.097);
  hatch(g,x,y+.151,z+.195,.408,.17,.112,.071,P.seal);
  for(const s of [-1,1]){
    const a=s*.161;
    pressing(g,x+a,y+.273,z,[[-s*.091,-.012],[s*.107,.167],[s*.078,-.088]],.147,P.carbon);
    pressing(g,x+a,y+.269,z+.078,[[-s*.048,.013],[s*.077,.113],[s*.049,-.017]],.016,P.plum);
    box(g,x+s*.083,y+.157,z+.259,.123,.035,.017,P.window,0).rotation.z=s*.279;
  }
}

function gear(g,x,z,i) {
  // Open cubby and a half-open locker. The hook is on a transverse
  // bar on the bed end, over a folded bag on the shelf below.
  const a=x+.346;
  hatch(g,x,1.781,z-.102,2.256,1.496,.441,.115,P.armour);
  hatch(g,a,1.79,z+.122,1.234,1.307,.094,.044,P.rubber);
  hatch(g,a,1.349,z+.372,1.248,.058,.485,.023,P.hinge);
  hatch(g,x-.751,1.773,z+.288,.651,1.347,.096,.039,P.grey).rotation.y=-.54;
  for(let k=0;k<3;k++)
    beam(g,[x-.929,2.304-.082*k,z+.263],[x-.59,2.304-.082*k,z+.463],.041,P.carbon,0);
  hatch(g,x-.548,1.759,z+.485,.106,.258,.069,.033,P.seal);
  if(!i) coat(g,a,z+.587,P.cloth);
  else {
    // The next watch has already taken its vest. The other kit has
    // been rolled into a pack and the helmet is back on its shelf.
    box(g,a,1.891,z+.355,1.201,.065,.486,P.grey,0);
    helmet(g,a,1.923,z+.338);
    for(const s of [-1,1]) {
      const p=a+s*.244;
      cylinder(g,p,1.618,z+.449,.184,.463,s>0?P.grey:P.cloth,9).rotation.x=RIGHT;
      cylinder(g,p,1.621,z+.688,.076,.039,P.felt,8).rotation.x=RIGHT;
    }
  }
  hatch(g,a,1.236,z+.376,.893,.17,.555,.069,P.felt);
  for(let k=0;k<(i?2:3);k++) hatch(g,x-.449,1.155+.111*k,z+1.026-.019*k,.69,.114,.397,.051,k?P.cloth:P.housing);
  if(!i) helmet(g,x+.231,1.104,z+1.038);
  else {
    hatch(g,x+.267,1.318,z+.912,.622,.413,.594,.106,P.housing);
    for(const s of [-1,1]) box(g,x+.267+s*.156,1.321,z+.903,.053,.426,.661,P.felt,0);
  }
}

function hotLine(g,x,z,i) {
  // Insulated food carrier with over-centre clamps, serving trays
  // and a pair of soup wells with one lid propped behind the counter.
  if(!i) {
    hatch(g,x,1.724,z+.519,1.852,.718,1.029,.122,P.plum);
    hatch(g,x,2.081,z+.538,1.906,.194,1.082,.083,P.grey);
    for(const s of [-1,1]) {
      hatch(g,x+.574*s,1.975,z+1.071,.191,.288,.083,.04,P.zinc);
      box(g,x+.574*s,2.04,z+1.121,.109,.171,.048,P.seal,0);
    }
    hatch(g,x,1.691,z+1.025,.641,.219,.118,.069,P.seal);
    box(g,x,1.702,z+1.091,.425,.072,.031,P.ceramic,0);
  } else if(i===1) {
    for(const s of [-1,1]) {
      const a=x+.582*s;
      for(let j=0;j<(s>0?8:4);j++)
        hatch(g,a,1.41+j*.082,z+.573,1.091,.079,.863,.1,j%2?P.hinge:P.ceramic).rotation.y=s*.013*j;
      for (let k=-1;k<=1;k++) hatch(g,a+k*.318,1.74+(s>0?.328:0),z+.786,.267,.071,.221,.036,P.grey);
    }
  } else {
    for (const s of [-1,1]){
      const a=x+.616*s;
      cylinder(g,a,1.601,z+.566,.472,.476,P.hinge,12,.489);
      cylinder(g,a,1.83,z+.566,.512,.089,P.zinc,12);
      cylinder(g,a,1.866,z+.566,.443,.04,P.felt,12);
      if (s>0) {
        cylinder(g,a,1.976,z+.566,.447,.178,P.grey,12,.311);
        cylinder(g,a,2.104,z+.566,.102,.092,P.rubber,8);
      } else {
        cylinder(g,a,1.882,z-.071,.477,.094,P.zinc,10,.374).rotation.x=-1.237;
        beam(g,[a,1.854,z+.56],[a+.274,2.281,z+.77],.061,P.ceramic,0);
      }
    }
  }
}

function mess(g,x,z,i,room) {
  // The urn, paired mess trays and a drying rack form one serving line.
  hatch(g,x,1.21,z+.548,2.48,.222,1.248,.068,P.armour);
  hatch(g,x,1.333,z+.559,2.506,.084,1.272,.039,P.zinc);
  if(room==="galley") return hotLine(g,x,z,i);
  if(i===0) {
    const a=x-.278;
    for(const [y,r,h,c] of [[1.44,.439,.113,P.rubber],[1.823,.402,.687,P.ceramic],
      [2.157,.427,.073,P.hinge],[2.231,.387,.11,P.grey],[2.31,.093,.101,P.seal]])
      cylinder(g,a,y,z+.567,r,h,c,10);
    for(const s of [-1,1]) {
      const b=a+s*.378;
      pipe(g,[[b,1.849,z+.571],[b+.19*s,1.866,z+.564],
        [b+.19*s,2.038,z+.563],[b,2.064,z+.56]],.047,P.felt);
    }
    box(g,a,1.697,z+1.048,.107,.085,.278,P.seal,0);
    cylinder(g,a,1.648,z+1.128,.051,.136,P.hinge,7);
    box(g,a,1.774,z+1.093,.148,.096,.102,P.plum,0);
  } else {
    const n=i===1?2:5;
    for(let k=0;k<n;k++){
      const y=1.415+.088*k;
      hatch(g,x-.419,y,z+.683,.914,.09,.734,.082,k%2?P.grey:P.ceramic).rotation.y=.05*k;
    }
    const y=1.443+.088*(n-1);
    cylinder(g,x-.523,y+.091,z+.733,.163,.21,P.grey,9,.283);
    cylinder(g,x-.523,y+.199,z+.733,.256,.01,P.felt,9);
    if(i===2) for(let j=0;j<4;j++)
      cylinder(g,x-.67+j*.313,1.891,z+.044,.338,.082,P.zinc,9,.384).rotation.z=1.258;
    if(i===2) box(g,x-.219,1.544,z+.05,1.67,.183,.486,P.housing,0);
  }
  const a=x+.371;
  cylinder(g,a,1.528,z+.914,.144,.31,P.ivory,9,.157);
  cylinder(g,a,1.686,z+.914,.122,.018,P.felt,9);
  pipe(g,[[a+.104,1.445,z+.914],[a+.239,1.485,z+.914],
    [a+.244,1.611,z+.914],[a+.112,1.637,z+.914]],.026,P.ceramic);
}

export function quarters(g,x,z,i,room) {
  const side=i===0?-1:1;
  // A loose kit roll, jacket and a stowed helmet live behind the jambs,
  // beyond the throw opening. The breakable and its sash stay aligned.
  detail(g,()=>{
    if(room==="mess" || room==="galley") return mess(g,x,z,i,room);
    if(room==="kit" && i!==1) return gear(g,x,z,i);
    for(const y of [.89,1.989]) {
      box(g,x,y,z,2.078,.105,.962,P.grey,0);
      hatch(g,x,y+.156,z,1.973,.183,.904,.063,P.ceramic);
      const rolled=i===1 && y>1;
      const cloth=[P.cloth,P.armour,"#8b8073"][i];
      if(rolled){
        for(const j of [0,1])
          hatch(g,x-.473,y+.327+.144*j,z,.884,.139,.808,.05,j?cloth:P.grey);
      }else{
        hatch(g,x-.251*side,y+.198,z+.008,1.534,.19,.924,.04,cloth);
        for (const k of [-.375,.375]) box(g,x+k,y+.273,z,.052,.066,.975,P.felt,0);
      }
      hatch(g,x+.664*side,y+.301,z,.473,.181,.841,.074,P.ivory).rotation.z=.153*side;
    }
    for (const k of [-1,1]) {
      const a=x+k*1.012;
      box(g,a,1.204,z+.455,.068,2.214,.06,P.hinge,0);
      box(g,a,2.42,z,.077,.047,.964,P.hinge,0);
    }
    if(i===1) {
      coat(g,x-.376,z+.84,room==="kit"?P.grey:"#b2a18d");
      if(!room) helmet(g,x+.327,1.101,z+.947);
    }else if(i===0){
      hatch(g,x-.19,1.389,z+.769,.706,.388,.572,.144,P.cloth);
      hatch(g,x-.22,1.311,z+1.073,.411,.203,.137,.052,P.felt);
      for(const a of [-.403,.04])box(g,x+a,1.399,z+1.047,.049,.416,.113,P.armour,0);
      cylinder(g,x+.358,1.297,z+.976,.128,.271,P.hinge,8);
      cylinder(g,x+.358,1.432,z+.976,.107,.015,P.seal,8);
    }else{
      hatch(g,x-.638,1.378,z+.167,.483,.362,.603,.072,P.carbon);
      box(g,x-.638,1.397,z+.484,.29,.054,.058,P.hinge,0);
      for(const v of [-1,1]){
        const pos=x+.175*v+.185;
        hatch(g,pos,1.181,z+1.038,.264,.153,.411,.044,P.rubber);
        hatch(g,pos,1.347,z+.967,.238,.219,.228,.037,P.felt);
        box(g,pos,1.382,z+1.077,.187,.035,.043,P.grey,0);
      }
    }
  });
}
