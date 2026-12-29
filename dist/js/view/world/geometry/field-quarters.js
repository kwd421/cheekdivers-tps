// Occupied outbuildings. The local +Z wall faces the yard. All reveals
// terminate against the same opaque backing as the solid on the map.
import * as THREE from "three";
import { mesh, box, cylinder, beam } from "../../../engine/world/geometry/primitives.js";
import { material } from "../../../engine/world/materials.js";
import { pipe, shell, sheet, panel, standingSeam, plate } from "./citadel.js";
import { dormRoof, dormWalls, entryFrame, guardShelter, serviceBay } from "./field-cladding.js";
import { INSET, RIM, EDGE, SIGNAL, STEEL, IVORY, GLASS, LAMP, WARN,
  RIB, LID, TIP, BLUE, COIL, FRAME, PLATE, YARD } from "./factory-paint.js";

const { PINE, JADE, FLAX, OLIVE, CLAY, PLUM, CREAM, STONE, CANVAS }=YARD;
const halfPi=Math.PI/2;

function face(g,x,y,z,w,h,tile,yaw=0) {
  const part=mesh(new THREE.PlaneGeometry(w,h),material(EDGE),g,[x,y,z]);
  part.rotation.y=yaw;
  part.userData.print=tile;
}

// A bent seam with material on both sides. Blankets have a thick roll
// over the bunk rail; the curtain gathers around the tie before it flares.
function drape(g,n,m,point,paint,type=PLATE.fabric) {
  const shape=new THREE.PlaneGeometry(1,1,n,m), {position:p,uv}=shape.attributes;
  for(let i=0;i<p.count;i++) p.setXYZ(i,...point(uv.getX(i),uv.getY(i)));
  shape.computeVertexNormals();
  mesh(shape,material(paint),g).userData.print=type;
}

function cot(g,x,z,reverse) {
  const side=reverse ? -1 : 1;
  for (const a of [-1,1]) for (const b of [-1,1])
    cylinder(g,x+a*1.016,1.58,z+b*.41,.029,1.94,STEEL,7);
  for (const upper of [false,true]) {
    const y=upper ? 1.97 : 1.183, quilt=upper ? CANVAS : OLIVE;
    box(g,x,y-.076,z,2.12,.102,.862,PINE,0);
    box(g,x,y,z,2.019,.14,.834,CREAM,.059);
    box(g,x-.713*side,y+.128,z,.429,.165,.69,FLAX,.079).rotation.z=-side*.084;
    drape(g,15,7,(u,v)=>{
      if (side===-1) u=1-u;
      const t=v*1.27, wave=Math.sin(u*19+.8*v)+.45*Math.sin(u*31-v);
      return [x+side*(1.336*u-.372),y+.082+Math.min(.259,t)-.257+.023*wave,
        z+.472-Math.max(0,t-.21)*.82+.026*wave];
    },quilt);
    // Folded spare on the foot of the bed. A differently coloured binding
    // is visible along its folded edge, behind the ladder.
    for (const k of [0,1]) box(g,x+.69*side,y+.144+.073*k,z,.495,.084,.74,k ? PLUM : STONE,.04);
    if (upper) pipe(g,[[x-.99*side,y,z+.428],[x-.92*side,y+.31,z+.428],[x-.686*side,y+.352,z+.428],
      [x+.121*side,y+.352,z+.428],[x+.247*side,y+.292,z+.428],[x+.284*side,y,z+.428]],.024,LID);
  }
  for (const s of [.384,.768]) beam(g,[x+s*side,.72,z+.577],[x+s*side,2.169,z+.439],.042,LID,0);
  for (let i=0;i<4;i++) box(g,x+.576*side,1.153+i*.246,z+.54-.023*i,.412,.036,.048,LID,0);
}

function curtain(g,x,z,side) {
  drape(g,16,10,(u,v)=>{
    const t=1-Math.exp(-((v-.291)**2)*16), width=.148+.395*t+.162*v;
    const fold=Math.cos(31.416*u-.486*v);
    return [x+side*.219*t+width*(u-.5),.893+v*1.899+.039*Math.cos(u*18)*(1-v),
      z+(.013+t*.044)*fold];
  },PLUM);
  box(g,x,1.44,z+.032,.199,.068,.091,FLAX,.026);
}

function downpipe(g,x,z,h) {
  pipe(g,[[x+.21,h+.104,z],[x+.21,h-.063,z],[x+.029,h-.175,z],[x,h-.373,z],
    [x,.52,z],[x,.216,z+.049],[x,.11,z+.177]],.064,STEEL);
  for (const v of [.43,h-.55]) cylinder(g,x,v,z,.091,.106,LID,10);
  cylinder(g,x,.122,z+.17,.084,.079,RIM,10).rotation.x=1.09;
}

function vestibule(g,x,z) {
  panel(g,x,.192,z-.123,1.543,.555,2.328,.128,PINE);
  box(g,x,1.343,z+.157,1.21,2.199,.093,JADE,.045);
  box(g,x,1.905,z+.208,.736,.569,.057,RIM,.026);
  box(g,x,1.91,z+.237,.658,.495,.039,GLASS,0).userData.print=PLATE.wiredGlass;
  for (const y of [.49,.955]) box(g,x,y,z+.215,1.03,.259,.046,PINE,.022);
  cylinder(g,x-.41,1.29,z+.242,.065,.091,SIGNAL,10).rotation.x=halfPi;
  box(g,x-.34,1.298,z+.307,.214,.04,.048,LID,0);
  for (const sign of [-1,1]) {
    beam(g,[x+sign*.692,2.2,z+.077],[x+sign*.692,2.627,z+.65],.062,PINE,0);
    box(g,x+sign*.515,1.907,z+.204,.048,.827,.034,LID,0);
  }
  sheet(g,x,z,1.968,[[-.343,2.886],[.633,2.718],[.764,2.612],[.756,2.548],[.64,2.561],[-.343,2.77]],CLAY);
  box(g,x,2.572,z+.27,.688,.064,.18,LAMP,0);
  panel(g,x,-.128,z+.108,1.81,.585,.324,.125,STONE,.049);
}

// A weather hood with offset cap and two clear returns underneath.
function flue(g,x,y,z,size) {
  for (const [at,r,h,paint,end=r] of [[-.211,.96,.519,RIM,.638],[.034,.637,.172,STEEL],
    [.156,.442,.216,INSET],[.294,1.024,.178,PINE,.13],[.21,1.033,.039,SIGNAL]]) {
    cylinder(g,x,y+at*size,z,r*size*.472,h*size,paint,12,end*size*.472);
  }
  for (const s of [-1,1]) cylinder(g,x+s*.32*size,y+.16*size,z,.025,.17*size,LID,6);
}

// The attachment points and the loop from the unit are visible beneath
// the condenser. The fins have a grille and a separate service end.
function climate(g,x,z) {
  box(g,x,1.246,z,1.401,.704,.405,LID,.071);
  face(g,x-.166,1.239,z-.225,1.037,.524,PLATE.louvre,Math.PI);
  box(g,x+.44,1.286,z-.215,.201,.309,.067,STEEL,.014);
  for(const a of [-1,1]) {
    box(g,x+a*.454,.863,z,.068,.066,.532,PINE,0);
    beam(g,[x+a*.454,.594,z+.183],[x+a*.454,.849,z-.217],.061,PINE,0);
  }
  pipe(g,[[x+.631,1.346,z],[x+.85,1.249,z],[x+.869,.437,z],[x+1.152,.388,z+.242]],.051,IVORY);
}

function sash(g,x,y,z,w,h) {
  box(g,x,y,z,w,h,.079,GLASS,0).userData.print=PLATE.wiredGlass;
  for (const s of [-1,1]) {
    box(g,x+s*w*.5,y,z+.037,.087,h+.104,.104,PINE,0);
    box(g,x,y+s*h*.5,z+.043,w+.136,.087,.123,JADE,0);
  }
  box(g,x,y,z+.048,.044,h-.055,.066,STEEL,0);
  box(g,x,y-h*.5-.019,z+.119,w+.192,.072,.201,LID,0);
  sheet(g,x,z,w+.246,[[-.076,y+h*.5+.19],[.264,y+h*.5+.119],[.276,y+h*.5+.059],[-.076,y+h*.5+.107]],PINE);
}

export function barracks(g,w,h,d) {
  const x=w/2, z=d/2, eave=h-1.107;
  // The floor drops at the entrance. Return the sill to the jamb so
  // the inside of the porch remains clear when the squad marches out.
  shell(g,w,d,-.39,.084,.24,STONE,.068,h);
  panel(g,0,.03,-.711,w-.144,d-1.559,.968,.16,STONE);
  panel(g,-1.093,.076,z-.79,w-2.283,1.51,.918,.133,IVORY);
  panel(g,-1.093,.916,z-.416,w-2.221,.854,.121,.093,PINE);
  panel(g,0,.975,-.792,w-.274,d-1.77,eave-.918,.121,CREAM);
  box(g,0,1.871,z-1.65,w-.636,1.79,.106,"#805948",0);
  for (const s of [-1,1]) {
    panel(g,s*(x-.265),.812,z-.889,.36,1.69,2.074,.117,JADE);
    for(const k of [-1,0,1]) {
      const a=s*(x-.107);
      box(g,a,1.604,k*.879-.77,.117,2.401,.118,PINE,0);
      if (k<1) box(g,a,1.986,k*.879-.318,.054,.83,.726,GLASS,0).userData.print=PLATE.wiredGlass;
    }
    face(g,(x-.045)*s,2.014,z-1.13,1.03,.748,PLATE.louvre,s*halfPi);
    box(g,s*(x*.47),1.943,-z+.053,x-.511,1.246,.107,GLASS,0).userData.print=PLATE.wiredGlass;
    for (let i=0;i<5;i++) box(g,s*(.263+(x-.638)*i/4),1.929,-z+.011,.083,1.418,.106,JADE,0);
    downpipe(g,s*(x-.576),-z-.082,eave);
  }
  box(g,0,1.307,-z-.069,w-.464,.114,.176,PINE,0);
  const n=w>11 ? 3 : 2, span=(w-2.774)/n;
  for(let i=0;i<n;i++) {
    const a=-x+.471+span*(i+.5), right=(i%2===0 ? 1 : -1);
    cot(g,a-.192*right,z-.914,right<0);
    // Vented individual locker with enamel name card, towel on a hook.
    const bx=a+right*(span/2-.314);
    panel(g,bx,.991,z-.906,.519,.66,1.539,.066,OLIVE);
    face(g,bx,2.224,z-.566,.359,.248,PLATE.louvre);
    box(g,bx,1.901,z-.566,.242,.099,.019,CREAM,0);
    cylinder(g,bx,1.689,z-.523,.024,.071,SIGNAL,7).rotation.x=halfPi;
    drape(g,10,4,(u,v)=>[bx+(.117-.084*v)*(2*u-1),1.14+.561*v,z-.466+.024*Math.cos(u*16+v)],FLAX);
    for (const side of [-1,1]) curtain(g,a+side*(span/2-.266),z-.226,side);
    box(g,a,2.655,z-.958,1.326,.062,.175,FLAX,0);
    box(g,a-span*.5,1.924,z-.097,.121,2.008,.208,PINE,0);
    box(g,a+.702,1.931,z-.092,.046,1.855,.062,EDGE,0);
    for(const y of [1.062,2.54]) box(g,a,y,z-.063,span,.081,.113,PINE,0);
    box(g,a,1.064,z+.064,span-.048,.066,.188,LID,0);
    for (const side of [-1,1]) box(g,a+side*span*.213,2.638,z-.04,.045,.339,.075,LID,0);
    // Open sliding panel is parked in the jamb, with its metal pull.
    box(g,a-span*.414,1.925,z-.098,.358,1.729,.055,GLASS,0).userData.print=PLATE.wiredGlass;
    box(g,a-span*.414+.179,1.814,z-.053,.036,.259,.036,SIGNAL,0);
  }
  climate(g,-x+.916,-z-.13);
  climate(g,x-1.811,-z-.13);
  flue(g,x-.956,h-.46,-z+.66,.897);
  panel(g,x-.277,.075,z-.769,.412,1.387,.957,.079,PINE);
  // A pair of personal towels drying from clips behind the frame.
  const rail=x-2.908;
  box(g,rail,1.87,z-.114,1.262,.041,.059,LID,0);
  for (const s of [-1,1]) {
    const bx=rail+.291*s;
    drape(g,12,4,(u,v)=>[bx+(.399-.017*v)*(u-.5),1.892-(.48+s*.113)*(1-v)+.023*Math.sin(8*u)*(1-v),
      z-.084+.029*Math.sin(18*u+v)],s>0 ? FLAX : CREAM);
    for(const clip of [-1,1]) box(g,bx+.123*clip,1.898,z-.053,.036,.093,.042,TIP,0).rotation.z=clip*.193;
  }
  entryFrame(g,x-1.355,z);
  shell(g,w-.047,d+.114,2.733,eave,.197,PINE);
  box(g,0,2.731,z-.43,w-.146,.096,1.156,RIM,0);
  dormRoof(g,x,z,h,eave);
  dormWalls(g,x,z);
  downpipe(g,-x+.307,z+.139,eave);
}

export function booth(g,w,h,d) {
  const x=w/2, z=d/2, canopy=h-.651;
  shell(g,w,d,-.34,.236,.469,STONE,.085,h);
  shell(g,w-.229,d-.285,.171,1.18,.373,PINE,0,h);
  shell(g,w-.131,d-.18,.801,.912,.406,FLAX);
  shell(g,w+.018,d+.094,1.103,1.238,.489,STEEL,-.044);
  panel(g,0,1.167,-.958,w-.471,d-2.258,canopy-1.109,.433,JADE);
  box(g,0,1.949,-.113,w-1.169,1.59,.087,"#654838",0);
  for (const side of [-1,1]) {
    // Canted corner stanchions, side glazing and the rails of the hatch.
    beam(g,[side*(x-.46),1.078,z-.319],[side*(x-.366),canopy,z-.155],.174,PINE,0);
    box(g,side*(x-.224),1.956,.754,.083,1.497,1.691,GLASS,0).userData.print=PLATE.wiredGlass;
    box(g,side*(x-.18),1.976,.639,.097,1.513,.069,LID,0);
    box(g,side*(x-.27),1.995,1.726,.416,1.529,.111,PINE,0).rotation.y=-side*.85;
    panel(g,side*(x-.587),.153,z-.247,.251,.301,.959,.041,STEEL);
    box(g,side*(x-.59),.626,z-.082,.132,.544,.05,WARN,0);
  }
  // Paper sign-in book, a pencil and the abandoned tea on its saucer.
  for (const side of [-1,1]) {
    box(g,-.544+side*.142,1.279,z-.359,.274,.074,.354,CREAM,.016).rotation.z=side*.072;
    box(g,-.544+side*.144,1.245,z-.359,.285,.026,.377,PLUM,0).rotation.z=side*.072;
    for (let i=0;i<5;i++) box(g,-.544+side*.144,1.32,z-.286-i*.043,.171,.005,.009,STEEL,0).rotation.z=side*.072;
  }
  cylinder(g,-.217,1.273,z-.351,.011,.267,TIP,6).rotation.x=halfPi;
  cylinder(g,-.998,1.257,z-.437,.158,.039,EDGE,12,.169);
  cylinder(g,-.998,1.383,z-.437,.079,.217,FLAX,14,.101);
  cylinder(g,-.998,1.493,z-.437,.086,.008,FRAME,14);
  pipe(g,[[-.924,1.454,z-.437],[-.84,1.45,z-.437],[-.844,1.355,z-.437],[-.931,1.34,z-.437]],.019,FLAX);
  panel(g,.717,1.213,z-.745,1.204,.864,.196,.119,INSET,.066);
  box(g,.813,1.729,z-.764,.963,.71,.255,STEEL,.065).rotation.x=-.131;
  face(g,.813,1.731,z-.573,.81,.552,PLATE.scope);
  for(let i=0;i<7;i++) box(g,.411+i*.089,1.41,z-.437,.071,.061,.102,i<2 ? TIP : IVORY,0);
  pipe(g,[[.423,1.466,z-.68],[.21,1.328,z-.937],[-.057,1.262,z-.861],[-.162,1.311,z-.638]],.021,RIM);
  // Noticeboard with two overlapping paper slips and a punched wall clock.
  for(let i=0;i<5;i++) {
    const start=g.children.length, a=-1.19+.318*i, b=1.872+.199*Math.sin(i*5), z=-.045+.029*i;
    box(g,0,0,0,.315,.419,.021,i%2 ? FLAX : CREAM,0);
    cylinder(g,0,.176,.019,.018,.021,TIP,7).rotation.x=halfPi;
    box(g,-.026,.093,.014,.198,.043,.006,i%2 ? PLUM : JADE,0);
    for(let j=0;j<5;j++) box(g,0,.042-j*.041,.016,.198+.029*Math.cos(j+i),.011,.007,RIM,0);
    const tilt=new THREE.Matrix4().makeRotationZ(.193*Math.cos(i*4)).setPosition(a,b,z);
    for (const part of g.children.slice(start)) part.applyMatrix4(tilt);
  }
  cylinder(g,.384,2.297,-.034,.237,.102,PINE,16).rotation.x=halfPi;
  face(g,.384,2.297,.026,.392,.392,PLATE.dial);
  for(const side of [-1,1]) {
    box(g,side*1.483,1.858,.128,.259,1.343,.426,PINE,0);
    box(g,side*.69,2.446,z-.221,1.351,.15,.128,LID,0);
  }
  for(let i=0;i<7;i++) box(g,-.747+i*.171,.548,z-.119,.071,.319,.064,JADE,0);
  panel(g,.726,.228,z-.125,.848,.139,.544,.05,JADE);
  face(g,.726,.494,z-.044,.669,.39,PLATE.louvre);
  shell(g,w-.316,d-.247,canopy-.143,canopy+.081,.419,PINE);
  guardShelter(g,x,z,h);
  const last=g.children.length;
  vestibule(g,0,z-.087);
  // The door belongs on the back, opposite the desk.
  const turn=new THREE.Matrix4().makeRotationY(Math.PI);
  for (const part of g.children.slice(last)) part.applyMatrix4(turn);
  downpipe(g,-1.571,z+.081,canopy+.124);
  // Folded signal paddles rest by the rear hatch.
  for(const s of [-1,1]) {
    box(g,1.253+.163*s,1.247,-z+.021,.047,1.134,.054,LID,0).rotation.z=.061*s;
    cylinder(g,1.253+.129*s,1.857,-z+.036,.126,.063,s<0 ? TIP : JADE,10).rotation.x=halfPi;
  }
}

export function service(g,w,h,d) {
  const x=w/2, z=d/2, top=h-1.456, bay=Math.min(4.384,w*.483);
  shell(g,w,d,-.432,.238,.216,STONE,.08,h);
  panel(g,0,.136,-.725,w-.174,d-1.621,top,.204,PINE);
  box(g,0,1.748,z-1.57,w-.618,3.26,.095,INSET,0);
  for(const s of [-1,1]) {
    const span=x-bay/2;
    panel(g,s*(x-span*.5),.193,z-.914,span-.109,1.713,top,.119,IVORY);
    box(g,s*(x-.147),1.853,0,.172,3.261,d-.47,JADE,0).userData.ribbed=true;
    box(g,s*(x-.212),1.764,z-.137,.283,3.186,.288,RIB,0);
    box(g,s*(bay*.5+.141),1.79,z-.061,.297,3.26,.273,STEEL,0);
    box(g,s*(bay*.5+.137),.936,z+.064,.244,1.29,.126,WARN,0);
    face(g,s*(x+.012),1.897,.064,d*.513,1.013,PLATE.louvre,s*halfPi);
    box(g,s*(x+.021),1.262,0,.181,.091,d*.544,PINE,0);
    box(g,s*(x-.211),2.019,-z+.067,.227,3.339,.172,RIB,0);
    sash(g,s*(x-span*.483),2.256,z-.044,span*.581,.753);
    box(g,s*(x-span*.483),1.577,z-.035,span-.29,.118,.073,JADE,0);
    box(g,s*(x-span*.483),.608,z-.034,span-.242,.068,.095,STEEL,0);
    for(const a of [-1,1])
      box(g,s*(x-span*.483)+a*span*.319,1.063,z-.025,.033,.852,.084,JADE,0);
    box(g,s*(x*.451),2.189,-z+.046,x-.62,.937,.085,GLASS,0).userData.print=PLATE.wiredGlass;
  }
  // A half-raised rolling shutter, side chains, air receiver and hose.
  for(let i=0;i<12;i++) {
    const y=top-.106-i*.128;
    box(g,0,y,z-.184,bay,.126,.134,i===11 ? CLAY : JADE,0).rotation.x=.143;
  }
  cylinder(g,0,top-.096,z-.015,.234,bay+.146,STEEL,12).rotation.z=halfPi;
  box(g,0,top-.34,z+.133,bay*.593,.095,.106,LAMP,0);
  for (const side of [-1,1]) cylinder(g,side*(bay*.5-.053),1.84,z-.037,.031,2.714,SIGNAL,6);
  cylinder(g,-.512,.834,z-.795,.418,1.329,BLUE,16).rotation.z=halfPi;
  for (const s of [-1,1]) {
    cylinder(g,-.512+s*.674,.834,z-.795,.412,.226,COIL,16,.274).rotation.z=-s*halfPi;
    cylinder(g,-.512+s*.471,.834,z-.795,.44,.073,LID,16).rotation.z=halfPi;
    box(g,-.512+s*.442,.405,z-.785,.164,.337,.506,STEEL,0);
  }
  box(g,-.484,1.39,z-.827,.754,.317,.438,RIM,.073);
  face(g,-.484,1.383,z-.577,.612,.241,PLATE.louvre);
  for(let j=0;j<3;j++) mesh(new THREE.TorusGeometry(.374,.052,6,17),material(TIP),g,[.742,.879,z-.609-.102*j]);
  pipe(g,[[.712,.52,z-.588],[.47,.264,z-.356],[-.104,.509,z-.37],[-.267,1.337,z-.54]],.052,TIP);
  const profile=[];
  for(let i=0;i<=16;i++) {
    const u=2*i/16-1;
    profile.push([(x+.211)*u,top+(h-top-.177)*Math.sqrt(1-u*u)]);
  }
  const strip=profile.concat(profile.slice().reverse().map(([u,v])=>[u,v-.109]));
  const start=g.children.length;
  sheet(g,0,0,d-.157,[...profile.map(([u,v])=>[u*.976,v-.061]),[x,top-.31],[-x,top-.31]],JADE);
  sheet(g,0,0,d+.495,strip,PINE);
  standingSeam(g,0,0,d+.463,profile.map(([u,v])=>[u*1.006,v+.015]),JADE,PLATE.iron);
  for(let i=0;i<=Math.round(d/.631);i++) {
    const a=i/Math.round(d/.631);
    sheet(g,(a-.5)*(d+.477),0,.069,strip.map(([u,v])=>[u*1.006,v+.083]),a===0||a===1 ? FLAX : STEEL);
  }
  const turn=new THREE.Matrix4().makeRotationY(halfPi);
  for (const part of g.children.slice(start)) part.applyMatrix4(turn);
  for (const s of [-1,1]) {
    box(g,s*x*.286,top+.479,z-.074,x*.474,.546,.115,GLASS,0).userData.print=PLATE.wiredGlass;
    box(g,s*x*.286,top+.479,z+.002,.053,.556,.091,IVORY,0);
  }
  downpipe(g,-x+.406,-z-.118,top);
  climate(g,-x+.827,-z-.144);
  flue(g,-x*.47,h-.141,-z*.411,.898);
  flue(g,-x*.47,h-.047,z*.411,.898);
  box(g,0,1.708,-z-.072,w-.762,.097,.188,STEEL,0);
  for (const s of [-1,1]) {
    box(g,s*x*.451,2.211,-z-.047,.092,.972,.096,LID,0);
  }
  // Pressure gauge and return line just outside the reel.
  cylinder(g,-1.072,1.388,z-.735,.037,.37,LID,8);
  cylinder(g,-1.072,1.58,z-.657,.18,.164,STEEL,14).rotation.x=halfPi;
  face(g,-1.072,1.58,z-.564,.308,.308,PLATE.dial);
  for(let j=0;j<3;j++) box(g,.813+j*.208,1.531,z-1.496,.077,.451,.079,STEEL,0);
  pipe(g,[[.746,.581,z-.521],[1.139,.547,z-.44],[1.133,.919,z-.574],[.943,1.249,z-.632]],.046,TIP);
  serviceBay(g,x,z,top,bay);
}

export function skid(g,w,h,depth) {
  // Include the buckle and the return on each strap in the pallet's
  // footprint. A second pallet may sit flush against either end.
  const d=depth-.178;
  const n=Math.round(w/2), z=d/2;
  for(let k=0;k<n;k++) {
    const x=2*k+1-w/2, top=k===n-1 ? h : h*(k%2 ? .82 : .69);
    for (const s of [-1,0,1]) box(g,x+s*.673,.031,0,.157,.252,d-.155,FRAME,0);
    for (let i=0;i<8;i++) box(g,x,.192,(depth-.264)*(i/7-.5),1.914,.107,.198,"#bb915f",0).userData.print=PLATE.board;
    const stack=k===0 && n>1;
    if (stack) {
      // Bundled conduit. Swaged collars sit inside the chocks on the
      // pallet; the weight of the upper row holds the sling in the valley.
      for (const sign of [-1,1]) {
        box(g,x+sign*.847,.678,0,.111,.913,1.706,PINE,0);
        box(g,x+sign*.866,.812,0,.118,.186,1.723,FLAX,0);
      }
      for(let row=0;row<3;row++) for(let i=0;i<(row===1?3:4);i++) {
        const a=x+(i-1.5+.5*(row%2))*.395, b=.474+row*.342;
        cylinder(g,a,b,0,.185,d-.449,STEEL,10).rotation.x=halfPi;
        for(const s of [-1,1]) {
          cylinder(g,a,b,s*(z-.23),.196,.117,row===1 ? CLAY : BLUE,10).rotation.x=halfPi;
          cylinder(g,a,b,s*(z-.166),.154,.016,INSET,10).rotation.x=halfPi;
        }
      }
    } else {
      // Two stamped tool cases on the same runners. The lower case door
      // has a captive handle, return edges, and a printed tracking label.
      panel(g,x,.224,0,1.809,d-.239,top-.423,.136,OLIVE,.039);
      for(const y of [.318,.943,1.08])
        panel(g,x,y,0,1.843,d-.163,.093,.139,y===.943 ? PINE : JADE,.032);
      for(const side of [-1,1]) {
        const b=side*(z-.099);
        plate(g,x,.624,side*(z-.108),1.525,.617,side>0?0:Math.PI,OLIVE);
        if(top>1.54) {
          const rise=top-1.391, y=1.109+rise*.5;
          plate(g,x,y,side*(z-.102),1.471,rise,side>0?0:Math.PI,OLIVE);
          plate(g,x+.911*side,y,0,d-.582,rise,side*halfPi,OLIVE);
          for(const j of [-1,1]) {
            box(g,x+.31*j,1.234,b,.117,.251,.079,STEEL,.023);
            box(g,x+.31*j,1.246,b+.055*side,.09,.122,.063,SIGNAL,0);
          }
          box(g,x+side*.916,1.272,0,.067,.089,.742,JADE,0);
        }
        if(k===n-1||!k) {
          plate(g,x+.909*side,.624,0,d-.545,.618,side*halfPi,OLIVE);
          box(g,x+.926*side,.694,0,.063,.211,.574,PINE,.023);
          box(g,x+.967*side,.702,0,.047,.058,.433,STEEL,0);
        }
        box(g,x,.814,b,.544,.151,.057,PINE,0);
        box(g,x,.824,b+side*.041,.39,.058,.062,LID,0);
        box(g,x,.548,b,.45,.22,.042,IVORY,0);
        for(let i=0;i<8;i++) box(g,x-.159+i*.031,.56,b+side*.028,.014+i%3*.004,.104,.012,PINE,0);
        for (const a of [-1,1]) box(g,x+a*.338,.606,b,.044,.566,.056,JADE,0);
      }
    }
    // Waxed cover with unconstrained lower corners. It is pulled taut
    // over the load at the two webbing runs, droops between them and
    // has finer folds below the lip. The straps never cross the cloth.
    const crown=top-.068, dye=k%2 ? CANVAS : JADE;
    const fold=(u,v)=>{
      const a=(u-.5)*1.86, slack=Math.min(1,Math.abs(Math.abs(a)-.571)*6);
      const wave=.041*Math.sin(32*u+v*1.16)+.019*Math.sin(69*u-.786*v);
      const b=crown+slack*(.014+wave*.29)-(.49+.091*Math.sin(16*u+k))*(1-v);
      const c=z-.111+slack*(.057+wave+.039*(1-v));
      return [x+a,b,c];
    };
    drape(g,28,5,fold,dye,PLATE.tarp);
    drape(g,28,8,(u,v)=>{
      const [a,b,c]=fold(u,1);
      return [a,b+.028*Math.sin(Math.PI*v),c*(1-2*v)];
    },dye,PLATE.tarp);
    drape(g,28,5,(u,v)=>{
      const [a,b,c]=fold(1-u,v);
      return [a,b,-c];
    },dye,PLATE.tarp);
    for(const s of [-1,1]) {
      drape(g,10,4,(u,v)=>{
        const [a,b,c]=fold(s<0 ? 0 : 1,v);
        return [a+s*.034*Math.sin(Math.PI*u),b+.039*Math.sin(11*u)*(1-v),s*c*(1-2*u)];
      },dye,PLATE.tarp);
      const b=x+s*.571;
      sheet(g,b,0,.105,[[-z+.027,.115],[-z+.027,crown+.029],[-z+.114,top-.007],
        [z-.114,top-.007],[z-.027,crown+.029],[z-.027,.115],[z-.064,.115],
        [z-.064,crown],[z-.114,crown+.037],[-z+.114,crown+.037],[-z+.064,crown],[-z+.064,.115]],FLAX);
      for(const t of [-1,1]) {
        const at=t*(z-.023);
        plate(g,b,top/2,at,.097,top-.31,t>0?0:Math.PI,FLAX,PLATE.tarp);
        box(g,b,.745,t*(z-.017),.162,.23,.058,RIM,0);
        box(g,b,.722,t*(z+.015),.119,.089,.064,SIGNAL,0);
        box(g,b,.735,t*(z+.047),.107,.041,.036,STEEL,0);
        for(const k of [-1,1]) box(g,b+.068*k,.742,t*(z+.039),.023,.157,.047,LID,0);
      }
    }
  }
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
