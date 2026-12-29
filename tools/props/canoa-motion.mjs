// Bake screen landmarks to the player skeleton once. The runtime only reads
// local GLB transforms. Unobserved depth and joint twist are estimates.
import * as T from "three";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { metres, step, sat } from "./canoa-surface.mjs";
import { Idle, Fire, Burst, Dead, Look, Single, Salute } from "./canoa-tracks.mjs";
import { Finish } from "./canoa-finish.mjs";

const { hypot, max, min, sqrt } = Math, deg = Math.PI/180;
const V = (x,y,z) => new T.Vector3(x,y,z);
const turn = (x,y,z) => new T.Quaternion().setFromEuler(new T.Euler(x,y,z,"YXZ"));
const aim = (a,b) => new T.Quaternion().setFromUnitVectors(a.normalize(),b.normalize());
const bound = (x,r) => min(r,max(-r,x));
const rest = b => b.getWorldQuaternion(new T.Quaternion());

// Turn about model axes, then express in the player's local bind basis.
// In particular both hips and wrists have non-identity rest rotations.
function frame(rig) {
  const keys = new Map();
  const rotate = (name,q) => {
    const b = rig.getBoneByName(name);
    keys.set(name+".quaternion",rest(b.parent).invert().multiply(q).multiply(rest(b)));
  };
  const move = (name,x,y,z) => keys.set(name+".position",
    rig.getBoneByName(name).position.clone().addScaledVector(V(x,y,z),metres));
  function eyes(r,l,x,y) {
    for (const side of ["_R","_L"]) {
      const shut = (side==="_R"?r:l)/100;
      move("LidUpper"+side,0,-28*shut,4*shut);
      move("LidLower"+side,0,7*shut,-1.8*shut);
      rotate("Iris"+side,turn(bound(y*.011,.048),bound(x*.015,.078),0));
    }
  }
  return {keys,rotate,move,eyes};
}

// Solve the captured dip with both soles planted. The player knees
// already bend a little in the bind pose, so include that offset.
function planted(rig,rotate,side,x,y) {
  const at = n => rig.getBoneByName(n+side).getWorldPosition(new T.Vector3());
  const a = at("Calf").sub(at("Thigh")), b = at("Foot").sub(at("Calf"));
  const target = V(x,-y,b.z+a.z);
  const dot = a.y*b.y+a.z*b.z, cross = a.z*b.y-a.y*b.z;
  const d = (target.lengthSq()-a.lengthSq()-b.lengthSq())*.5-a.x*b.x;
  const angle = max(0,Math.acos(bound(d/hypot(dot,cross),1))+Math.atan2(cross,dot));
  const knee = turn(angle,0,0);
  const thigh = aim(a.add(b.applyQuaternion(knee)),target);
  rotate("Thigh"+side,thigh);
  rotate("Calf"+side,knee);
  rotate("Foot"+side,thigh.clone().multiply(knee).invert());
}

function bodyFrame(rig,take,i,t) {
  const { keys,rotate,move,eyes } = frame(rig);
  const [x,y,head,lean,rx,ry,lx,ly,lift,tx,ty,blinkR,blinkL,mouth,hx,hy,tuftX,tuftY,
    gazeX,gazeY,badgeX,badgeY,tailX,tailY,erx,ery,elx,ely,crx,cry,clx,cly] = take[i];
  const fall = take===Dead, idle = take===Idle, single = take===Single, shot = !fall && !idle;
  const hop = take === Salute ? take[i][32] : 0;
  const brace = single ? step(32,52,i)*step(106,89,i) : 0;
  const before = fall || take === Single || take === Salute || take === Finish ? take[max(0,i-2)] : i>=2 ? take[i-2] :
    (idle?Idle:take===Fire?Burst:Fire)[take.length-3+i];
  const sit = fall ? step(.68,.94,t) : 0;
  const air = fall ? step(.12,.27,t)*step(.94,.78,t) : 0;
  const dx = x-(idle?285:shot?335:take[0][0]);
  const dip = y+hop-(idle?445:take===Single?465:shot?606:570);
  const hips = turn(0,-.38*sit,0);
  const chest = turn(.035+.17*sit,-.09,-1.12*lean*deg);
  const nod = turn(-.065+bound((hy+126)*(fall?.01:.017),.18)-.11*sit,
    -.09+bound((hx+16)*(idle?.014:.009),.15),(lean*1.12-head)*deg);
  const part = (q,f) => new T.Quaternion().slerp(q,f);
  rotate("Hips",hips);
  move("Hips",dx*(fall?1.55:1.84),0,-sit*22);
  rotate("Spine",part(chest,.24));
  rotate("Spine1",part(chest,.32));
  rotate("Chest",part(chest,.44));
  rotate("Neck",part(nod,.33));
  rotate("Head",part(nod,.67));
  const trunk = hips.clone().multiply(chest);
  const tilt = bound((head-before[2])*deg,.12);
  rotate("Hat",turn(bound((badgeY+88)*.006,.045),bound((badgeX-51)*.006,.045),tilt*.75));
  for (const k of [-1,1]) {
    const side = k<0 ? "_R" : "_L";
    // On recoil the free hand comes out sideways, with the fingers
    // following the cuff. It turns inward while passing the front of the coat.
    const gather = single && k > 0 ? step(59,76,i)*step(97,89,i) : 0;
    const release = single && k > 0 ? step(86,95,i)*step(111,98,i) : 0;
    // Clip 6's raised left hand should clear the round cheek and stop at
    // the hat brim. The other arm is hanging beside, not through, the hip.
    const finish = take === Finish ? step(51,67,i)*step(121,108,i) : 0;
    const salute = k > 0 ? finish : 0;
    const u = k<0 ? rx : lx, v = k<0 ? ry : ly;
    const ex = k<0 ? erx : elx, ey = k<0 ? ery : ely;
    // Let the weight of the cuffs trail the elbow through each reversal.
    const cx = idle ? before[k<0?28:30] : k<0 ? crx : clx;
    const cy = idle ? before[k<0?29:31] : k<0 ? cry : cly;
    const span = max(1,hypot(u,v)), reach = sat(span/90);
    // Project the hand in front of the chin and belt when it crosses
    // the silhouette. Reach from the shoulder, never extend the forearm.
    const high = step(-5,-54,v), across = step(30,-8,u*k);
    const low = step(36,69,v);
    const protract = idle ? .06+.2*low : fall ? .52 : .85*across+(.48-.28*across)*high;
    const depth = idle ? 13+17*(1-reach)+18*low : fall ? 88+26*across
      : 26+30*(1-reach)+.28*max(0,-u*k)+high*31+across*(44-8*low);
    const wide = idle ? 21*low : fall ? 24 : high*(1-across)*32;
    const shoulder = turn(0,-k*protract,k*.13*step(25,-60,v) + .45*salute);
    rotate("Shoulder"+side,shoulder);
    // The signed offset from the shoulder-to-glove line reverses on
    // the return stroke. Roll the upper arm to place the elbow on that
    // side while always flexing the hinge in its anatomical direction.
    const arm = V(k*98,-155,0).normalize(), dir = V(u+k*wide,-v-(fall?12:0),depth).normalize();
    // Both gloves gather at the tube, then the near one pulls in and
    // sweeps out. Solve the measured screen reach in the mount's frame
    // before the elbow pole. The free hand must pass in front of the cuff.
    if (single) {
      const z = sqrt(max((k > 0 ? 38 : 24)**2, 88**2-span**2));
      const target = V(u + 15*release,-v,z - 20*release).applyAxisAngle(V(0,1,0),.28).normalize();
      dir.lerp(target,brace).normalize();
    }
    if (finish) dir.lerp(k > 0 ? V(.48,.82,.40) : V(-.34,-.89,.32),.9*finish).normalize();
    const axis = arm.clone().cross(V(0,0,1)).normalize();
    const swing = aim(arm,dir);
    const offset = (v*ex-u*ey)/span;
    const curve = fall ? 0 : offset*(idle?1.10:.82);
    const back = idle ? 9.75 : 9.4+6*(1-reach)-(shot?across*low*5:0);
    const bend = min(.87, max(.13,2*Math.asin(min(.49,hypot(curve,back)/39))-.135));
    const sideAxis = V(-dir.y,dir.x,0).normalize();
    const pole = dir.clone().cross(sideAxis).multiplyScalar(back).addScaledVector(sideAxis,-curve);
    const normal = dir.clone().cross(pole).normalize();
    const initial = axis.clone().applyQuaternion(swing);
    // During the tumble the glove passes almost exactly over the
    // shoulder. Its 2D direction flips there, so fade to neutral twist.
    const projected = step(5,42,span);
    // A glove crossing over its shoulder passes the pole's antipode.
    // Let twist tend to neutral there rather than snapping from +pi to -pi.
    const twist = Math.atan2(initial.clone().cross(normal).dot(dir),initial.dot(normal));
    const roll = projected*bound(twist,idle?1.25:.78)*step(Math.PI,1.58,Math.abs(twist));
    swing.multiply(new T.Quaternion().setFromAxisAngle(arm,roll));
    const elbow = new T.Quaternion().setFromAxisAngle(axis,bend);
    swing.multiply(part(elbow,-.52));
    rotate("UpperArm"+side,trunk.clone().multiply(shoulder).invert().multiply(swing));
    rotate("Forearm"+side,elbow);
    const fore = swing.clone().multiply(elbow);
    const tip = arm.clone().applyQuaternion(fore);
    const follow = projected*bound(Math.atan2(-cy*tip.x-cx*tip.y,cx*tip.x-cy*tip.y),.41);
    const lag = bound((v-before[k<0?5:7])*.009,.14);
    const wrist = new T.Quaternion().setFromAxisAngle(arm,bound(-k*.76-.54*roll+.51*gather,1.17));
    fore.invert();
    if (single) {
      // The cuff turns before the arm on the upstroke. Match that angle
      // in the view of the take without bending the wrist past 36 degrees.
      const spread = k < 0 ? brace : step(38,54,i)*step(114,98,i);
      const across = V(cx+.28*release,-cy-.31*gather,.16).applyAxisAngle(V(0,1,0),.28).applyQuaternion(fore);
      const turn = aim(arm,across);
      wrist.premultiply(new T.Quaternion().rotateTowards(turn,.63*spread));
    } else {
      wrist.premultiply(new T.Quaternion().setFromAxisAngle(V(0,0,1).applyQuaternion(fore),
        follow*.84+(idle?k*lag*.75:-.5*salute)));
    }
    rotate("Hand"+side,wrist);
    const fist = shot && !single;
    for (const finger of ["Index","Middle","Ring"]) {
      const fan = finger==="Index"?1:finger==="Ring"?-1:0;
      const curl = (fist?.92:.14)+.19*air+lag*.62-fan*.052-.52*salute;
      rotate(finger+"1"+side,turn(fist?0:-fan*.235,0,-k*curl));
      rotate(finger+"2"+side,turn(0,0,-k*curl*1.08));
      rotate(finger+"3"+side,turn(0,0,-k*curl*.58));
    }
    rotate("Thumb1"+side,turn(fist?.57:-.09,k*(fist?.42:-.08),0));
    if (fall) {
      const knee = min(1.1,sqrt(.016*max(0,dip)+.021*max(0,k*lift))+.38*air);
      const stance = k*(.18-.1*sit);
      rotate("Thigh"+side,turn(-knee*(1-sit)-1.63*sit,0,stance));
      rotate("Calf"+side,turn(2*knee*(1-sit)+.73*sit,0,0));
      rotate("Foot"+side,turn(-knee*(1-sit)+.19*sit,0,-stance*(1-air)));
    } else {
      const liftKnee = hop > 0 && k > 0 ? step(0,50,hop)*max(0,lift)*.0034 : 0;
      planted(rig,rotate,side,k*.175-dx*1.84*metres,.537-(dip-4)*.00552-liftKnee);
    }
    const sway = bound((35-tuftY)*.016,.34);
    const trail = bound((35-before[17])*.016,.34);
    rotate("Tuft"+side,turn(.84*sway,k*bound((134-tuftX)*.014,.2)+tilt,k*sway*.55));
    rotate("Tuft"+side+"Tip",turn(.57*trail,tilt*1.2,k*.35*trail));
    rotate("Lock"+side,turn(-.22*sway,tilt,k*.16*trail+tilt*.9));
    rotate("Hem"+side,turn(bound((y-before[1])*.008,.14),0,k*.24*trail-lean*deg*.58));
  }
  if (!idle) eyes(blinkR,blinkL,gazeX,gazeY);
  const open = shot ? .42+.35*mouth/100 : mouth/100;
  move("Mouth",0,-13.4*open,-6.3*open);
  move("Teeth",0,0,shot?0:-14);
  // The tail crosses behind the skirt twice. Resolve missing depth
  // along the arc so the tip never folds back through the legs.
  const middle = V(tailX*1.36,-tailY*1.27,-84);
  const end = V(tx*1.78,-143*Math.tanh((ty-17)*.014),0);
  end.z = -sqrt(max(78**2,239**2-end.lengthSq()));
  const tail = aim(V(53,-76,-93),middle.lerp(end.clone().multiplyScalar(.5),.44));
  rotate("Tail",tail);
  const tip = aim(V(104,-4,-72),end.sub(middle.setLength(131)).applyQuaternion(tail.clone().invert()));
  rotate("TailEnd",new T.Quaternion().rotateTowards(tip,1.1));
  return keys;
}

// Solve against the actual soles, including the illustrated seat and bounce.
function constraints(mesh) {
  const body = clone(mesh), rig = body.skeleton, p = mesh.geometry.attributes.position;
  const lower = [], point = new T.Vector3();
  for (let i=0; i<p.count; i++) if (p.getY(i)<.35) lower.push(i);
  return (keys, take, t, row) => {
    const y = row[1];
    for (const [key,value] of keys) {
      const [name,prop] = key.split(".");
      rig.getBoneByName(name)[prop].copy(value);
    }
    body.updateMatrixWorld(true);
    for (const side of ["_R","_L"]) {
      const arm = rig.getBoneByName("Forearm"+side);
      keys.set("Chain"+side+".quaternion",rest(arm).invert());
    }
    let floor = Infinity;
    for (const i of lower) floor = min(floor,body.getVertexPosition(i,point).y);
    const jump = take===Dead ? step(.1,.22,t)*step(1,.83,t)*max(0,570-y)*1.65 : take === Salute ? row[32]*1.84 : 0;
    const bounce = take===Dead ? step(1.04,1.2,t)*step(1.64,1.44,t)*max(0,636-y) : 0;
    keys.get("Hips.position").y += (jump+bounce)*metres-floor;
  };
}

function bake(name,times,sample) {
  const values = new Map();
  times.forEach((t,i) => {
    for (const [key,value] of sample(t,i)) {
      if (!values.has(key)) values.set(key,[]);
      values.get(key).push(...value.toArray());
    }
  });
  const tracks = Array.from(values,([key,data]) => key.endsWith(".quaternion")
    ? new T.QuaternionKeyframeTrack(key,times,data) : new T.VectorKeyframeTrack(key,times,data));
  return new T.AnimationClip(name,times.at(-1),tracks);
}

export function canoaMotion(mesh) {
  const constrain = constraints(mesh);
  const clips = [["Idle",Idle,1.2],["Fire",Fire,2/3],["Burst",Burst,2/3],["Dead",Dead,2],
    ["Single",Single,119/50],["Salute",Salute,83/50],["Finish",Finish,126/50]];
  const result = clips.map(([name,take,seconds]) => {
    const times = take.map((_,i)=>seconds*i/(take.length-1));
    const frames = times.map((t,i) => bodyFrame(mesh.skeleton,take,i,t));
    // The cuff tracker loses depth when a glove passes its own shoulder.
    // Smooth neighbouring arm keys before hanging the cuffs, without filtering
    // the endpoints, finger articulation, landing or facial animation.
    const passes = take === Finish ? 24 : take === Salute ? 18 : take === Single ? 5 : 0;
    for (let n=0; n<passes; n++) {
      for (const key of frames[0].keys()) {
        if (!/^(UpperArm|Shoulder|Hand)_[LR]\./.test(key)) continue;
        const prev = frames[0].get(key).clone(), mid = new T.Quaternion();
        for (let i=1; i<frames.length-1; i++) {
          const q = frames[i].get(key);
          mid.copy(prev).slerp(frames[i+1].get(key),.5);
          prev.copy(q);
          q.slerp(mid,.5);
        }
      }
    }
    return bake(name,times,(t,i)=>{
      constrain(frames[i],take,t,take[i]);
      return frames[i];
    });
  });
  // The left glove crosses her face for the second shot. Reuse the
  // forward reach from the catch as a control pose for the way around.
  const reach = bodyFrame(mesh.skeleton,Dead,7,.14);
  result.push(bake("Reach",[0,.24],()=>[...reach].filter(([name]) =>
    /^(Shoulder|UpperArm|Forearm|Hand)_L\./.test(name))));
  // The slower look spans three body loops. It only owns the lids and irises.
  result.push(bake("Look",Look.map(r=>r[0]),(_,i)=>{
    const { keys,eyes } = frame(mesh.skeleton);
    eyes(...Look[i].slice(1));
    return keys;
  }));
  return result;
}
