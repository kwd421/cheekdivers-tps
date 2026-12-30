// Fixed fittings on the two civilian plants. The moving dishes, contact
// lamps, inlet, waterwheel and instrument needles keep their own pivots.
import { box, cylinder, beam } from "../../../engine/world/geometry/primitives.js";
import { panel, pipe, plate, sheet, standingSeam } from "./citadel.js";
import { face, hatch, pressing, stud, RIGHT } from "./field-cladding.js";
import { INSET, RIM, EDGE, SIGNAL, STEEL, BLUE, COIL, RIB, LID, FRAME, DEEP,
  IVORY, TIP, PLATE } from "./factory-paint.js";

// The breaker cupboard has a formed door and a separate kick plate.
// Its returned edges keep the seal in the shade below the rain lip.
export function disconnect(g,x,y,z,w,h,paint) {
  hatch(g,x,y,z,w,h,.142,.095,RIM);
  hatch(g,x,y,z+.083,w-.074,h-.084,.052,.069,INSET);
  hatch(g,x,y,z+.114,w-.121,h-.135,.042,.063,paint);
  plate(g,x,y-.084,z+.138,w-.203,h-.512,0,STEEL,PLATE.iron);
  sheet(g,x,z,w+.041,[[-.094,y+h*.5-.081],[.174,y+h*.5-.114],[.21,y+h*.5-.137],
    [.213,y+h*.5-.06],[.148,y+h*.5+.013],[-.085,y+h*.5+.062]],STEEL);
  const u=x-w*.5+.134;
  for(const v of [-1,1]) {
    cylinder(g,u,y+v*h*.312,z+.127,.041,.163,LID,8);
    stud(g,x+.225*w,y+v*h*.416,z+.139,.029,EDGE);
  }
  hatch(g,x+.212*w,y+.063,z+.156,.142,.318,.033,.048,RIB);
  sheet(g,x+.212*w,z+.159,.071,[[.117,y+.148],[.054,y+.181],[-.014,y+.159],
    [-.009,y+.109],[.054,y+.118],[.076,y+.081],[.076,y-.029],[.121,y-.042]],LID);
}

// Five courses of interlocking pantiles. The thick leading edge hangs
// over the lower course, with a hollow roll facing the rain gutter.
export function roofTiles(g,side,paint) {
  const curve=[];
  for(let k=0;k<10;k++) for(const [u,y] of [[0,.128],[.107,.124],[.169,.151],[.242,.218],[.301,.225],[.366,.186]]) {
    curve.push([-.202*10+k*.404+u,y+.007*Math.sin(3.1*k)]);
  }
  curve.push([2.02,.127],[2.021,.076],[-2.021,.074]);
  for(let i=0;i<5;i++) {
    const x=side*(i*.639-1.278), row=i===4?curve:curve.map(([z,y])=>[z,y-.0027*i]);
    const first=g.children.length;
    sheet(g,0,0,.657,row,i===2 ? TIP : paint);
    const course=g.children[first];
    course.rotation.z=side*.066;
    course.position.x+=x;
    course.position.y=.017;
    // Expose the lip shadow on both roof returns.
    for(const s of [-1,1]) {
      const v=x+side*.286;
      box(g,v,.146,s*2.027,.062,.081,.029,FRAME,0).rotation.z=side*.066;
    }
  }
}

function pipeShoe(g,x,z) {
  // A strap wraps the pressure line. The hanger goes up to the rail,
  // the strain relief comes off the underside of the same shoe.
  cylinder(g,x,3.09,z,.31,.087,STEEL,12).rotation.z=RIGHT;
  cylinder(g,x,3.09,z,.279,.153,SIGNAL,12).rotation.z=RIGHT;
  for(const s of [-1,1]) {
    const u=x+.209*s;
    beam(g,[x,3.317,z],[u,3.682,z-.048],.067,RIB,0);
    beam(g,[u,3.656,z-.048],[u,5.433,z-.049],.063,STEEL,0);
    box(g,u,5.379,z-.049,.147,.185,.18,BLUE,0);
  }
  panel(g,x,5.325,z-.052,.811,.976,.076,.077,RIB);
  panel(g,x,3.641,z-.042,.514,.164,.086,.033,STEEL);
  cylinder(g,x,3.794,z-.06,.091,.19,FRAME,8);
  cylinder(g,x,4.29,z-.06,.047,.938,INSET,7);
  for(let j=0;j<3;j++) cylinder(g,x,3.936+j*.124,z-.06,.114,.087,IVORY,8,.062);
  cylinder(g,x,5.013,z-.06,.064,.737,COIL,8);
}

export function intakePlant(g) {
  // Ridge saddle through the pantiles, with twin webs under the bus.
  const ridge=-10.3;
  pressing(g,ridge,0,-6.697,[[-.811,4.333],[0,4.848],[.811,4.333],[.829,4.467],
    [.379,4.771],[.322,5.294],[-.322,5.294],[-.379,4.771],[-.829,4.467]],1.275,RIB);
  for(const s of [-1,1]) {
    const flare=[[.204,4.803],[.359,4.781],[1.124,5.398],[.901,5.427],[.347,5.135]];
    pressing(g,ridge,0,-6.198,flare.map(([x,y])=>[s*x,y]),.223,COIL);
    beam(g,[ridge+s*.839,4.429,-7.199],[ridge+s*.058,4.928,-7.199],.131,STEEL,0);
    stud(g,ridge+s*.289,4.798,-6.015,.052,EDGE);
    for(const z of [-6.951,-6.341]) cylinder(g,ridge+.264*s,5.169,z,.044,.313,LID,8);
  }
  hatch(g,ridge,5.014,-6.026,.412,.377,.123,.097,INSET);
  cylinder(g,ridge,5.014,-5.952,.148,.126,STEEL,10).rotation.x=RIGHT;
  stud(g,ridge,5.014,-5.877,.097,SIGNAL);
  for(const x of [-6.03,-4.16,-2.17]) pipeShoe(g,x,-6.15);
  for(const s of [-1,1]) {
    // Roll the back wall into the valve chest, including the outlet
    // gland opposite the channel. Keep the wet sill and rake clear.
    const x=s*1.77;
    panel(g,x,.174,-6.512,.424,.395,3.253,.074,RIB,.052);
    face(g,s*2.013,0,-5.49,s*RIGHT,()=>{
      pressing(g,0,0,.033,[[-.981,.126],[.985,.128],[.933,.81],[.556,1.131],
        [-.633,1.124],[-.965,.904]],.142,STEEL);
      hatch(g,-.083,.622,.114,1.289,.533,.061,.064,RIM);
      plate(g,-.083,.623,.148,1.136,.413,0,EDGE,PLATE.iron);
      for(const u of [-.676,.588]){
        pressing(g,u,0,.042,[[-.073,.887],[.074,1.107],[.056,3.451],[-.06,3.451]],.091,BLUE);
        for(const v of [1.233,2.671]) stud(g,u,v,.103,.042,LID);
      }
      if(s===1) disconnect(g,-.019,2.21,.014,.925,1.726,COIL);
    });
    face(g,x*.567,0,-6.527,Math.PI,()=>{
      hatch(g,0,1.764,.028,.892,2.511,.127,.063,STEEL);
      plate(g,0,1.763,.095,.751,2.383,0,RIB);
      for(const y of [1.297,2.219]) hatch(g,0,y,.134,.936,.129,.09,.038,BLUE);
    });
    pipe(g,[[x,2.908,-6.529],[x-.269*s,3.231,-6.714],[x-.538*s,3.314,-6.721],
      [s*.769,3.33,-6.678],[s*.316,3.414,-6.612],[s*.208,3.675,-6.311]],.072,INSET);
    beam(g,[s*.158,4.299,-6.302],[s*.951,5.423,-6.227],.135,COIL,0);
    for(const i of [-1,1]) {
      const u=(s<0 ? -10.3 : 0)+i*.456;
      sheet(g,u,-6.199,.096,[[-.527,5.413],[-.431,5.271],[.36,5.236],
        [.486,5.372],[.465,5.501],[-.512,5.55]],STEEL);
    }
  }
  face(g,0,0,-6.539,Math.PI,()=>disconnect(g,0,1.789,.027,.956,2.825,BLUE));
  for(const x of [-11.384,-8.542,-5.971,-3.343,-.658,1.512]) {
    // Access covers on the rear of the power bus. The sixteen live
    // front panes remain unobstructed along their complete run.
    const width=x===-11.384 || x===1.512 ? .736 : 2.219;
    hatch(g,x,5.704,-6.602,width,.279,.069,.071,RIB);
    plate(g,x,5.707,-6.639,width-.136,.161,Math.PI,STEEL,PLATE.iron);
  }
}

export function shedFittings(g,feed) {
  // Clamped generator coupling, set behind the wheel. No cylinder or
  // drip moulding enters the swept annulus of the wooden bucket ends.
  for(const [z,r,w,c] of [[1.315,.76,.054,FRAME],[1.347,.604,.035,RIM],[1.373,.369,.038,STEEL]])
    cylinder(g,.27,1.565,z,r,w,c,20).rotation.x=RIGHT;
  for(let k=0;k<8;k++){
    const a=k*Math.PI/4;
    stud(g,.27+.677*Math.cos(a),1.565+.677*Math.sin(a),1.354,.048,SIGNAL);
  }
  // The governor sits on a tee. Its support carries the two halves of
  // the collar rather than passing through the meter or throttle.
  cylinder(g,feed,1.731,1.904,.186,.552,RIM,12).rotation.x=RIGHT;
  cylinder(g,feed,.175,1.742,.406,.311,STEEL,12,.302);
  for(const s of [-1,1]) {
    const x=feed+.391*s;
    beam(g,[feed,2.49,1.724],[x,2.04,2.016],.083,BLUE,0);
    sheet(g,x,1.906,.082,[[-.023,1.826],[.051,2.162],[.109,2.174],[.106,1.834]],RIB);
  }
  for(const y of [.598,2.403]) cylinder(g,feed,y,1.74,.304,.063,LID,12);
  // Service hatches discharge to the flood side. The gable and sill
  // have different ledges so the timber stays out of standing water.
  for(const s of [-1,1]) {
    const x=s*1.667;
    sheet(g,x,-2.297,1.064,[[.136,2.421],[-.281,2.308],[-.285,2.198],[-.143,2.235],[.136,2.25]],FRAME);
    face(g,x,0,-2.251,Math.PI,()=>{
      hatch(g,0,.918,.019,.946,.387,.066,.041,STEEL);
      plate(g,0,.921,.055,.824,.29,0,LID,PLATE.iron);
    });
    for(const z of [-2.457,1.467]) {
      // Bargeboard keys catch the verge over the exposed tile mouths.
      const u=s*1.799;
      const brace=pressing(g,u,3.002,z,[[-.374,0],[.374,0],[.294,.126],[.148,.134],
        [.079,.428],[-.058,.457],[-.132,.146],[-.335,.117]],.113,DEEP);
      if(s<0) brace.rotation.y=Math.PI;
    }
    face(g,s*2.5,0,-.47,s*RIGHT,()=>{
      sheet(g,0,0,2.956,[[-.116,2.868],[.313,2.715],[.346,2.609],
        [.295,2.579],[.172,2.622],[-.114,2.733]],FRAME);
      for(const u of [-1.166,1.166]) {
        sheet(g,u,0,.068,[[-.089,2.352],[.264,2.642],[.187,2.706],[-.088,2.558]],STEEL);
        box(g,u,1.746,.069,.047,1.408,.047,IVORY,0);
      }
      for(const u of [-.409,.411]) box(g,u,1.781,.099,.094,1.431,.071,FRAME,0);
    });
  }
}

// Below the four printed screens a clipped compressor chest takes the
// diagonal stays. Leave a clear slot in front for the travelling shelf
// and the two sliding street-level outlets.
export function towerBase(g,sill,paint) {
  panel(g,0,-.116,0,7.306,7.306,.84,.411,STEEL,.084);
  panel(g,0,.701,0,7.191,7.192,3.741,.314,COIL);
  panel(g,0,2.411,0,7.247,7.249,.167,.312,IVORY);
  panel(g,0,4.294,0,7.302,7.302,.289,.345,STEEL,.13);
  panel(g,0,4.554,0,6.411,6.41,sill-4.527,.271,INSET);
  for(const side of [RIGHT,Math.PI,-RIGHT]) face(g,0,0,0,side,()=>{
    // Deep exhaust blades alternate with the load paths of the tower.
    for(let i=0;i<6;i++) {
      const y=4.956+i*.438;
      sheet(g,0,3.226,5.67,[[-.161,y+.123],[.111,y-.171],[.287,y-.209],
        [.281,y-.117],[.018,y+.123]],i%2?RIB:COIL);
    }
    for(const s of [-1,1]) {
      const x=s*2.781;
      sheet(g,x,3.278,.166,[[-.211,4.491],[.352,4.531],[.229,7.889],
        [.084,8.066],[-.201,8.118]],STEEL);
      for(const y of [4.932,6.218,7.672]) stud(g,x,y,3.603,.064,SIGNAL);
      sheet(g,s*1.647,0,2.721,[[3.527,4.335],[3.711,4.145],[3.719,4.001],[3.529,4.102]],RIB);
      hatch(g,s*1.673,2.373,3.616,2.37,3.146,.113,.132,RIB);
      plate(g,s*1.672,2.355,3.676,2.199,2.977,0,BLUE);
      for(const v of [1.017,3.741]) {
        hatch(g,s*1.669,v,3.709,2.197,.182,.106,.061,STEEL);
        for(const k of [-1,1]) stud(g,s*1.667+k*.889,v,3.771,.053,LID);
      }
    }
    if(side===Math.PI) {
      for(const s of [-1,1]) disconnect(g,s*1.659,2.347,3.643,1.856,2.679,COIL);
      for(const s of [-1,1]) pipe(g,[[s*.661,1.349,3.739],[s*.338,1.524,3.804],
        [s*.244,3.317,3.848],[s*.371,3.898,3.824],[s*.74,4.224,3.531]],.094,INSET);
    } else {
      // Formed grilles in the two access doors and a raised inlet
      // housing wrapping around the central split.
      for(const s of [-1,1]) {
        hatch(g,s*1.673,2.487,3.725,1.876,1.676,.069,.129,RIM);
        for(let i=0;i<7;i++) box(g,s*1.673,1.806+i*.222,3.79,1.604,.102,.132,STEEL,0).rotation.x=.479;
      }
      sheet(g,0,3.53,.606,[[.031,.723],[.293,.612],[.267,1.645],[.158,2.884],
        [.171,4.181],[.044,4.342]],BLUE);
      for(const y of [1.422,2.657,3.341]) box(g,0,y,3.749,.654,.126,.272,SIGNAL,0);
    }
  });
  // Flanged supply risers above the two rolling outlets. Clear the
  // inboard passage between the pair where the bundle is docked.
  for(const s of [-1,1]) {
    // Clamp each pressure line to the slab behind the rising tray.
    cylinder(g,s*.41,4.586,3.41,.243,.217,RIB,8);
    cylinder(g,s*.41,7.948,3.41,.25,.281,STEEL,8);
    for(const y of [4.825,6.027,7.548]) cylinder(g,s*.41,y,3.41,.254,.134,SIGNAL,8);
    for(const x of [1.129,3.129]) box(g,x*s,3.798,3.671,.147,.617,.167,STEEL,0);
    hatch(g,s*2.17,4.019,3.691,2.247,.266,.134,.114,paint);
  }
}

// Sheet clearance runs from the back of each pair of rollers to the
// front edge of the hood. The proof copy turns up through the lower one.
export function deliveryHead(g,x,row,lip,roof) {
  const a=roof?1.154:.947, rear=roof?-1.54:-.364;
  const floor=roof?-.811:-.88, crown=roof?.911:1.008, mid=(floor+crown)*.5;
  face(g,x,row,lip,0,()=>{
    const back=roof?-.607:-.264;
    panel(g,0,floor,(back+rear)*.5,2*a+.299,back-rear,crown-floor,.103,COIL);
    hatch(g,0,mid,back+.021,2*a,crown-floor-.12,.066,.064,INSET);
    const rain=[[rear+.017,crown-.062],[roof?-.642:-.272,crown+.176],[-.227,crown+.127],
      [-.067,crown+.066],[-.129,crown-.047],[rear+.017,crown-.143]];
    sheet(g,0,0,2*a+.263,rain,roof?RIB:DEEP);
    panel(g,0,crown-.076,-.119,2*a+.274,.13,.11,.038,roof?IVORY:FRAME);
    for(const s of [-1,1]) {
      const u=a*s;
      sheet(g,u,0,.135,[[rear+.019,floor+.019],[-.172,floor-.027],[-.05,floor+.136],
        [-.046,crown-.109],[-.267,crown+.061],[rear+.019,crown-.09]],COIL);
      hatch(g,u,mid,-.053,.149,crown-floor-.227,.088,.055,IVORY);
      for(const v of [-1,1]) stud(g,u,mid+v*((crown-floor)*.5-.184),.002,.041,RIM);
      const y=s<0 ? (roof?-.624:-.58) : (roof?.739:.685);
      const z=roof?-.137:-.152,r=roof?.124:.087;
      cylinder(g,0,y,z,r,a*2-.074,SIGNAL,12).rotation.z=RIGHT;
      for(const b of [-1,1]) {
        cylinder(g,b*a,y,z,r+.029,.18,STEEL,12).rotation.z=RIGHT;
        cylinder(g,b*(a+.099),y,z,r*.59,.048,RIB,6).rotation.z=RIGHT;
      }
      // The geared side cases clasp the bearing shafts.
      face(g,u+s*.081,0,roof?-.274:-.186,s*RIGHT,()=>{
        hatch(g,0,mid,0,.311,crown-floor-.167,.112,.088,RIM);
        for(const dy of [-.224,0,.224]) hatch(g,0,mid+dy,.064,.242,.097,.046,.024,STEEL);
      });
      sheet(g,s*a*.722,0,.11,[[rear+.009,floor-.58],[roof?-.245:-.058,floor-.039],[roof?-.695:-.213,floor+.026],
        [rear+.009,floor-.198]],STEEL);
    }
    const apron=roof?.131:.015;
    panel(g,0,floor-.093,(rear+apron+.011)*.5,2*a+.237,apron-rear-.011,.138,.088,STEEL);
    if(roof) {
      plate(g,0,0,-.542,a*1.861,.518,0,DEEP,PLATE.iron);
      for(const s of [-1,1]) pipe(g,[[s*.775,crown-.002,-.364],[s*.743,crown+.207,-.65],
        [s*.597,crown+.243,-.863],[s*.57,crown+.249,-1.469]],.057,STEEL);
    }
  });
}

// Walkable service strips on the crown. Brackets bring each corner of
// the lattice down to the apron. Keep the front clear for the lift.
export function towerApron(g,mid,h,width) {
  const edge=width*.5-.187;
  for(const s of [-1,1]) {
    const x=s*(edge+3.05)*.5;
    standingSeam(g,x,mid,edge-3.05,[[-edge,h+.012],[-1,h+.028],[edge,h+.016]],RIB,PLATE.iron);
    for(const v of [-1,1]) {
      const z=mid+v*2.855,u=s*2.855;
      panel(g,u,h+.004,z,.797,.789,.236,.106,STEEL,.062);
      panel(g,u,h+.218,z,.722,.712,.079,.107,COIL);
      for(const b of [-1,1]) cylinder(g,u+.22*b,h+.294,z+v*.222,.057,.063,SIGNAL,6);
      sheet(g,u,mid,.112,[[v*2.777,h+.225],[v*2.81,h+.743],[v*3.435,h+.059],
        [v*3.267,h-.012]],STEEL);
    }
    const cover=mid+1.667;
    panel(g,x,h-.077,cover,1.651,2.146,.217,.146,RIM,.046);
    panel(g,x,h+.126,cover,1.569,2.072,.067,.128,LID);
    for(const u of [-.47,.47]) box(g,x+u,h+.195,cover,.09,.041,1.738,RIB,0);
    pipe(g,[[x,h+.031,mid+5.343],[x,h+.169,mid+5.185],[x+.409*s,h+.199,mid+4.864],
      [x+.46*s,h+.117,mid+3.12],[x+.417*s,h+.101,cover+.986]],.078,STEEL);
    for(const z of [mid+3.613,mid+4.443])
      cylinder(g,x+.448*s,h+.174,z,.108,.091,COIL,8).rotation.x=RIGHT;
    for(const v of [1.318,2.481,3.741,4.972])
      sheet(g,s*.414,mid+v,.126,[[-.094,h-.073],[.09,h-.021],[.125,h+.363],
        [-.048,h+.399]],RIB);
  }
}
