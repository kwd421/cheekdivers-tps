import * as THREE from "three";
import { clamp, lerp, smooth } from "../../engine/lib/math/scalar.js";
import { beam, box, cylinder, mesh } from "../../engine/world/geometry/primitives.js";
import { material } from "../../engine/world/materials.js";
import { fillModelSlots } from "../../engine/world/model-slots.js";
import { MeshEffectBatch } from "../../engine/render/effect-batch.js";
import { glowing } from "../../engine/core/bloom-pipeline.js";
import { niloToon } from "../../engine/render/actors/nilo-toon.js";
import { LATHE } from "../../content/campaign/field-jobs.js";
import { panel } from "./geometry/citadel.js";
import { gantry, gildingBed, foilJaw } from "./geometry/workshop-tools.js";
import { timber, timberSupply } from "./statue-feed.js";
import { toolLever } from "../../rules/campaign/mission-rules.js";
import { assembly, workGrip } from "./geometry/props.js";
import { joineryMill } from "./geometry/joinery-mill.js";
import { INSET, BLUE, COIL, EDGE, STEEL, DEEP, TIP, LAMP, SIGNAL, IVORY, PLATE }
  from "./geometry/factory-paint.js";

// Same field enamel and instruments as the relay. The leaf colours are
// from the gold crayon, the cut wood from the sawmill's planks and logs.
const gold = "#ffcf46", light = "#fff2b4", wood = "#bb985d", bark = "#82613d";
const TAU = 2 * Math.PI, bed = .86, height = 3.94;

function roller(parts, x) {
  gildingBed(parts,x,wood);
  box(parts, x,.41,.733, .78,.136,.048, INSET,0);
  box(parts, x,.41,.76, .65,.058,.012, LAMP,0);
}

function press(parent) {
  const p = new THREE.Group();
  box(p, 0,.13,0, 4.8,.38,3.8, INSET,.14);
  box(p, 0,.466,0, 4.62,.475,3.58, COIL,.13);
  box(p, 0,.703,0, 4.73,.16,3.69, STEEL,.075);
  // The deck floats on the bearing, clear of the fixed rim at full load.
  cylinder(p, 0,bed-.091,0, 1.686,.096, INSET,32);
  cylinder(p, 0,bed-.049,0, .635,.043, STEEL,16);
  gantry(p);
  joineryMill(p);
  for (const s of [-1,1]) {
    // Fluted guide rails, with brass shoes at both ends of the travel.
    const x = s*2;
    box(p, x,2.67,-.05, .48,4.26,.62, COIL,.08);
    box(p, x,2.69,.272, .324,3.84,.075, INSET,0);
    cylinder(p, x,2.71,.32, .082,3.74, EDGE,12);
    box(p, x,2.69,-.372, .08,3.65,.05, SIGNAL,0);
    box(p, s*1.778,3.896,-.36, .203,.081,.084, SIGNAL,.018);
    for (const y of [.788,4.856]) {
      box(p, x,y,0, .725,.157,.916, BLUE,.041);
      box(p, x,y+.041,0, .754,.049,.954, SIGNAL,.012);
      cylinder(p, x,y-.008,.461, .054,.058, EDGE,6).rotation.x = Math.PI/2;
    }
    box(p, x,4.914,0, .49,.093,.612, LAMP,.045);
    panel(p,s*1.302,.273,1.603,.984,.484,.855,.219,BLUE);
    box(p, s*1.28,.766,1.84, .854,.664,.09, INSET,.038);
    panel(p,s*1.302,1.08,1.603,1.006,.497,.09,.222,EDGE,.015);
    for (let k = 0; k < 4; k++)
      box(p, s*(1.95 + k*.079),.481,1.787, .036,.36,.039, SIGNAL,0).rotation.z = -.31;
    roller(p,s*4.8);
    box(p,s*5.35,3.254,.196,.189,3.66,.243,COIL,.024);
    box(p,s*4.8,4.931,.239,1.31,.183,.363,SIGNAL,.024);
    box(p,s*2,4.923,.402,.56,.18,1.026,STEEL,.024);
  }
  // Left starter plunger and a gauge. Right hand crank has a fixed axle.
  cylinder(p,-1.28,1.174,1.57,.164,.099,INSET,16);
  mesh(new THREE.PlaneGeometry(.53,.53), material(EDGE), p, [-1.28,.776,1.892]).userData.print = PLATE.dial;
  cylinder(p, 1.28,.833,1.91, .122,.25, SIGNAL,14).rotation.x = Math.PI/2;
  box(p, 0,.465,1.804, 1.08,.324,.088, INSET,.024);
  for (let i = -3; i <= 3; i++) box(p, i*.141,.465,1.856,.084,.176,.03, STEEL,0).rotation.z = -.25;
  // The cord hangs in a little winch by the plaza, clear of the approach.
  box(p, 0,.127,7, .64,.294,.64, INSET,.052);
  box(p,0,.043,4.26,.139,.084,4.93,COIL,.015);
  cylinder(p, 0,1.32,7.032, .141,.514, INSET,16).rotation.z = Math.PI/2;
  for (let i=-2;i<=2;i++) cylinder(p,i*.068,1.32,7.032,.171,.063,IVORY,12).rotation.z=Math.PI/2;
  for (const s of [-1,1]) {
    box(p, s*.251,.783,7.032, .097,1.089,.224, COIL,0);
    cylinder(p,s*.255,1.32,7.032,.2,.092, BLUE,12).rotation.z = Math.PI/2;
    cylinder(p,s*.31,1.32,7.032,.093,.044,SIGNAL,8).rotation.z=Math.PI/2;
  }
  assembly(parent,p,2.6);
}

function controls(live) {
  const p = new THREE.Group();
  cylinder(p,0,-.11,0,.068,.279,STEEL);
  cylinder(p,0,0,.187,.059,.415,STEEL,10).rotation.x=Math.PI/2;
  cylinder(p,0,0,.381,.069,.59,TIP,12).rotation.z=Math.PI/2;
  for(const s of [-1,1]) cylinder(p,s*.28,0,.381,.087,.051,DEEP,12).rotation.z=Math.PI/2;
  const button = assembly(live,p);
  const w = new THREE.Group();
  mesh(new THREE.TorusGeometry(.26,.037,7,24),material(TIP),w);
  for (const s of [-1,1]) {
    for (const v of [-1,1]) {
      box(w,s*.114,v*.114,0,.2,.04,.038,SIGNAL,0).rotation.z = s*v*TAU/8;
      cylinder(w,s*.18,v*.18,.159,.043,.3,DEEP,10).rotation.x = Math.PI/2;
      cylinder(w,s*.18,v*.18,.305,.052,.033,EDGE,10).rotation.x = Math.PI/2;
    }
  }
  cylinder(w,0,0,.036,.096,.088,EDGE,8).rotation.x = Math.PI/2;
  const wheel = assembly(live,w);
  wheel.position.set(1.28,.833,2.051);
  const rope = new THREE.Group();
  mesh(new THREE.TorusGeometry(.159,.04,7,18),material(TIP),rope);
  const line=cylinder(live,0,1,7.202,.041,1,IVORY,8);
  return { button, wheel, line, pull: assembly(live,rope) };
}

function cutter(live) {
  const p = new THREE.Group();
  for (const s of [-1,1]) {
    // Two side bearings joined ahead of the cold rail. The oil line runs behind it.
    box(p, s*1.605,0,0, .234,.168,.385, INSET,.027);
    for(const u of [-.322,.322]) box(p,s*2+u,0,.091,.113,.274,.789,TIP,.027);
    box(p, s*2,0,.475, .682,.269,.096, TIP,.026);
    box(p, s*2,0,.528, .408,.087,.036, LAMP,0);
  }
  const slide = assembly(live,p);
  const wheel = new THREE.Group();
  for (const y of [-.072,.072])
    mesh(new THREE.TorusGeometry(1.477,.074,6,36),material(y>0 ? SIGNAL : INSET),wheel,[0,y,0]).rotation.x = Math.PI/2;
  for (let i = 0; i < 20; i++) {
    const a = i * TAU / 20;
    box(wheel,1.428*Math.sin(a),0,1.428*Math.cos(a), .201,.16,.211, i%5 ? STEEL : LAMP,0).rotation.y = a-.24;
  }
  const plate=new THREE.Group();
  cylinder(plate,0,bed-.018,0,1.38,.036,SIGNAL,32);
  cylinder(plate,0,bed-.013,0,1.27,.034,STEEL,32);
  for(let i=0;i<8;i++) {
    const a=i*TAU/8;
    box(plate,1.205*Math.sin(a),bed,1.205*Math.cos(a),.103,.026,.258,i?INSET:LAMP,0).rotation.y=a;
  }
  return { slide, ring: assembly(live,wheel), table:assembly(live,plate,bed) };
}

// One replica of the crossed-arm payload. Its painted features become
// relief in wood and leaf, leaving the shared drop material untouched.
function effigy(live) {
  const figure = new THREE.Group(), leaf = { value: 0 }, rough = { value: .83 };
  const timber = new THREE.Color(wood), gilt = new THREE.Color(gold), gleam = { value: -1 };
  const coat = new THREE.MeshToonMaterial({ vertexColors:true, side: THREE.DoubleSide });
  coat.customProgramCacheKey = () => "gilded-carving";
  coat.userData.toonRamp = "coated";
  niloToon(coat,material(gold,.22,.8));
  const prepare = coat.onBeforeCompile;
  coat.onBeforeCompile = (shader, renderer) => {
    prepare(shader,renderer);
    // The occlusion pass clones the material. Keep the animated tint on the
    // same live uniforms as the polish, including on its stencil variant.
    shader.uniforms.carvingTint = { value: coat.color };
    shader.uniforms.leafGlow = { value: coat.emissive };
    shader.uniforms.carvingSheen = gleam;
    shader.uniforms.toonMetalness = leaf;
    shader.uniforms.toonRoughness = rough;
    shader.vertexShader = "varying vec3 carving;\n" + shader.vertexShader.replace("#include <begin_vertex>",
      "#include <begin_vertex>\ncarving = position;");
    shader.fragmentShader = "varying vec3 carving; uniform vec3 carvingTint, leafGlow; uniform float carvingSheen;\n" + shader.fragmentShader.replace("#include <map_fragment>", `
      #include <map_fragment>
      float ink = .6;
      #ifdef USE_MAP
        ink = sqrt(toonLuma(sampledDiffuseColor.rgb));
      #endif
      float rings = length(carving.xz + vec2(.07,.18)) * 212. + 2.4*sin(carving.y*17.);
      float grain = (.11 - .12*toonMetalness)*sin(rings);
      diffuseColor.rgb = carvingTint * (.27 + 1.16*ink + grain);
      // A narrow reflection travels up the gold once the velvet parts.
      // Keep the silhouette and stamped lettering readable outside it.
      float sweep = carving.y + .42*carving.x - carvingSheen;
      float hot = 1. - smoothstep(.012,.082,abs(sweep));
      float echo = 1. - smoothstep(.0,.024,abs(sweep+.124));
      totalEmissiveRadiance = leafGlow + vec3(1.44,.99,.34)*(hot+.53*echo)*toonMetalness;
    `);
  };
  figure.position.y = bed;
  figure.scale.setScalar(height/1.5);
  live.add(figure);
  const pieces=[], stain=new THREE.Color();
  let last;
  figure.userData.modelSlot = { id: "ceo", filled: () => {
    figure.traverse(o => {
      if (!o.isMesh) return;
      coat.map = o.material.map;
      o.material = coat;
      // Only this copy receives the leaf. Its left and right panels press
      // from the shoulders down, following the carriages on the beam.
      const geometry=o.geometry=o.geometry.clone(), pos=geometry.attributes.position;
      geometry.userData={...geometry.userData,shared:false};
      const tint=new THREE.BufferAttribute(new Float32Array(pos.count*3),3);
      const times=new Float32Array(pos.count);
      for(let i=0;i<pos.count;i++) {
        times[i]=(pos.getX(i)<0 ? .444 : .574)+.232*(1-pos.getY(i)/1.5);
        tint.setXYZ(i,timber.r,timber.g,timber.b);
      }
      geometry.setAttribute("color",tint.setUsage(THREE.DynamicDrawUsage));
      pieces.push({tint,times});
      last=undefined;
    });
  } };
  fillModelSlots(figure);
  return (angle, gild, seconds, exposed) => {
    figure.visible = exposed;
    figure.rotation.y = angle;
    const finish=smooth(.44,.93,gild);
    leaf.value = .8*finish;
    rough.value = lerp(.83,.20,finish);
    gleam.value=-.56+2.64*smooth(.39,1.39,seconds);
    coat.emissive.copy(gilt).multiplyScalar(.135*finish+.17*smooth(.35,.65,seconds)*(1-smooth(.65,1.41,seconds)));
    if(finish===last) return;
    last=finish;
    for(const {tint,times} of pieces) {
      for(let i=0;i<tint.count;i++) {
        stain.copy(timber).lerp(gilt,smooth(times[i],times[i]+.114,gild));
        tint.setXYZ(i,stain.r,stain.g,stain.b);
      }
      tint.needsUpdate=true;
    }
  };
}

// Two pleated halves meet above the crown. The last rows form a
// weighted gold hem, so the reveal clears the head as well as the arms.
function curtain() {
  const rows = [[0,0,0],[.035,.51,.56],[.17,.86,.87],[.54,.95,.98],
    [1.11,.97,.97],[1.44,1.218,1.227],[2.23,1.212,1.224],[3.35,1.1,1.08],
    [3.51,1.11,1.1],[3.64,1.12,1.1],[4.11,1.13,1.13]];
  const n = 28, cloth = new THREE.PlaneGeometry(1,1,n,rows.length-1);
  const pos = cloth.attributes.position, colors = new Float32Array(3*pos.count);
  for (let j = 0; j < rows.length; j++) {
    const [drop,w,d] = rows[j], c = new THREE.Color(j === 8 || j === 9 ? gold : DEEP);
    for (let i = 0; i <= n; i++) {
      const t = Math.PI*i/n, k = i + (n+1)*j;
      const fold = i%2 ? .988 : 1.052, hem = Math.cos(6*t) * drop * .039;
      pos.setXYZ(k, fold*w*Math.sin(t), -drop+hem, .105 + fold*d*Math.cos(t));
      const shade = i%2 ? .68 : 1.32;
      colors.set([c.r*shade, c.g*shade, c.b*shade],3*k);
    }
  }
  cloth.setAttribute("color",new THREE.BufferAttribute(colors,3));
  cloth.computeVertexNormals();
  return cloth;
}

function rollers(live) {
  const cloth = curtain();
  const silk = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .86 });
  const foil = new THREE.PlaneGeometry(.946,1,6,18);
  const pos = foil.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), v = .5-pos.getY(i);
    const curl = .192*Math.sin(Math.min(v*8,Math.PI/2));
    pos.setXYZ(i, x, -v, curl+.023*Math.cos(12*x-11*v)+.013*Math.cos(29*v));
  }
  foil.computeVertexNormals();
  const paper = new THREE.MeshStandardMaterial({ vertexColors:true, side: THREE.DoubleSide, metalness: .71, roughness: .24 });
  return [-1,1].map(side => {
    const sheet = mesh(foil.clone(),paper.clone(),live), drape = mesh(cloth,silk,live);
    const tint=new THREE.BufferAttribute(new Float32Array(pos.count*3),3);
    sheet.geometry.setAttribute("color",tint.setUsage(THREE.DynamicDrawUsage));
    const ropes=new THREE.Group();
    for(const s of [-1,1]) cylinder(ropes,s*.329,.5,0,.026,1,STEEL,6);
    const lift=assembly(live,ropes,1);
    const jaw=new THREE.Group();
    foilJaw(jaw);
    const bar=assembly(live,jaw);
    sheet.userData.noOutline = drape.userData.noOutline = true;
    const p = new THREE.Group();
    // Pivot at the grip. A cranked handle keeps the top pass within reach.
    box(p,0,.185,0,.37,.195,.102,light,.03);
    box(p,0,.185,.092,.35,.14,.09,BLUE,.025);
    for (const s of [-1,1]) beam(p,[s*.156,.185,.099],[s*.156,0,.27],.051,STEEL);
    box(p,0,0,.27,.42,.08,.076,SIGNAL,.025);
    const pad = assembly(live,p);
    sheet.geometry.attributes.position.setUsage(THREE.DynamicDrawUsage);
    sheet.geometry.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,-.5,0),1.46);
    return { side, sheet, drape, pad, lift, bar, tint, rest:pos, bit: side < 0 ? 2 : 4 };
  });
}

// The cutter throws splinters in short tangential arcs. The same fixed
// batch draws the leaf flecks and the four-point flashes at unveiling.
function shavings(live) {
  const batch = new MeshEffectBatch(live, new THREE.OctahedronGeometry(),
    new THREE.MeshBasicMaterial({ vertexColors: true }), 48, { fixed: true });
  batch.mesh.userData.noOutline = true;
  glowing(batch.mesh,1.42);
  const at = new THREE.Vector3(), size = new THREE.Vector3(), rot = new THREE.Quaternion();
  const yaw = new THREE.Vector3(0,1,0), z = new THREE.Vector3(0,0,1);
  const brass = new THREE.Color(gold), pale = new THREE.Color(light), chip = new THREE.Color(wood);
  return (travel, height, age, clock, press) => {
    batch.clear();
    if (press>0 && press<3.59) for (let i=0; i<36; i++) {
      const t=(press*1.63+i*.618)%1, a=i*2.4, r=1.06+1.43*t;
      if (t>press*1.63 || t<(press-2.96)*1.63) continue;
      at.set(r*Math.cos(a),1.06+(5.41+.6*Math.cos(i))*t-5.88*t*t,r*Math.sin(a));
      size.set(.16,.048,.088).multiplyScalar(1-t);
      batch.add(at,rot.setFromAxisAngle(z,12*t+i),size,i%3 ? chip : pale);
    }
    if (travel > 0 && travel < 1) for (let i = 0; i < 16; i++) {
      const t = (clock*1.81+.618*i)%1, a = 4.8*i + 13*travel;
      const r = 1.52 + 1.08*t;
      at.set(r*Math.cos(a),height+1.13*t-1.96*t*t,r*Math.sin(a));
      size.set(.141,.031,.057).multiplyScalar(1-t);
      batch.add(at,rot.setFromAxisAngle(z,7*t+i),size,chip);
    }
    if (age > 0 && age < 1.17) for (let i = 0; i < 24; i++) {
      const t = age-.17*(i%5)/4, a = 2.4*i;
      if (t<=0 || t>=1) continue;
      const r = .64+2.51*(1-(1-t)**3), flash = smooth(0,.146,t)*(1-smooth(.17,1,t));
      const fall = 3.8*t-5.26*t*t+.081*Math.sin(15*t+i);
      at.set(r*Math.cos(a),1.55+i%6*.448+fall, r*Math.sin(a));
      if (i%3) {
        size.set(.062,.169,.023).multiplyScalar(flash);
        batch.add(at,rot.setFromAxisAngle(yaw,a+12*t),size,brass);
      } else {
        rot.setFromAxisAngle(z,.09+.88*t+i);
        batch.add(at,rot,size.set(.048,.338,.048).multiplyScalar(flash),pale);
        batch.add(at,rot,size.set(.235,.045,.045).multiplyScalar(flash),pale);
      }
    }
    batch.flush();
  };
}

export function statueWorkshop(root,r,y,cargo) {
  const group = new THREE.Group(), live = new THREE.Group();
  group.position.set(r.x,y,r.z);
  root.add(group);
  press(group);
  group.userData.workLive = live;
  group.add(live);
  const feed=timberSupply(group,cargo,wood,bark);
  const lamp=box(live,-2,2.77,.412,.117,1,.011,LAMP,0);
  const gauge=new THREE.Group();
  box(gauge,0,.066,.015,.031,.186,.026,TIP,.005);
  cylinder(gauge,0,0,.027,.032,.036,DEEP,10).rotation.x=Math.PI/2;
  const needle=assembly(live,gauge);
  needle.position.set(-1.28,.776,1.908);
  const { button, wheel, line, pull } = controls(live), { slide, ring, table } = cutter(live);
  // Each quarter turn takes a fresh pair of opposite handles. The local
  // +Z of the grip frame points into the machine like a steering column.
  const stock = timber(live,wood,bark), figure = effigy(live), wings = rollers(live), chips = shavings(live);
  const cloth=wings[0].drape.geometry.attributes.position.setUsage(THREE.DynamicDrawUsage), pattern=cloth.clone();
  const grip = workGrip(wheel,.255,.222);
  group.userData.handles = {
    button: workGrip(button,.171,.381), crank: grip, cord: workGrip(pull,.133,.05),
    leftFoil: workGrip(wings[0].pad,.122,.27), rightFoil: workGrip(wings[1].pad,.122,.27),
  };
  let lastLoad=0, feedTime=-Infinity, lastCrank, lastLeft, lastRight, lx, rx;
  let previous = -1, lastTime, lastCut, lastCord, lastPush, settled = false, start = -Infinity;

  // Travel and gilding share the host's clock. The tool stops at the waist
  // until the turntable faces out. Never leave a frozen spray of sawdust.
  function update(clock, mask, turn, progress, action = {}) {
    const { crank = 0, button: push = 0, cord = 0, leftFoil = 0, rightFoil = 0, finish = 0 } = action;
    const busy = lastCord!==cord || lastPush!==push || lastCrank!==crank || lastLeft!==leftFoil ||
      lastRight!==rightFoil || lx!==action.leftPad || rx!==action.rightPad;
    lastCrank=crank; lastLeft=leftFoil; lastRight=rightFoil;
    lx=action.leftPad; rx=action.rightPad;
    lastCord = cord;
    lastPush = push;
    const heat = Math.min(1,4*progress), cut = clamp((4*progress-1)*.5,0,1), gild = Math.max(0,4*progress-3);
    const supply=action.saved??0;
    const instant = previous < 0 || clock < lastTime || clock-lastTime > 1;
    lastTime = clock;
    if (settled && !busy && previous===mask && progress===lastCut && supply===lastLoad) return;
    if (supply!==lastLoad) {
      lastLoad=supply;
      feedTime=instant ? -Infinity : clock;
    }
    const loadTime=(4*progress-1)*LATHE.pass;
    const force=smooth(0,.34,loadTime)-smooth(LATHE.crush-.13,LATHE.crush+.14,loadTime);
    const shake=force*(.077*Math.sin(clock*55)+.047*Math.cos(clock*83));
    feed(clock,supply,instant,shake);
    const loaded=smooth(LATHE.crush,LATHE.seated,loadTime);
    const knock=smooth(3.45,3.57,loadTime)-smooth(3.57,3.78,loadTime);
    lamp.visible=heat>0;
    lamp.scale.y=Math.max(.001,heat*3.46);
    lamp.position.y=1.06+lamp.scale.y*.5;
    needle.rotation.z=1.82-heat*3.27+2.72*shake+Math.sin(clock*46)*heat*(1-heat)*.23;
    if (instant || (mask^previous)&1) start = instant ? -Infinity : clock;
    const rotating = crank*2;
    const facing = Math.PI*(1+crank);
    grip.gun.rotation.set(0,Math.PI,-.72*Math.sin(rotating*TAU));
    // Tighten against the cord, swing clear, then let the weight of the
    // hem take the cloth beyond its rest before it folds against the post.
    const pullOpen=smooth(.094,.547,finish);
    const part=.035*cord+.965*pullOpen-.064*Math.sin(Math.PI*smooth(0,.143,finish));
    const billow=Math.sin(Math.PI*part);
    const flap=Math.sin(Math.max(0,finish-.72)*12)*smooth(.72,1,finish)*(1-smooth(.81,2.23,finish));
    // Both curtains share this pattern. A travelling fold pulls the
    // top rings first. The heavy hem catches up and swings past them.
    if (finish>0 && finish<1.83) {
      for (let i=0;i<pattern.count;i++) {
        const d=-pattern.getY(i)/4.11, t=finish-.182*d;
        const catchUp=smooth(.094,.547,t), past=Math.max(0,t-.41);
        const tail=1-smooth(.54,1.61,t), swing=Math.sin(past*11.6)*tail*d;
        const lag=.955*(catchUp-pullOpen)+.223*swing;
        const x=pattern.getX(i), y=pattern.getY(i), z=pattern.getZ(i);
        cloth.setXYZ(i,x+lag*(1.49-.78*x)/(1-.78*part),y+.186*swing-.46*lag*d,z+.31*d*(pullOpen-catchUp)+.107*swing);
      }
      cloth.needsUpdate=true;
    }
    const press = mask & 1 ? .6+.4*(1-smooth(.1,.32,clock-start)) : toolLever(push,1);
    button.position.set(-1.28,1.346-.246*press,1.57);
    wheel.rotation.z = -rotating*TAU;
    const yank=mask&8 ? 1-smooth(.025,.217,finish) : smooth(.47,.9,cord)-.086*Math.sin(Math.PI*smooth(.2,.47,cord));
    const bounce=Math.sin(27*finish)*Math.exp(-5*finish);
    pull.position.set(0,.886-.431*yank+.124*bounce,7.202+.078*yank);
    pull.rotation.x=-.43*yank+.76*bounce;
    line.scale.y=1.32-pull.position.y-.141;
    line.position.y=1.32-line.scale.y*.5;

    // Home the cutter while heating. Keep the edge at the exposed seam
    // as it pares away the stock and park it above the belt for indexing.
    const rise=.56*smooth(LATHE.seated/(2*LATHE.pass),.5,cut)+.44*smooth(.5,.955,cut);
    const home=1.025+.94*(1-smooth(.81,1,heat))+2.27*Math.sin(Math.PI*heat);
    // Cushion both end stops. The head keeps pace through the middle of the cut.
    const travel=home+3.734*(rise-smooth(.955,1,cut))+shake+.154*knock;
    const level=travel<1.164 ? 1.034+.13*Math.exp((travel-1.164)/.13)
      : travel>4.515 ? 4.645-.13*Math.exp((4.515-travel)/.13) : travel;
    slide.position.x=ring.position.x=.094*shake;
    slide.rotation.z=ring.rotation.z=shake*.057;
    table.position.y=shake*.028;
    slide.position.y=ring.position.y=level;
    ring.rotation.y=TAU*(68*cut+heat*heat*9);
    stock.visible = rise < loaded;
    stock.position.y = bed + height*(rise + loaded - 1) + .13*knock;
    table.rotation.y = stock.rotation.y = facing;
    stock.scale.y = Math.max(.001,height*(1-rise));
    figure(facing,gild,finish,rise>0 && loaded===1);
    chips(cut!==.5 ? rise : 0, level, finish>0 ? (finish-.397)*.754 : (gild-.46)*7,clock,loadTime);
    let moving = busy || clock-feedTime<1.68 || clock-start < .33 || ((mask&8) && finish < 2.35);
    for (const wing of wings) {
      const { bit, sheet, drape, pad, side, bar, lift, tint, rest } = wing;
      const stroke = side < 0 ? leftFoil : rightFoil;
      const offset = (side < 0 ? action.leftPad : action.rightPad) ?? 0;
      const hang = mask & bit ? 1 : stroke;
      const ready = side < 0 ? heat>=1 : cut>=.5;
      pad.visible = !(mask & bit) && ready;
      const row=Math.min(2,Math.floor(stroke*3+1e-6));
      pad.position.set(side*4.8+.298*offset,1.261-.276*row,.655);
      pad.rotation.z = -.068*offset;
      // A stroke burnishes just its own horizontal strip. The same sheet
      // then rides the lifting frame to its side of the turning stock.
      if(wing.polish!==hang) {
        for(let i=0;i<tint.count;i++) {
          const stripe=Math.min(2,Math.floor(-rest.getY(i)*3+1e-6)), gloss=clamp(hang*3-stripe,0,1);
          tint.setXYZ(i,.47+.53*gloss,.17+.47*gloss,.032+.045*gloss);
        }
        tint.needsUpdate=true;
        sheet.material.emissive.setRGB(.12*hang,.062*hang,.015*hang);
        wing.polish=hang;
      }
      const pass=gild-(side>0 ? .104 : 0);
      const up=smooth(0,.17,pass), launch=smooth(.17,.436,pass);
      const attach=smooth(.435,.707,pass), retract=smooth(.705,.882,pass);
      sheet.visible = ready && attach < 1;
      const swing=Math.sin(Math.PI*launch);
      sheet.position.set(side*lerp(4.8,.472,launch),1.584+2.44*up-2.63*attach+3.48*retract,.413+.83*up);
      sheet.rotation.z = side*.13*swing;
      sheet.scale.set(1,Math.max(.001,(.828+.484*launch)*(1-attach)),1-.999*smooth(.63,1,attach));
      // Feed under the clamp, over the folded arms, then in towards the
      // narrower waist. Keep the top edge pinned to the travelling bar.
      const wrap=smooth(.37,.46,pass);
      if(sheet.visible && (wrap || wing.wrapped)) {
        const pos=sheet.geometry.attributes.position;
        for(let i=0;i<pos.count;i++) {
          const v=-rest.getY(i), y=sheet.position.y-v*sheet.scale.y;
          const face=.32+.32*smooth(1.74,2.36,y)+.552*smooth(2.68,3.09,y)-.72*smooth(3.47,3.92,y);
          pos.setZ(i,lerp(rest.getZ(i),face-sheet.position.z,wrap*smooth(0,.36,v)));
        }
        pos.needsUpdate=true;
        sheet.geometry.computeVertexNormals();
        wing.wrapped=wrap;
      }
      bar.position.copy(sheet.position);
      lift.position.copy(sheet.position);
      lift.scale.y=5.01-lift.position.y;
      const lower = smooth(.53,.895,gild);
      drape.visible = lower > 0;
      drape.rotation.y = facing+side*.068*flap;
      drape.rotation.z = side*(.063*flap+.094*billow);
      // Pull sideways first. Gather the folds on the brass pegs only
      // once they clear the projecting arms and square shoulders.
      drape.position.set(side*(1.49*part+.092*flap),4.961+.131*billow,.178*billow+.072*flap);
      drape.scale.set(side*(1-.78*part), Math.max(.001,lower)*(1-.16*part), 1-.72*smooth(.43,1,part));
    }
    // compileStaticWorld keeps world transforms live under this branch.
    // Recompose the local pivots only while something is moving.
    for (const pivot of live.children) if(pivot.visible) pivot.updateMatrix();
    previous = mask;
    lastCut = progress;
    settled = !moving;
  }
  update(0,0,0,0);
  previous = -1;
  group.userData.workUpdate = update;
  return group;
}
