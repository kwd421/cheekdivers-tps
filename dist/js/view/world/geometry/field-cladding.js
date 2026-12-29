// Rolled skins, folded flashing and service entrances. The local +Z side
// faces the yard. A moving leaf is baked independently of the wall.
import * as THREE from "three";
import { box, cylinder, mesh, beam } from "../../../engine/world/geometry/primitives.js";
import { material } from "../../../engine/world/materials.js";
import { sheet, panel, pipe, plate, standingSeam } from "./citadel.js";
import { YARD, PLATE, INSET, IVORY, GLASS, STEEL, SIGNAL, RIM, LID, TIP, WARN, LAMP } from "./factory-paint.js";

const { PINE, JADE, CLAY, CANVAS, STONE, CREAM, OLIVE, PLUM, FLAX }=YARD;
const RIGHT=Math.PI/2;
const LEAF_WIDTH=1.45, hinge=LEAF_WIDTH/2;
let doorSkin;

// Rounded metal-clad sash with rubber beading, raised vents, a boxed
// letter slot and return lever. Origin at the right-hand hinge axis.
function entranceLeaf(g) {
  const u=-hinge;
  panel(g,u,.133,0,LEAF_WIDTH,.109,2.263,.03,JADE);
  plate(g,u,1.17,.056,LEAF_WIDTH-.162,1.978,0,JADE);
  for (const s of [-1,1]) {
    box(g,u+s*.646,1.245,.051,.066,2.199,.046,PINE,0);
    box(g,u,1.73,.064*s,.991,.697,.048,PINE,.023);
    box(g,u,1.73,.089*s,.872,.594,.03,GLASS,0).userData.print=PLATE.wiredGlass;
    for (const dx of [-.22,.22]) box(g,u+dx,1.724,.113*s,.026,.618,.023,STEEL,0);
    box(g,u,1.234,.075*s,.592,.124,.043,IVORY,.02);
    box(g,u,.508,.071*s,.971,.399,.061,PINE,.029);
    for(let i=0;i<4;i++) box(g,u,.414+i*.075,.108*s,.873,.042,.064,LID,0).rotation.x=-.34*s;
    cylinder(g,u-.524,1.009,s*.108,.072,.12,SIGNAL,9).rotation.x=RIGHT;
    box(g,u-.436,1.012,s*.177,.278,.047,.065,LID,.017);
  }
  box(g,u,.228,.056,LEAF_WIDTH-.163,.142,.057,STEEL,0);
  for(const y of [.354,1.197,2.151]) cylinder(g,-.012,y,0,.043,.186,STEEL,8);
}

export function entryFrame(g,a,z) {
  // The reveal wraps into the sleeping bay. Keep the sill flush with
  // the porch and leave room for the leaf to swing through its full arc.
  panel(g,a,-.118,z-.494,1.968,1.495,.227,.07,STONE);
  box(g,a,1.231,z-1.386,1.826,2.588,.119,INSET,0);
  plate(g,a,1.218,z-1.324,1.571,2.29,0,CANVAS);
  for(const s of [-1,1]) {
    panel(g,a+s*.862,.009,z-.633,.217,1.723,2.756,.037,PINE);
    box(g,a+s*.75,1.292,z+.071,.064,2.56,.193,LID,0);
    box(g,a+s*.854,.866,z+.229,.118,.685,.042,WARN,0);
    beam(g,[a+s*.891,1.96,z+.18],[a+s*.89,2.553,z+.81],.064,STEEL,0);
    box(g,a+s*.85,1.427,z-.342,.094,.104,1.174,STEEL,0);
  }
  box(g,a,2.586,z-.26,1.968,.28,1.284,PINE,0);
  box(g,a,2.396,z+.235,.864,.087,.096,LAMP,0);
  const profile=[[-.339,2.918],[.488,2.831],[.962,2.687],[1.01,2.573]];
  sheet(g,a,z,2.221,[...profile,[.952,2.553],[.44,2.728],[-.34,2.819]],CLAY);
  standingSeam(g,a,z,2.189,profile.map(([x,y])=>[x,y+.013]),CLAY,PLATE.iron);
  box(g,a,2.583,z+1.013,2.231,.085,.046,FLAX,0);
  // Clock-in cards and the two toggles beside the latch.
  box(g,a-.869,1.354,z+.242,.168,.202,.044,STEEL,.017);
  for(const y of [1.322,1.39]) cylinder(g,a-.868,y,z+.277,.032,.048,y>1.35?TIP:CREAM,7).rotation.x=RIGHT;
  box(g,a,1.613,z-1.299,1.194,.578,.049,"#765742",0);
  for (const i of [-1,0,1]) {
    const u=a+i*.337;
    box(g,u,1.644,z-1.25,.251,.349,.019,i===1?FLAX:CREAM,0).rotation.z=.07*i;
    box(g,u,1.744,z-1.236,.149,.044,.021,PLUM,0);
    for(let k=0;k<4;k++) box(g,u,1.663-k*.044,z-1.231,.169-.037*(k%2),.013,.013,STEEL,0);
    cylinder(g,u,1.805,z-1.213,.016,.037,PINE,6).rotation.x=RIGHT;
  }
  for(let j=0;j<4;j++) box(g,a,.123,z+.082-.135*j,1.462,.023,.056,STEEL,0);
  bootRack(g,a-.184,z-1.062);
}

// One pair on the drying rack by the door. A single contour carries
// the heel, ankle, vamp and turned-up toe; a welt follows the sole.
function bootRack(g,x,z) {
  box(g,x,.416,z,.837,.077,.446,PINE,.023);
  for (const s of [-1,1]) {
    beam(g,[x+.31*s,.163,z-.188],[x+.31*s,.416,z+.175],.047,STEEL,0);
    const start=g.children.length;
    const sole=[[-.142,0],[-.146,.063],[.209,.063],[.222,.026],[.109,0],[.014,0],[-.008,.019],[-.053,.019],[-.061,0]];
    const boot=[[-.135,.045],[-.133,.11],[-.119,.182],[-.128,.311],[.026,.303],[.013,.204],[.058,.139],
      [.166,.119],[.202,.097],[.212,.055]];
    sheet(g,0,0,.151,sole,INSET);
    sheet(g,0,0,.141,boot,"#67513b");
    sheet(g,0,0,.159,[[-.133,.317],[.031,.311],[.023,.265],[-.127,.272]],PINE);
    for(let j=0;j<3;j++) box(g,0,.238-.032*j,.026+.012*j,.127,.012,.024,FLAX,0).rotation.z=.207*s;
    const turn=new THREE.Matrix4().makeRotationY(.18*s).setPosition(x+.124*s,.451,z+.016*s);
    for(const part of g.children.slice(start)) part.applyMatrix4(turn);
  }
}

export function doorway(bake,parent,door) {
  if(!doorSkin) {
    const g=new THREE.Group();
    entranceLeaf(g);
    doorSkin=bake(g,2.48);
  }
  const leaf=mesh(doorSkin,parent.material,parent,[door.u+hinge,0,door.v+.126]);
  let angle=0,left=0;
  return {
    node:leaf,
    start(time) {
      left=Math.max(left,time);
      return left>0;
    },
    step(dt) {
      left=Math.max(0,left-dt);
      angle=Math.max(0,Math.min(1,angle+dt*(left>.29?5.8:-3.75)));
      leaf.rotation.y=-1.561*angle*angle*(3-2*angle);
      leaf.updateMatrix();
      return left>0 || angle>0;
    },
  };
}

// The dormitory roof rises on one side to a raised strip of operable
// clerestory vents. Rain can flow uninterrupted to either gutter.
export function dormRoof(g,x,z,h,eave) {
  const high=h-.064, a=-.73, b=.33, edge=x+.259;
  const fold=[[-z-.421,eave+.061],[-z-.251,eave+.146],[a-.041,high-.051],
    [b,high-.076],[b+.028,eave+.601],[z+.42,eave+.112],[z+.441,eave+.024]];
  sheet(g,0,0,2*x-.039,[...fold.map(([u,v])=>[u,v-.073]),[z-.115,eave-.178],[-z+.115,eave-.178]],PINE);
  const back=fold.slice(0,4), front=fold.slice(4);
  for(const shape of [back,front]){
    const section=[...shape,...shape.slice().reverse().map(([u,v])=>[u,v-.086])];
    sheet(g,0,0,edge*2,section,JADE);
    standingSeam(g,0,0,edge*2-.023,shape.map(([u,v])=>[u,v+.017]),JADE);
    for (let i=0;i<=6;i++) sheet(g,(2*i/6-1)*edge,0,.052,
      section.map(([u,v])=>[u+(u>(shape[0][0]+shape.at(-1)[0])*.5 ? .013 : -.013),v+.039]),i===0||i===6?STEEL:PINE);
  }
  for(let j=0;j<6;j++){
    const w=x/3-.137, dx=x*((2*j+1)/6-1);
    box(g,dx,high-.277,b+.03,w,.369,.055,INSET,0);
    if(j%3===1) for(let k=0;k<3;k++)
      box(g,dx,high-.402+.118*k,b+.081,w-.047,.053,.114,IVORY,0).rotation.x=.238;
    else box(g,dx,high-.274,b+.072,w-.044,.318,.043,GLASS,0).userData.print=PLATE.wiredGlass;
  }
  box(g,0,high-.079,b+.068,edge*2+.099,.095,.314,STEEL,0);
  for(const s of [-1,1]) {
    const side=s*x;
    box(g,0,eave-.013,(z+.365)*s,2*edge+.035,.161,.158,PINE,0);
    box(g,0,eave+.052,(z+.453)*s,2*edge+.087,.037,.052,FLAX,0);
    plate(g,side,1.153,.065,z*2-.51,1.608,s*RIGHT,IVORY);
    for(const t of [-1,0,1]) {
      box(g,side+s*.027,1.591,t*(z-.422),.118,2.691,.106,PINE,0);
      box(g,side+s*.038,.493,t*(z-.422),.154,.31,.161,STEEL,0);
    }
    beam(g,[side,2.775,-z+.214],[side,high-.226,a-.126],.104,LID,0);
    beam(g,[side,high-.426,b],[side,2.837,z-.31],.111,LID,0);
    plate(g,side+s*.048,2.134,-.617,2.391,.668,s*RIGHT,GLASS,PLATE.wiredGlass);
    for(const y of [1.796,2.443]) box(g,side+s*.076,y,-.632,.138,.069,2.57,PINE,0);
  }
}

// Opposite faces never line up. Separate locker bays, an access ladder,
// a rain return and stepped aprons interrupt the long runs of sheet.
function ladder(g,x,z,y0,y1) {
  for (const s of [-1,1]) {
    const u=x+s*.284;
    pipe(g,[[u,y0,z],[u,y1-.451,z],[u,y1-.113,z],[u,y1,z+.144],[u,y1,z+.49],
      [u,y1-.126,z+.614],[u,y1-.336,z+.614]],.033,LID);
    for (const y of [y0+.174,y1-.991]) cylinder(g,u,y,z+.291,.034,.596,PINE,6).rotation.x=RIGHT;
  }
  const count=Math.floor((y1-y0)/.32);
  for(let i=0;i<count;i++) box(g,x,y0+.114+i*.32,z,.574,.038,.061,STEEL,0);
}

export function dormWalls(g,x,z) {
  const left=-x+.241, right=x-2.248;
  plate(g,(left+right)/2,.601,z+.027,right-left,.687,0,IVORY);
  box(g,(left+right)/2,.335,z+.042,right-left,.107,.087,PINE,0);
  for(let i=0;i<=4;i++) {
    const u=left+(right-left)*i*.25;
    box(g,u,.647,z+.073,.086,.641,.107,STEEL,0);
    for(const y of [.419,.902]) cylinder(g,u,y,z+.142,.033,.044,LID,6).rotation.x=RIGHT;
  }
  // Narrow hinged solar shades over the rear panes.
  for(const s of [-1,1]) {
    plate(g,s*(x*.5),.824,-z-.023,x-.142,1.163,Math.PI,IVORY);
    const shade=box(g,s*(x*.5),2.714,-z-.112,x-.175,.083,.652,JADE,0);
    shade.rotation.x=-.181;
    for (let k=0;k<6;k++)
      box(g,s*(x*.5),1.537+k*.17,-z-.032,x-.473,.045,.111,CANVAS,0).rotation.x=-.39;
  }
  ladder(g,-.093,-z-.578,.251,3.413);
  pipe(g,[[-x+.49,.67,-z-.159],[-.595,.595,-z-.176],[.639,.611,-z-.151],[x-1.56,.652,-z-.171]],.042,STEEL);
  // One fabric shade on the sunward half of the front. The fastening
  // loops hang just under its free edge, above the actual grenade opening.
  const width=(right-left)*.58, mid=left+width/2;
  const skin=new THREE.PlaneGeometry(width,.646,16,4);
  const {position:p,uv}=skin.attributes;
  for(let i=0;i<p.count;i++){
    const u=uv.getX(i),v=uv.getY(i);
    p.setXYZ(i,(u-.5)*width,2.777+.123*v-.077*Math.sin(u*3.14)+.014*Math.sin(u*35)*v,.769-.719*v);
  }
  skin.computeVertexNormals();
  mesh(skin,material(OLIVE),g,[mid,0,z]).userData.print=PLATE.fabric;
  for(const s of [-1,1]) {
    const u=mid+s*(width*.5-.058);
    beam(g,[u,2.38,z],[u,2.774,z+.717],.042,STEEL,0);
  }
  for(let j=0;j<8;j++) {
    const u=(j+.5)/8, dx=mid+(u-.5)*width;
    box(g,dx,2.68-.081*Math.sin(3.14159*u),z+.758,width/8-.004,.176,.043,
      j===1||j===6 ? FLAX:OLIVE,0).rotation.z=-.057*Math.cos(u*3.14159);
  }
}

// The flared bell of the duty speaker faces the traffic side of the
// counter. An inner cone and deep return keep the throat dark from below.
function speaker(g,x,y,z) {
  const pivot=new THREE.Matrix4().makeRotationY(-.51).multiply(
    new THREE.Matrix4().makeRotationX(.227)).setPosition(x,y,z);
  const start=g.children.length;
  for(const [a,b,l,c,k] of [
    [.093,.093,.137,STEEL,-.087],[.073,.196,.244,IVORY,.092],
    [.213,.213,.041,JADE,.231],[.192,.192,.016,INSET,.251],[.068,.036,.074,LID,.276],
  ]) cylinder(g,0,0,k,a,l,c,14,b).rotation.x=RIGHT;
  for(const part of g.children.slice(start)) part.applyMatrix4(pivot);
}

export function guardShelter(g,x,z,h) {
  const over=z+.682, high=h-.055;
  const spine=[[-z-.221,h-.352],[-z+.43,h-.21],[.482,high],[z-.235,high-.052],
    [over-.142,h-.226],[over,h-.367]];
  const width=2*x+.461;
  sheet(g,0,0,width,[...spine,[over,h-.491],[-z-.221,h-.492]],PINE);
  standingSeam(g,0,0,width,spine.map(([u,v])=>[u,v+.012]),JADE);
  for (const s of [-1,1]) {
    sheet(g,s*(x+.261),0,.061,[...spine,...spine.slice().reverse().map(([u,v])=>[u,v-.081])],FLAX);
    beam(g,[s*(x-.483),2.262,z-.219],[s*(x-.483),h-.53,over-.067],.079,STEEL,0);
    plate(g,s*(x-.104),.627,0,2*z-1.017,.773,s*RIGHT,JADE);
    plate(g,s*(x-.212),1.917,-.926,1.067,1.267,s*RIGHT,IVORY);
    for(const t of [-1,1]) {
      box(g,s*(x-.088),.622,t*1.478,.102,.863,.086,STEEL,0);
      box(g,s*(x-.175),1.898,-.918+t*.519,.104,1.492,.081,PINE,0);
    }
    for(const y of [.449,.873]) box(g,s*(x-.031),y,0,.117,.067,3.017,PINE,0);
    plate(g,s*1.137,.684,-z+.131,.745,.891,Math.PI,JADE);
    plate(g,s*1.151,1.964,-z+.161,.708,1.349,Math.PI,IVORY);
    for (let k=0;k<3;k++)
      box(g,s*1.146,2.256+k*.092,-z+.125,.613,.047,.11,STEEL,0).rotation.x=.293;
    box(g,s*.78,h-.744,z+.112,.913,.113,.154,LAMP,.03);
  }
  // A partly lowered, strapped canvas blind. Its weighted hem is still
  // rolled at the bottom, with the left strap a little slack.
  box(g,0,h-.482,over,2*x+.48,.132,.088,FLAX,0);
  const stock=1.531;
  for(const s of [-1,1]) {
    box(g,s*(stock+.149),h-.58,over-.126,.067,.174,.371,LID,0);
    cylinder(g,s*(stock+.137),h-.631,over-.003,.057,.224,PINE,8).rotation.z=RIGHT;
  }
  cylinder(g,0,h-.637,over-.002,.133,3.317,CANVAS,12).rotation.z=RIGHT;
  for (const u of [-1.343,-.552,.552,1.343])
    cylinder(g,u,h-.637,over-.002,.143,.091,FLAX,12).rotation.z=RIGHT;
  pipe(g,[[-1.549,h-.618,over+.131],[-1.536,2.374,over+.113],[-1.452,2.166,over+.09],
    [-1.365,2.381,over+.078],[-1.343,h-.633,over+.134]],.013,CREAM);
  // Raised call bell on the counter and a wrapped weather lead from
  // the stanchion to the speaker bracket.
  cylinder(g,-1.274,1.259,z-.126,.14,.042,PINE,10);
  cylinder(g,-1.274,1.325,z-.126,.128,.114,SIGNAL,10,.049);
  cylinder(g,-1.274,1.412,z-.126,.031,.076,LID,8);
  const u=-x+.612, v=z-.454;
  cylinder(g,u,h-.022,v,.177,.171,STEEL,12,.081);
  cylinder(g,u,h+.078,v,.047,.324,STEEL,8);
  speaker(g,u,h+.213,v);
  pipe(g,[[u,h+.214,v-.118],[u-.191,h+.123,v-.133],[u,h-.076,v-.07]],.026,RIM);
}

// A recessed fan, cupped blades and the guard in front of them. Blades
// are pressed from one twisted profile, then indexed around the bearing.
function extractor(g,x,y,z) {
  for(const [depth,r,h,paint] of [[.008,.554,.164,STEEL],[.095,.471,.051,INSET],
    [.181,.109,.204,FLAX],[.287,.067,.044,PINE]])
    cylinder(g,x,y,z-depth,r,h,paint,18).rotation.x=RIGHT;
  const blade=new THREE.Shape([[-.05,0],[-.147,.21],[-.119,.381],[-.021,.438],
    [.102,.364],[.078,.261],[.022,0]].map(p=>new THREE.Vector2(...p)));
  for(let i=0;i<6;i++){
    const geom=new THREE.ShapeGeometry(blade), {position}=geom.attributes;
    for(let j=0;j<position.count;j++) position.setZ(j,position.getX(j)*position.getY(j));
    geom.rotateY(Math.PI);
    geom.rotateZ(i*Math.PI/3);
    geom.computeVertexNormals();
    mesh(geom,material(CANVAS),g,[x,y,z-.186]);
  }
  for(let r of [.299,.484]) mesh(new THREE.TorusGeometry(r,.024,4,20),material(LID),g,[x,y,z-.246]);
  for(let i=0;i<3;i++) box(g,x,y,z-.241-.009*i,.023,1.014,.024,LID,0).rotation.z=i*Math.PI/3+.199;
}

// An I-beam with stops above the shutter. The trolley sits to the
// right of the compressor so the cable and safety latch read at eye level.
function workshopLift(g,top,z,bay) {
  const wide=bay+.685, x=bay*.294, y=top+.051;
  for(const s of [-1,1]) {
    const u=s*(bay*.5+.138);
    beam(g,[u,top-.521,z+.036],[u,top+.056,z+.674],.082,STEEL,0);
    box(g,u,top+.122,z+.319,.114,.239,.778,PINE,0);
    box(g,0,y+.099*s,z+.62,wide,.046,.212,FLAX,0);
    box(g,s*(wide*.5-.056),y,z+.616,.078,.231,.229,CLAY,0);
    cylinder(g,x+s*.105,y,z+.748,.067,.064,INSET,10).rotation.x=RIGHT;
    box(g,x+s*.113,y-.096,z+.765,.089,.202,.052,PINE,0);
    cylinder(g,x+s*.065,y-.626,z+.654,.017,.762,LID,6);
  }
  box(g,0,y,z+.619,wide-.054,.174,.062,CLAY,0);
  cylinder(g,x,y-.238,z+.634,.164,.319,STEEL,12).rotation.x=RIGHT;
  cylinder(g,x,y-.238,z+.818,.154,.086,CLAY,12,.104).rotation.x=RIGHT;
  cylinder(g,x,y-1.003,z+.664,.101,.149,FLAX,10).rotation.x=RIGHT;
  const b=y-1.081;
  pipe(g,[[x,b+.07,z+.664],[x,b-.061,z+.664],[x-.098,b-.162,z+.664],
    [x-.108,b-.257,z+.664],[x+.005,b-.333,z+.664],[x+.121,b-.251,z+.664],
    [x+.117,b-.151,z+.664]],.034,CLAY);
  beam(g,[x+.015,b-.071,z+.662],[x+.108,b-.22,z+.662],.019,LID,0);
}

// A raised fume outlet through the curved sheet. Its short wall follows
// the outer slope; the rain return stays clear of the tops of the blades.
function roofMonitor(g,x,z,top) {
  const h=top+1.449, left=x*.29, right=x*.73, wide=z*1.273;
  const first=g.children.length;
  sheet(g,0,0,wide,[[left,h-.254],[right,h-.154],[right,h-.786],[left,h-.413]],PINE);
  const fold=[[left-.119,h-.113],[left+.043,h-.051],[right+.091,h+.012],[right+.238,h-.051],[right+.253,h-.122]];
  sheet(g,0,0,wide+.267,[...fold,[right-.181,h-.136],[left-.115,h-.215]],STEEL);
  standingSeam(g,0,0,wide+.25,fold.map(([u,v])=>[u,v+.011]),JADE,PLATE.iron);
  plate(g,0,h-.319,right+.01,wide-.093,.379,0,INSET);
  for(let k=0;k<3;k++) box(g,0,h-.194-k*.105,right+.075,wide-.127,.067,.18,IVORY,0).rotation.x=.298;
  for(const s of [-1,0,1]) box(g,(wide-.112)*.5*s,h-.332,right+.077,.092,.466,.15,PINE,0);
  for(const s of [-1,1]) {
    const v=(wide+.328)*.5*s;
    sheet(g,v,0,.061,[...fold,[right-.16,h-.136],[left-.111,h-.194]],FLAX);
    beam(g,[v,h-.124,left+.197],[v,h-.449,right-.361],.077,JADE,0);
  }
  const turn=new THREE.Matrix4().makeRotationY(RIGHT);
  for (const part of g.children.slice(first)) part.applyMatrix4(turn);
}

export function serviceBay(g,x,z,top,bay) {
  const span=x-bay*.5, line=-z-.033;
  for(const s of [-1,1]) {
    const mid=s*(x-span*.49);
    plate(g,mid,.942,z-.037,span-.378,1.26,0,IVORY);
    plate(g,mid,2.966,z-.036,span-.378,.592,0,IVORY);
    const a=x-.283;
    plate(g,s*a*.5,.997,line+.071,a,1.409,Math.PI,PINE);
    plate(g,s*a*.5,2.952,line+.067,a,.486,Math.PI,JADE);
    box(g,s*a*.5,2.716,line-.049,a,.093,.254,PINE,0).rotation.x=-.196;
    for(let j=0;j<4;j++)
      box(g,s*a*.5,1.957+j*.185,line-.036,a-.257,.041,.114,CANVAS,0).rotation.x=-.221;
    for(const t of [.071,.637,1]) {
      const u=s*a*t;
      box(g,u,1.713,line-.053,.103,2.906,.077,STEEL,0);
      box(g,u,.486,line-.088,.174,.389,.152,JADE,0);
    }
    const end=s*(x-.04);
    plate(g,end,1.807,0,2*z-.571,3.054,s*RIGHT,JADE);
    box(g,s*x,2.48,.061,.346,.084,z*1.142,STEEL,0).rotation.z=-.128*s;
    for(const y of [.429,.868,2.991])
      box(g,s*x,y,0,.147,.092,2*z-.398,PINE,0);
    for(const t of [-1,1]) {
      const b=t*(z-.348);
      box(g,s*x,1.827,b,.129,3.172,.119,STEEL,0);
      beam(g,[s*x,top-.283,b],[s*x,1.334,t*.072],.085,STEEL,0);
    }
    // Flashing turned into a gutter below the curved roof.
    const u=s*(x+.159), v=z-.23;
    box(g,u,top-.089,0,.281,.139,z*2+.491,PINE,0);
    box(g,u+s*.122,top-.037,0,.034,.108,z*2+.482,FLAX,0);
    pipe(g,[[u,top,v],[u,top-.307,v],[u,top-.617,v-.267],[u,.534,v-.267],
      [u,.252,v-.211],[u,.146,v-.037]],.07,LID);
    for(const y of [.418,top-.913]) cylinder(g,u,y,v-.267,.093,.091,STEEL,8);
  }
  const rear=.506*x;
  extractor(g,rear,top+.069,line-.029);
  // The return duct curves into the body of the extractor. Clamp
  // locations straddle the bends on either side of the expansion joint.
  pipe(g,[[-x*.861,top-.151,line+.134],[-x*.81,top+.097,line-.207],[-x*.431,top+.199,line-.221],
    [-.218,top+.161,line-.207],[.133,top+.028,line-.207],[rear-.397,top+.039,line-.171]],.124,CANVAS);
  for(const u of [-x*.625,-x*.411,-.455,.348])
    cylinder(g,u,top+(u<0?.171:.036),line-.214,.151,.102,IVORY,12).rotation.z=RIGHT;
  workshopLift(g,top,z,bay);
  roofMonitor(g,x,z,top);
  // A real hose reel spans the coil and bolts to the pegboard behind it.
  cylinder(g,.742,.879,z-1.193,.076,.719,STEEL,10).rotation.x=RIGHT;
  cylinder(g,.742,.879,z-.733,.134,.407,CLAY,10).rotation.x=RIGHT;
  cylinder(g,.742,.879,z-.502,.057,.076,LID,8).rotation.x=RIGHT;
  for (let i=0;i<3;i++) {
    const a=i*Math.PI/3;
    box(g,.742,.879,z-.869+i*.013,.675,.04,.043,RIM,0).rotation.z=a;
    // The different jaws sit on hooks across the service wall.
    const u=.813+i*.208;
    cylinder(g,u,1.744,z-1.441,.073,.04,STEEL,8).rotation.x=RIGHT;
    cylinder(g,u,1.744,z-1.417,.038,.036,RIM,6).rotation.x=RIGHT;
    for (const s of [-1,1]) box(g,u+.038*s,1.314,z-1.46,.046,.078,.044,LID,0).rotation.z=.266*s;
  }
}
