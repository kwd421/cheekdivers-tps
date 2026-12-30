import { timberLog as log } from "./geometry/field-stock.js";
import { material } from "../../engine/world/materials.js";
import * as THREE from "three";
import { box, cylinder, mesh, beam } from "../../engine/world/geometry/primitives.js";
import { lerp, smooth } from "../../engine/lib/math/scalar.js";
import { cargoDisplay } from "./site-cargo.js";
import { assembly } from "./geometry/props.js";
import { COIL, EDGE, STEEL, DEEP, SIGNAL, INSET, LAMP, PLATE } from "./geometry/factory-paint.js";

// Both drums are keyed to the distance the stock has travelled. Contrasting
// longitudinal teeth make the direction visible from the delivery side.
function drum(live,y) {
  const p=new THREE.Group();
  cylinder(p,0,0,0,.142,2.65,STEEL,16).rotation.z=Math.PI/2;
  for (const s of [-1,1]) {
    cylinder(p,1.332*s,0,0,.122,.09,SIGNAL,8).rotation.z=Math.PI/2;
    box(p,1.381*s,.042,0,.012,.145,.037,INSET,0);
  }
  for(let i=0;i<8;i++) {
    const a=i*Math.PI/4;
    box(p,0,.139*Math.cos(a),.139*Math.sin(a),2.14,.02,.039,i%2 ? EDGE : INSET,0).rotation.x=a;
  }
  const roll=assembly(live,p);
  roll.position.set(0,y,-2.044);
  return roll;
}

// Look through the open jaws at the carriage. Above them three pieces
// of offcut on a split saw match the actual stack carried by the player.
function millHead(p, bark) {
  const blade = new THREE.Shape();
  for (let i=0; i<12; i++) {
    for (const [step, r] of [[0,.648],[.25,.758],[.82,.698]]) {
      const a=Math.PI*(i+step)/12;
      const x=r*Math.cos(a), y=r*Math.sin(a);
      if (!i && !step) blade.moveTo(x,y);
      else blade.lineTo(x,y);
    }
  }
  blade.lineTo(-.65,0);
  blade.closePath();
  mesh(new THREE.ExtrudeGeometry(blade,{depth:.106,bevelEnabled:false}),material(EDGE),p,[0,2.143,-2.16]);
  box(p,0,1.976,-2.012,2.86,.215,.48,COIL,.047);
  box(p,0,1.869,-2.024,2.27,.079,.382,INSET,0);
  box(p,0,2.08,-2.017,2.76,.061,.488,SIGNAL,0);
  for (const side of [-1,1]) {
    // Flared cheeks protect the shafts. The two channels end at the
    // lower roller, leaving both sight lines through to the turntable.
    beam(p,[side*1.34,2.021,-2.107],[side*.37,2.341,-2.107],.159,DEEP,.03);
    beam(p,[side*1.3,2.08,-2.116],[side*.44,2.377,-2.116],.058,SIGNAL,0);
    for (const y of [.68,1.675]) {
      cylinder(p,side*1.239,y,-2.325,.148,.089,INSET,10).rotation.x=Math.PI/2;
      cylinder(p,side*1.239,y,-2.374,.084,.061,SIGNAL,6).rotation.x=Math.PI/2;
    }
    box(p,side*1.22,1.151,-2.34,.14,.584,.105,SIGNAL,.025);
    box(p,side*.495,.544,-2.594,.74,.18,.758,COIL,.022);
    for (const x of [.15,.84]) box(p,x*side,.681,-2.551,.069,.126,.84,bark,.023);
    for (let j=0;j<3;j++) {
      const z=-2.532-.179*j;
      cylinder(p,side*.495,.726,z,.077,.62,j===1?SIGNAL:STEEL,8).rotation.z=Math.PI/2;
    }
  }
  cylinder(p,0,2.215,-2.178,.495,.14,DEEP,20).rotation.x=Math.PI/2;
  cylinder(p,0,2.215,-2.262,.457,.035,SIGNAL,20).rotation.x=Math.PI/2;
  for (const [x,y] of [[-.214,2.119],[.214,2.119],[0,2.477]]) {
    cylinder(p,x,y,-2.365,.21,.25,bark,12).rotation.x=Math.PI/2;
    cylinder(p,x,y,-2.435,.206,.06,DEEP,12).rotation.x=Math.PI/2;
    cylinder(p,x,y,-2.499,.179,.023,"#ffcf81",12).rotation.x=Math.PI/2;
    for (const r of [.071,.134]) {
      const grain = mesh(new THREE.RingGeometry(r-.019,r,10),material("#b36836"),p,[x-.016,y+.009,-2.512]);
      grain.rotation.y=Math.PI;
      grain.scale.y=.91;
    }
    box(p,x+.096,y-.094,-2.515,.019,.107,.008,bark,0).rotation.z=.79;
  }
}

function cinches(g) {
  // One continuous webbing band around the convex hull of the three logs.
  const path=r=>{
    const shape=new THREE.Shape();
    for(const [x,y,a] of [[.18,-.15,-.5],[0,.16,1/6],[-.18,-.15,5/6]])
      shape.absarc(x,y,r,Math.PI*a,Math.PI*(a+2/3),false);
    shape.closePath();
    return shape;
  };
  const shape=path(.207);
  shape.holes.push(path(.189));
  const web=new THREE.ExtrudeGeometry(shape,{depth:.107,bevelEnabled:false,curveSegments:6});
  web.rotateY(Math.PI/2);
  for(const s of [-1,1]) {
    const x=.61*s;
    mesh(web,material(COIL),g,[x-.0535,0,0]);
    box(g,x,.019,.32,.139,.125,.031,STEEL,0).rotation.x=-.526;
    box(g,x,.022,.338,.091,.063,.029,INSET,0).rotation.x=-.526;
    cylinder(g,x,.038,.348,.014,.156,SIGNAL,7).rotation.z=Math.PI/2;
  }
}

export function timberSupply(site,cargo,wood,bark) {
  const p=new THREE.Group(), stack=new THREE.Group();
  for (const {x, z} of cargo.goods) {
    for (const s of [-1,1]) {
      box(p,x+s*.74,.23,z,.24,.46,1.27,bark,.018);
      box(p,x,.27,z+s*.49,2.1,.14,.16,wood,.018);
    }
    for (let i=-2;i<3;i++) {
      box(p,x,.46,z+.251*i,2.14,.11,.225,wood,0).userData.print=PLATE.board;
      for(const side of [-1,1]) cylinder(p,x+.74*side,.515,z+.251*i,.022,.007,STEEL,7);
    }
  }
  // A strapped bundle. The pale end grain and the dark straps make the
  // bundles identifiable from behind both the lathe and a running carrier.
  for (const [j,k,t] of [[-.18,-.15,2.11],[.18,-.15,.86],[0,.16,4.25]])
    log(stack,0,k,j,.185,1.886-.013*t,wood,bark,t);
  cinches(stack);
  box(p,0,.385,-2.04,2.68,.65,.55,COIL,.045);
  for (const s of [-1,1]) {
    box(p,s*1.233,1.034,-2.031,.232,1.78,.548,DEEP,.047);
    box(p,s*1.233,1.034,-2.31,.162,1.56,.036,SIGNAL,0);
    for(const y of [.683,1.678])
      cylinder(p,s*1.225,y,-2.044,.202,.238,COIL,12).rotation.z=Math.PI/2;
  }
  // Guide shoes lead into the bite of the two rollers.
  for (const side of [-1,1]) {
    box(p,side*1.075,.77,-2.29,.122,.14,.57,SIGNAL,.028).rotation.y=-side*.3;
    for (let j=0;j<3;j++) box(p,side*(.63+j*.167),.344,-2.331,.086,.358,.04,INSET,.009).rotation.z=.27*side;
  }
  box(p,0,.346,-2.328,1.06,.172,.057,INSET,.032);
  for(let j=-2;j<=2;j++) box(p,.18*j,.346,-2.37,.117,.083,.04,SIGNAL,.009);
  millHead(p,bark);
  assembly(site,p,2.58);
  const bundle=assembly(null,stack), live=site.userData.workLive;
  const dock=cargo.handoff;
  cargoDisplay(site,cargo,[bundle],()=>bundle.clone(),dock);
  const lower=drum(live,.683), upper=drum(live,1.678);
  const lanes=cargo.goods.map(({lane},i)=>{
    const log=bundle.clone(), jaw=new THREE.Group();
    log.rotation.y=Math.PI/2;
    live.add(log);
    box(jaw,0,0,0,.18,.28,1.04,INSET,.025);
    box(jaw,0,.122,0,.205,.061,1.08,SIGNAL,.012);
    for(const side of [-1,1]) box(jaw,0,.16,.36*side,.156,.019,.136,LAMP,0);
    return {bit:1<<i,lane,log,clamp:assembly(live,jaw),start:Infinity,position:0};
  });
  // Close the jaws on each bundle separately. Leave the pressure plate
  // free until both have dropped through, even if the spindle is still cold.
  return (clock,saved,instant,shake)=>{
    let advance=0;
    for(const a of lanes) {
      if(!(saved&a.bit)) a.start=Infinity;
      else if(instant || a.start===Infinity) a.start=instant ? -Infinity : clock;
      const age=clock-a.start, u=smooth(0,.79,age), down=smooth(.73,1.17,age);
      a.log.visible=!!(saved&a.bit) && down<1;
      a.log.position.set(dock.x+a.lane,dock.y+.056*u-.873*down,lerp(dock.z,0,u));
      a.clamp.visible=age<1.42;
      a.clamp.position.set(Math.sign(a.lane)*(1.08-.22*smooth(.61,.84,age)),1-.43*smooth(.96,1.42,age),0);
      advance=Math.max(advance,u-a.position);
      a.position=u;
    }
    lower.rotation.x+=advance*(-dock.z)/.147;
    upper.rotation.x=-lower.rotation.x;
    lower.position.y=.683-.36*shake;
    upper.position.y=1.678+shake;
  };
}

// A profiled billet with rings on the cut end. The bottom of the stock
// follows the tool, exposing the actual carving at full size underneath.
export function timber(live,wood,bark) {
  const p = new THREE.Group();
  log(p,0,.5,0,1.343,1,wood,bark,.89,true);
  return assembly(live,p,1);
}
