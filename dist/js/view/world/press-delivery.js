import * as THREE from "three";
import { box, cylinder, mesh, beam } from "../../engine/world/geometry/primitives.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { smooth, random, lerp } from "../../engine/lib/math/scalar.js";
import { NEWS_TOWER, PRESS_SECONDS } from "../../content/campaign/field-jobs.js";
import { INSET, COIL, STEEL, EDGE, SIGNAL, WARN, IVORY, DEEP, factoryFinish } from "./geometry/factory-paint.js";
import { deliveryHead } from "./geometry/utility-houses.js";
import { SPINDLE, SUPPLY, bearing } from "./geometry/pressroom.js";
import { sheet } from "./geometry/citadel.js";
import { assembly } from "./geometry/props.js";

const WHITE = "#fff7dc", HALF = Math.PI*.5;
const COPIES = 432, LAYERS = 18, THICKNESS = .43/LAYERS;

// The two low streams part around the dispatch desk. Sample the same
// footprint for their resting height as for their path through the air.
function aroundDesk(x,y,z,side) {
  if(y>13.1 || z<2.786 || z>14.9 || side*x>4.47) return x;
  const down=1-smooth(4.273,13.1,y);
  const past=smooth(2.786,5.293,z)*(1-smooth(8.941,14.9,z));
  const gap=3.027-side*x, push=.5*(gap+Math.hypot(gap,.647));
  return x+side*push*down*past*(1-smooth(3.412,4.47,side*x));
}

// One batch for the aerial edition, the two roof rollers and street delivery.
// The same bundle breaks up at three different distances. No per-copy bodies.
export function newspaperFan(parent,live,fold,print,ground,pitch,mouth) {
  const {x,z,crown,outlet,dispatch,start,stop}=NEWS_TOWER, rng=random(613), lip=mouth*Math.cos(pitch);
  const launchY=crown+mouth*Math.sin(pitch);
  const rain=new THREE.InstancedMesh(fold,print.clone(),COPIES), pivot=new THREE.Object3D();
  pivot.morphTargetInfluences=[0];
  rain.setMorphAt(0,pivot);
  rain.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  rain.boundingSphere=new THREE.Sphere(new THREE.Vector3(x,launchY*.5,z),73);
  live.add(rain);
  // Each pair of rollers feeds both ends of its shaft throughout the run.
  // Only the local edition leaves copies in the square. Terrain is sampled
  // once, including on a remote client first seeing the finished machine.
  const leaves=Array.from({length:COPIES},(_,i)=>{
    const street=i<192, roof=i>=192 && i<288, side=i%2?1:-1;
    const axis=street || roof ? 0 : i%3*2*Math.PI/3;
    const angle=axis+(rng()-.5)*2.21, reach=24+30*rng();
    const sx=street ? side*dispatch.x : roof ? side*outlet.x : lip*Math.sin(axis);
    const sz=street ? dispatch.z : roof ? outlet.z : lip*Math.cos(axis);
    const sy=street ? dispatch.y : roof ? outlet.y : launchY;
    const keep=street && i%12<2, proof=i===0;
    const dx=street ? side*(keep ? 2.55+5.21*rng() : 11.2*rng()-2) :
      roof ? side*(16.3*rng()-3.5) : reach*Math.sin(angle)+2.8;
    // Near copies settle on the apron. The old low end fell behind
    // the front windows when the slipstream curled back across the press.
    const dz=street ? (keep ? 10.1+6.2*rng() : 14.8+9*rng()) :
      roof ? 11+16*rng() : reach*Math.cos(angle)+4.1;
    const distance=Math.hypot(dx-sx,dz-sz);
    const lane=street ? side : Math.sign(dx)||side;
    const end=aroundDesk(dx,0,z+dz,lane);
    const floor=ground ? ground(parent.position.x+x+end,parent.position.z+z+dz)-parent.position.y : 0;
    const n=street ? i : roof ? i-192 : i-288;
    const portion=(n+.31*rng())/(street ? 192 : roof ? 96 : 144);
    const at=proof ? stop-.44 : lerp(start,stop,portion);
    const duration=Math.min(11.92-at, street ? 3.45+1.56*rng() : roof ? 4.3+1.69*rng() : 5.2+.88*rng());
    const rise=street ? 1.69+rng()*(keep ? 3 : 7.8) : roof ? 2.7+3*rng() : distance*Math.tan(pitch);
    // Folded copies travel edge-to-edge until the slipstream separates them.
    const bank=street ? side*(.49+.73*Math.cos(portion*17)) : 0;
    return {sx,sy,sz,dx,dz,axis,angle,street,bank,at,duration,distance,floor,rise,
      lane,near:keep,keep:keep && Math.abs(floor)<.14,proof,spin:rng()*2*Math.PI,
      size:(street ? .62 : roof ? .87 : 1.1)+.39*rng()};
  });
  return (time,kick)=>{
    rain.count=0;
    if(time>=start) for(const p of leaves) {
      const elapsed=time-p.at;
      if(elapsed<0 || (elapsed>=p.duration && !p.keep && !p.proof)) continue;
      const age=Math.min(elapsed,p.duration), u=age/p.duration;
      const peel=smooth(p.street ? .134 : .047,p.street ? .51 : .83,age), spread=1-(1-u)**5;
      const fall=smooth(.039,1,u), settle=smooth(.826,1,u);
      const spin=p.spin+age*(4.7+.61*Math.cos(p.spin))+4.1*(1-Math.exp(-4.2*age));
      const wave=Math.sin(spin), drift=peel*Math.sin(Math.PI*u)*(1-settle);
      const r=p.street ? 12.9*age : p.distance*spread, flap=peel*(1-settle);
      const px=p.sx+lerp(Math.sin(p.axis)*r,(p.dx-p.sx)*spread,peel)+drift*(1.24*wave-1.23);
      // A short jet carries the sidewalk run over the press canopy.
      const reach=p.near ? 1-(1-u)**9 : spread;
      const pz=p.sz+lerp(Math.cos(p.axis)*r,(p.dz-p.sz)*reach,peel)+drift*(p.near?.58:1.73)*Math.cos(spin*.61);
      const y=lerp(p.sy+kick*(1-peel),p.floor+.03+.013*Math.sin(p.spin),fall)
        +lerp(p.street ? 4.32*age : p.rise*spread,p.rise*spread,peel)*(1-u)**3+.77*drift*wave;
      const fan=p.bank*smooth(.12,.48,age)*(1-smooth(.67,1.77,age));
      const up=y+Math.abs(fan)*.91;
      pivot.position.set(x+aroundDesk(px+1.48*fan,up,z+pz,p.lane),up,z+pz);
      const roll=p.spin<3.72 ? Math.PI*(smooth(.12,.37,u)+smooth(.62,.9,u)) : 0;
      pivot.rotation.set(-HALF+roll+(p.street ? .324 : Math.atan2(p.rise,p.distance))*(1-peel)+flap*(wave+.84*Math.cos(spin*.54)),
        lerp(p.axis,p.angle,peel)+p.spin*u*2*peel,flap*.76*Math.sin(spin*.82),"YXZ");
      pivot.morphTargetInfluences[0]=flap*Math.sin(spin-.73);
      pivot.scale.setScalar(p.size*(p.keep ? 1 : 1-smooth(.935,1,u)));
      // A copy whips back and catches in the proof clip over the console.
      if (p.proof) {
        const fly=smooth(.05,.73,age), hit=smooth(.697,.75,age)-smooth(.75,1.03,age);
        pivot.position.set(x+lerp(p.sx,-.55,fly),p.sy+2.3*Math.sin(Math.PI*fly)+.25*fly,lerp(z+p.sz,7.31,fly));
        pivot.rotation.set(-HALF+fly*(HALF-.15)+hit*.45,Math.sin(6.28*fly)*1.78,.038*fly);
        pivot.scale.setScalar(1.16);
        pivot.morphTargetInfluences[0]=1.3*Math.sin(fly*12.56)*(1-fly)-hit*.83;
      }
      rain.setMorphAt(rain.count,pivot);
      pivot.updateMatrix();
      rain.setMatrixAt(rain.count++,pivot.matrix);
    }
    rain.visible=rain.count>0;
    if (rain.visible) {
      rain.instanceMatrix.needsUpdate=true;
      rain.morphTexture.needsUpdate=true;
    }
  };
}

// Keep the load readable under the mast, including from the switch. Both
// shutters rise together, leaving the returning proof free to pitch up.
export function streetDispatch(fixed,live) {
  const {x,z,dispatch,start,stop}=NEWS_TOWER;
  const y=dispatch.y, lip=z+dispatch.z, guide=lip-.439;
  const doors=new THREE.Group(), needle=new THREE.Group(), gauge=x+1.065;
  for (const side of [-1,1]) {
    const at=x+side*dispatch.x;
    deliveryHead(fixed,at,y,lip-.518,false);
    for(const s of [-1,1]) {
      const u=at+s*1.035;
      // The lower loading tier crosses the guide just above the gate.
      // Splice both channels behind the path of the lift forks.
      for(const [lo,hi] of [[1.589,3.954],[4.393,6.049]]) {
        box(fixed,u,(lo+hi)*.5,guide-.048,.112,hi-lo,.191,COIL,.018);
        cylinder(fixed,u,(lo+hi)*.5,guide+.067,.049,hi-lo-.044,SIGNAL,8);
      }
      for(const v of [1.845,3.748,4.483,5.889]) {
        sheet(fixed,u,guide,.148,[[-.557,v+.086],[-.083,v-.09],[.014,v+.047],
          [-.037,v+.126],[-.459,v+.183]],STEEL);
        cylinder(fixed,u,v,guide+.067,.064,.116,EDGE,8);
      }
    }
    cylinder(doors,at,0,0,.068,1.913,EDGE,12).rotation.z=HALF;
    sheet(doors,at,0,1.814,[[-.051,0],[-.049,-1.883],[.042,-1.893],
      [.086,-1.736],[.082,-.132],[.048,-.014]],DEEP);
    for (let i=0;i<4;i++) box(doors,at,-.37-.387*i,.094,1.721,.064,.052,SIGNAL,0);
    box(doors,at,-1.883,.052,1.879,.094,.183,STEEL,0);
  }
  const shutter=assembly(live,doors,2.04);
  shutter.position.set(0,y+1.012,guide);
  // The small proofing stand and a Bourdon pressure gauge sit on the desk.
  box(fixed,x-.55,2.64,7.31,1.644,.108,.285,STEEL,.012);
  box(fixed,x-.55,2.708,7.358,1.57,.061,.11,INSET,0);
  for (const s of [-1,1]) box(fixed,x-.55+s*.536,2.732,7.418,.167,.152,.084,SIGNAL,.018);
  box(fixed,gauge,2.647,7.098,.744,.14,.469,STEEL,.026);
  for(const [r,d,c] of [[.493,7.157,COIL],[.452,7.236,SIGNAL],[.408,7.314,WHITE]])
    cylinder(fixed,gauge,3.048,d,r,.105,c,32).rotation.x=HALF;
  for (let i=0;i<=16;i++) {
    const a=2.26-i*.28;
    box(fixed,gauge-.333*Math.sin(a),3.048+.333*Math.cos(a),7.38,
      i%4 ? .028 : .056,i%4 ? .058 : .094,.014,i>11 ? DEEP : INSET,0).rotation.z=a;
  }
  box(needle,0,.109,0,.052,.426,.021,"#d24232",0);
  cylinder(needle,0,0,.012,.083,.049,INSET,12).rotation.x=HALF;
  const hand=assembly(live,needle);
  hand.castShadow=false; // Keep the painted dial readable under the hood.
  hand.position.set(gauge,3.048,7.423);
  return (t,kick)=>{
    const load=.31*smooth(.12,1.14,t)+.27*smooth(1.18,2.55,t)+.42*smooth(2.88,4.04,t);
    const drop=.24*smooth(start,start+.153,t)+.54*smooth(start,stop,t)+.22*smooth(stop,stop+.24,t);
    const pressure=load-drop, snap=smooth(3.84,4.109,t)-smooth(4.21,4.415,t);
    const open=smooth(start-.18,start,t)-smooth(stop+.06,stop+.174,t);
    const rebound=smooth(stop+.174,stop+.238,t)-smooth(stop+.238,stop+.38,t);
    hand.rotation.z=2.26-pressure*(4.29+.124*Math.sin(t*41))-.16*snap-1.32*kick;
    // The stops keep the shutter out of the rollers on rebound.
    shutter.position.y=y+1.012+Math.max(0,.112*snap+2.074*open-.477*kick+.162*rebound);
  };
}

// The order of the vertices in the baked stack also gives the tray its fill.
export function leaves(bottom) {
  const paper=new THREE.Group();
  for (let i=0;i<LAYERS;i++) {
    const set=i%3, lip=((i*7)%5-2)*.004;
    // Each copy has the same vertex count for setDrawRange. The rounded
    // fold faces away; a second lip lifts on the near side of the stack.
    const y=bottom+i*THICKNESS;
    const fold=sheet(paper,(set-1)*.004,lip,1.206+.004*set,[
      [-.321,y],[-.342,y+.004],[-.351,y+.014],[-.338,y+.022],[-.31,y+THICKNESS],
      [.194,y+THICKNESS],[.347,y+.021],[.352,y+.013],[.205,y+.014],
      [.335,y+.008],[.332,y+.003],[.109,y]],set===1?IVORY:WHITE);
    fold.rotation.y=(set-1)*.003;
  }
  return paper;
}

// One broad web turns the corner over the blanket drum. The two edges
// converge under the former, then the cut copies fan out towards the tray.
function rotary(fixed,live) {
  const end = new THREE.Group(), stock = new THREE.Group(), jaw = new THREE.Group();
  cylinder(stock,0,0,0,SUPPLY.radius,2.56,WHITE,24).rotation.z=HALF;
  for (const s of [-1,1]) {
    const x=1.96*s;
    box(fixed,x,2.274,1.868,.866,1.31,.21,INSET,.053);
    for (const y of [1.91,2.665]) {
      cylinder(fixed,x,y,2.003,.351,.145,STEEL,18).rotation.x=HALF;
      cylinder(fixed,x,y,2.082,.283,.042,COIL,18).rotation.x=HALF;
      cylinder(fixed,x,y,2.151,.056,.132,STEEL,10).rotation.x=HALF;
      cylinder(fixed,x,y,2.209,.089,.042,SIGNAL,8).rotation.x=HALF;
    }
    for (const edge of [-1,1]) {
      // Return belts, brass seam and two bearing cheeks.
      box(fixed,x+.326*edge,2.299,2.003,.074,.766,.102,STEEL,0);
      const pin=s*(1.377+edge*.074);
      bearing(fixed,s*(1.392+edge*.066));
      cylinder(stock,pin,0,0,.169,.129,DEEP,16).rotation.z=HALF;
    }
    if(s===1) for (let i=0;i<5;i++){
      const a=i*2*Math.PI/5;
      box(end,.171*Math.cos(a),.171*Math.sin(a),0,.224,.076,.067,i===0?WARN:SIGNAL,0).rotation.z=a;
    }
    box(fixed,1.382*s,2.249,2.042,.128,1.429,.136,EDGE,.023);
    beam(fixed,[s*1.317,2.493,2.109],[s*.667,1.59,2.287],.066,STEEL);
    beam(fixed,[s*1.35,2.544,2.052],[s*1.1,2.176,2.141],.108,SIGNAL);
    // Arms travel along the bearing blocks. Paper exits below the knife.
    box(jaw,.704*s,.059,0,.159,.244,.233,DEEP,.018);
    cylinder(jaw,.706*s,.063,.143,.068,.064,SIGNAL,8).rotation.x=HALF;
    box(fixed,s*.79,1.683,2.236,.154,.453,.163,STEEL,.014);
    box(fixed,s*.783,1.634,2.35,.074,.337,.089,INSET,0);
  }
  box(jaw,0,0,0,1.387,.093,.123,STEEL,.011);
  box(jaw,0,-.038,.069,1.31,.03,.019,EDGE,0);
  const blade=assembly(live,jaw), roll=assembly(live,stock);
  roll.position.set(0,SUPPLY.y,SUPPLY.z);
  const drive=assembly(null,end);
  const fly=new THREE.InstancedMesh(drive.geometry,factoryFinish(true),5);
  live.add(fly);
  fly.receiveShadow=true;
  fly.boundingSphere=new THREE.Sphere(new THREE.Vector3(-2.371,2.271,2.337),4.91);
  return (sheets,crop,pressure) => {
    roll.rotation.x=sheets*.967;
    roll.scale.y=roll.scale.z=1-.27*sheets/COPIES;
    blade.position.set(0,1.63+.055*Math.sin(crop*2*Math.PI)-.105*pressure,2.395);
    drive.scale.set(1.135,1.135,1);
    for(let j=0;j<4;j++) {
      drive.position.set(j%2?1.96:-1.96,j>1?2.665:1.91,2.149);
      drive.rotation.z=(j>1?1:-1)*sheets*.261799+j;
      drive.updateMatrix();
      fly.setMatrixAt(j,drive.matrix);
    }
    // A larger take-up wheel rides the same paper count as the four
    // fine pulleys. Let it coast with the final copies and stop on bind.
    drive.position.set(...SPINDLE);
    drive.scale.set(1.715,1.715,1);
    drive.rotation.z=-sheets*.0386;
    drive.updateMatrix();
    fly.setMatrixAt(4,drive.matrix);
    fly.instanceMatrix.needsUpdate=true;
  };
}

// Two portions of the uncut web and six shingled copies share one draw.
// Collapse the unseen rows at the nip. Keeping UVs on the original row
// lets the printed type go under a roller rather than stretching to fit.
const ROWS=9, STRIDE=(ROWS+1)*2, STREAM=6;
function newsStream(live, print, stack) {
  const planes=Array.from({length:STREAM+2},()=>new THREE.PlaneGeometry(1,1,1,ROWS));
  const paper=mergeGeometries(planes);
  for (const p of planes) p.dispose();
  const {position,normal,uv}=paper.attributes;
  for (const a of [position,normal,uv]) a.setUsage(THREE.DynamicDrawUsage);
  paper.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,1.92,2.3),1.93);
  const web=mesh(paper,print,live);
  web.castShadow=false;
  const end=stack.z+.34;
  let u,v;
  function row(i,w,y,z,r,d,offset,fold=0,flap=0) {
    position.setXYZ(i,offset-w,y-flap,z);
    position.setXYZ(i+1,offset+w,y+flap,z);
    normal.setXYZ(i,0,Math.sin(r),Math.cos(r));
    normal.setXYZ(i+1,0,normal.getY(i),normal.getZ(i));
    uv.setXY(i,u+.992*fold/3,v-.2465*d);
    uv.setXY(i+1,u+.992*(1-fold)/3,v-.2465*d);
  }
  return (tile,travel,proof,height,running,shove) => {
    let start=0;
    web.visible=running || proof>0 && proof<1;
    if (!web.visible) return;
    u=(tile%3+.004)/3; v=1-(Math.floor(tile/3)+.007)/4;
    if (running) {
      const advance=travel/5%1;
      const tangent=SUPPLY.z+SUPPLY.radius*(1-.27*travel/COPIES)+.007;
      for (let k=0;k<2;k++) {
        const from=advance-k;
        for (let i=0;i<=ROWS;i++) {
          const t=Math.min(1,Math.max(0,from+i/ROWS));
          const taper=smooth(.31,1,t);
          row(start,1.248-.62*taper,SUPPLY.y+(1.504-SUPPLY.y)*t,tangent+(2.331-tangent)*taper+.016*Math.sin(t*Math.PI),
            .14,t-from,0,.2484*taper);
          start+=2;
        }
      }
    }
    // A high leading edge shoots forward, curls down, lands, then flexes
    // at the spine. Feed is continuous while the previous copy falls.
    const current=Math.floor(travel);
    for(let k=0;k<(running?STREAM:1);k++) {
      const id=current-k;
      if (running && (id<0 || id>=COPIES)) continue;
      const t=running?(travel-id)/STREAM:proof;
      const tip=smooth(0,.54,t), tail=smooth(.34,.805,t);
      const sag=smooth(.416,1,t), bounce=smooth(.78,.89,t)-smooth(.89,1,t);
      const bend=.19*Math.sin(t*Math.PI), offset=.036*Math.sin(2.71*id)*tail*(1-sag);
      for(let i=0;i<=ROWS;i++){
        const d=i/ROWS, f=1-d;
        const y=1.483-(1.483-height)*(.128*d*tip+(.86*d+.59)*sag)/(1.02+.47*d)
          +bend*d-.09*bounce*d;
        const fall=y+(height-y)*smooth(.775,1,t);
        const z=2.327+tip*d*(end-2.327)+.466*(tip-tail)*(1-.4*f)-tail*f*(3.007-end);
        row(start,.586+.018*sag,fall+bend*.36*Math.sin(f*Math.PI),z+.027*shove*(1-sag),
          HALF-.74*Math.sin(t*Math.PI)+.48*f*(1-sag),d,offset,0,.044*d*(1-sag)*tip*Math.sin(12*t+id*1.3));
        start+=2;
      }
    }
    paper.setDrawRange(0,(start/STRIDE)*ROWS*6);
    position.needsUpdate=normal.needsUpdate=uv.needsUpdate=true;
  };
}

export function delivery(fixed,live,print,stack,label) {
  const bed=stack.y-.215;
  const pile=assembly(live,leaves(0),.43);
  const vertices=pile.geometry.attributes.position.count/LAYERS;
  pile.position.set(0,bed,stack.z);
  const top=mesh(label,print,live);
  top.rotation.x=-HALF;
  top.castShadow=false;
  const press=rotary(fixed,live);
  const sheets=newsStream(live,print,stack);
  const ties=new THREE.Group(), shoe=new THREE.Group();
  for(const s of [-1,1]){
    box(ties,s*.578,0,0,.038,.47,.72,"#d04e46",0);
    box(shoe,s*.473,0,0,.103,.087,.666,COIL,.017);
    box(shoe,s*.473,.056,0,.088,.034,.553,WARN,0);
    box(shoe,s*.708,.112,-.21,.091,.266,.181,SIGNAL,.015);
    box(shoe,s*.596,.017,-.21,.244,.103,.126,STEEL,.012);
  }
  const bands=assembly(live,ties,.215), clamp=assembly(live,shoe,.27);
  let previous, picked;
  return (edition,proof,run,taken)=>{
    const t=run*PRESS_SECONDS;
    if(previous===proof+t && picked===taken) return;
    previous=proof+t; picked=taken;
    // Acceleration, a sustained high-speed run, then runout. Both flywheels,
    // cutter and the number of folded copies come from the work clock.
    const x=Math.max(0,Math.min(27.5,t-.53));
    const r=x<1?x*x/2:x>26.5?26.5-(27.5-x)**2/2:x-.5;
    const count=r/26.5*(COPIES+STREAM);
    const phase=(t+.14)%2.5;
    const running=count>0 && count<COPIES+STREAM;
    const thump=running ? smooth(2.31,2.5,phase)+1-smooth(0,.245,phase) : 0;
    const fill=Math.min(1,Math.max(0,count-STREAM+1)/COPIES);
    const settled=Math.max(1,Math.ceil(fill*LAYERS));
    const bind=smooth(28.21,28.73,t), release=smooth(29.38,29.91,t);
    const compress=smooth(28.63,28.76,t)-smooth(29.41,29.67,t);
    const height=bed+.006+fill*(.425+.053*(1-bind)-.035*compress-.024*thump);
    press(count,count/5,thump);
    pile.visible=proof>=1 && run<1;
    top.visible=pile.visible || (run>=1 && !taken);
    pile.geometry.setDrawRange(0,vertices*settled);
    pile.scale.y=(height-bed)/(THICKNESS*settled);
    top.position.set(0,height+.002,stack.z);
    bands.visible=bind>0 && run<1 && !taken;
    bands.position.set(0,(bed+height)*.5,stack.z);
    bands.scale.set(1.13-.13*smooth(28.73,29.12,t),(height-bed+.04)/.47,.001+.999*smooth(28.48,29,t));
    clamp.position.set(0,1.38-.201*(bind-release)-.036*compress,stack.z+.019);
    clamp.scale.x=1.52-.52*(bind-release);
    sheets(edition,count,proof,height+.008,running,thump);
  };
}
