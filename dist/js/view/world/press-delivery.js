import * as THREE from "three";
import { box, cylinder, mesh, beam } from "../../engine/world/geometry/primitives.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { smooth, random, lerp } from "../../engine/lib/math/scalar.js";
import { NEWS_TOWER, PRESS_SECONDS } from "../../content/campaign/field-jobs.js";
import { INSET, COIL, STEEL, EDGE, SIGNAL, WARN, IVORY, DEEP, factoryFinish } from "./geometry/factory-paint.js";
import { sheet } from "./geometry/citadel.js";
import { assembly } from "./geometry/props.js";

const WHITE = "#fff7dc", HALF = Math.PI*.5;
const COPIES = 432, LAYERS = 18, THICKNESS = .43/LAYERS;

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
    const dz=street ? (keep ? 7.3+9*rng() : 14.8+9*rng()) :
      roof ? 11+16*rng() : reach*Math.cos(angle)+4.1;
    const distance=Math.hypot(dx-sx,dz-sz);
    const floor=ground ? ground(parent.position.x+x+dx,parent.position.z+z+dz)-parent.position.y : 0;
    const n=street ? i : roof ? i-192 : i-288;
    const portion=(n+.31*rng())/(street ? 192 : roof ? 96 : 144);
    const at=proof ? stop-.44 : lerp(start,stop,portion);
    const duration=Math.min(11.92-at, street ? 3.45+1.56*rng() : roof ? 4.3+1.69*rng() : 5.2+.88*rng());
    const rise=street ? 1.69+rng()*(keep ? 3 : 7.8) : roof ? 2.7+3*rng() : distance*Math.tan(pitch);
    // Folded copies travel edge-to-edge until the slipstream separates them.
    const bank=street ? side*(.49+.73*Math.cos(portion*17)) : 0;
    return {sx,sy,sz,dx,dz,axis,angle,street,bank,at,duration,distance,floor,rise,
      keep:keep && Math.abs(floor)<.14,proof,spin:rng()*2*Math.PI,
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
      const pz=p.sz+lerp(Math.cos(p.axis)*r,(p.dz-p.sz)*spread,peel)+drift*1.73*Math.cos(spin*.61);
      const y=lerp(p.sy+kick*(1-peel),p.floor+.03+.013*Math.sin(p.spin),fall)
        +lerp(p.street ? 4.32*age : p.rise*spread,p.rise*spread,peel)*(1-u)**3+.77*drift*wave;
      const fan=p.bank*smooth(.12,.48,age)*(1-smooth(.67,1.77,age));
      pivot.position.set(x+px+1.48*fan,y+Math.abs(fan)*.91,z+pz);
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
// shutters are on one cross shaft. Nothing here takes over the camera.
export function streetDispatch(fixed,live) {
  const {x,z,dispatch,start,stop}=NEWS_TOWER;
  const y=dispatch.y, lip=z+dispatch.z;
  const doors=new THREE.Group(), needle=new THREE.Group(), gauge=x+1.065;
  for (const side of [-1,1]) {
    const at=x+side*dispatch.x;
    box(fixed,at,y,.566,2.085,1.62,.75,STEEL,.061);
    box(fixed,at,y,.931,1.896,1.484,.114,IVORY,0);
    box(fixed,at,y,.994,1.751,1.309,.094,INSET,0);
    for(const s of [-1,1]) {
      cylinder(fixed,at,y+s*.427,lip-.01,.144,1.714,SIGNAL,12).rotation.z=HALF;
      cylinder(fixed,at+s*.97,y-.293,.87,.062,1.558,SIGNAL,8);
      box(fixed,at+s*.97,y-.493,.87,.194,1.277,.19,DEEP,0);
      box(fixed,at+s*.97,y+.343,1.158,.107,.113,.119,EDGE,0);
    }
    box(fixed,at,y-.759,1.148,2.055,.108,.662,COIL,.018);
    box(doors,at,-.639,.036,1.826,1.294,.129,DEEP,.03);
    for (let i=0;i<3;i++) box(doors,at,-.32-.34*i,.104,1.722,.052,.044,SIGNAL,0);
    box(doors,at,-1.287,.065,1.887,.117,.217,STEEL,0);
  }
  const shutter=assembly(live,doors,1.34);
  shutter.position.set(0,y+.643,lip+.172);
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
  hand.position.set(gauge,3.048,7.423);
  return (t,kick)=>{
    const load=.31*smooth(.12,1.14,t)+.27*smooth(1.18,2.55,t)+.42*smooth(2.88,4.04,t);
    const drop=.24*smooth(start,start+.153,t)+.54*smooth(start,stop,t)+.22*smooth(stop,stop+.24,t);
    const pressure=load-drop, snap=smooth(3.84,4.109,t)-smooth(4.21,4.415,t);
    const open=smooth(start-.18,start,t)-smooth(stop+.06,stop+.174,t);
    const rebound=smooth(stop+.174,stop+.238,t)-smooth(stop+.238,stop+.38,t);
    hand.rotation.z=2.26-pressure*(4.29+.124*Math.sin(t*41))-.16*snap-1.32*kick;
    shutter.rotation.x=-.096*snap-1.715*open+1.12*kick-.128*rebound;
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
  cylinder(stock,0,0,0,.224,2.56,WHITE,24).rotation.z=HALF;
  for (const s of [-1,1]) {
    const x=1.96*s;
    box(fixed,x,2.274,1.868,.866,1.31,.21,INSET,.053);
    for (const y of [1.91,2.665]) {
      cylinder(fixed,x,y,2.003,.351,.145,STEEL,18).rotation.x=HALF;
      cylinder(fixed,x,y,2.082,.283,.042,COIL,18).rotation.x=HALF;
      cylinder(fixed,x,y,2.164,.089,.138,SIGNAL,8).rotation.x=HALF;
    }
    for (const edge of [-1,1]) {
      // Return belts, brass seam and two bearing cheeks.
      box(fixed,x+.326*edge,2.299,2.003,.074,.766,.102,STEEL,0);
      const pin=s*(1.377+edge*.074);
      cylinder(fixed,pin,3.009,1.965,.265,.096,STEEL,16).rotation.z=HALF;
      cylinder(stock,pin,0,0,.169,.129,DEEP,16).rotation.z=HALF;
    }
    if(s===1) for (let i=0;i<5;i++){
      const a=i*2*Math.PI/5;
      box(end,.171*Math.cos(a),.171*Math.sin(a),0,.224,.076,.067,i===0?WARN:SIGNAL,0).rotation.z=a;
    }
    box(fixed,1.382*s,2.339,2.005,.128,1.624,.136,EDGE,.023);
    beam(fixed,[s*1.317,2.493,2.109],[s*.667,1.59,2.287],.066,STEEL);
    beam(fixed,[s*1.35,2.544,2.052],[s*1.1,2.176,2.141],.108,SIGNAL);
    // Arms travel along the bearing blocks. Paper exits below the knife.
    box(jaw,.704*s,.059,0,.159,.244,.233,DEEP,.018);
    cylinder(jaw,.706*s,.063,.143,.068,.064,SIGNAL,8).rotation.x=HALF;
    box(fixed,s*.79,1.594,2.236,.154,.633,.163,STEEL,.014);
    box(fixed,s*.783,1.55,2.35,.074,.504,.089,INSET,0);
  }
  box(jaw,0,0,0,1.387,.093,.123,STEEL,.011);
  box(jaw,0,-.038,.069,1.31,.03,.019,EDGE,0);
  const blade=assembly(live,jaw), roll=assembly(live,stock);
  roll.position.set(0,3.009,1.965);
  const drive=assembly(null,end);
  const fly=new THREE.InstancedMesh(drive.geometry,factoryFinish(true),4);
  live.add(fly);
  fly.receiveShadow=true;
  fly.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,2.28,2.166),2.42);
  return (sheets,crop,pressure) => {
    roll.rotation.x=sheets*.967;
    roll.scale.y=roll.scale.z=1-.27*sheets/COPIES;
    blade.position.set(0,1.63+.055*Math.sin(crop*2*Math.PI)-.105*pressure,2.395);
    for(let j=0;j<4;j++) {
      drive.position.set(j%2?1.96:-1.96,j>1?2.665:1.91,2.149);
      drive.rotation.z=(j>1?1:-1)*sheets*.261799+j;
      drive.updateMatrix();
      fly.setMatrixAt(j,drive.matrix);
    }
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
      for (let k=0;k<2;k++) {
        const from=advance-k;
        for (let i=0;i<=ROWS;i++) {
          const t=Math.min(1,Math.max(0,from+i/ROWS));
          const taper=smooth(.31,1,t);
          row(start,1.248-.62*taper,3.005-1.501*t,2.162+.169*taper+.03*Math.sin(t*Math.PI),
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
