import * as T from "three";
import { smooth } from "../../engine/lib/math/scalar.js";
import { PAIL, CAST } from "../../content/anim/fishing.js";
import { poseTrack } from "./chibi-procedural.js";
import { fishingLine } from "./fishing-line.js";
import { fishingKit } from "./fishing-kit.js";

// Seconds, pitch of the handle, flex at the tip, spine, chin, stretch,
// lift and forward travel of the two-hand grip. Keep the tip trailing the
// wrists until release, then let the weight on the line bend it back.
const cast = poseTrack([
  [-.51,.12, .01, .12, .02,.97, -.06,.01],
  [-.31,.37, .12,-.07, .04,1.03,.02,0],
  [   0,.47, .28, .07, .01,1,0,0],
  [ .14,.88, .29,-.08,-.08,.97,.059,-.08],
  [ .26,1.36,.13,-.23,-.13,.91,.12,-.14],
  [ .31,1.21,-.24,-.19,-.12,.98,.14,-.07],
  [ .39,.43,-.88,.23,-.11,1.14,.086,.117],
  [ .49,.12,.43,.36,-.14,.92,-.017,.126],
  [ .62,.35,.62,.24,-.12,1.04,-.02,.089],
  [ .79,.48,.18,.08, .03,1,.01,.022],
  [1.02,.41,.28,.062,.061,1,0,0],
]);
const hook = poseTrack([
  [0,.25,.48,.23,.07,.953,-.067,.056],
  [.078,.14,.41,.37,.013,.84,-.113,.112],
  [.168,1.03,1.6,-.21,-.22,1.19,.133,-.06],
  [.25,1.24,1.4,-.31,.06,1.04,.091,-.104],
  [.34,.78,1.36,.04,.09,.88,.018,.008],
  [.451,.61,1.18,.23,.04,.9,-.04,.08],
  [.55,1.27,.96,-.32,-.15,1.18,.154,-.085],
  [.66,1.29,-.19,-.26,-.04,.93,.1,-.073],
  [.786,.84,.38,-.09,-.04,.99,.015,-.052],
  [.934,.61,.43,.14,.01,1.05,0,.024],
  [1.05,1.00,.28,-.135,-.065,.9,.074,-.018],
  [1.207,.92,.17,-.06,-.081,1.035,.082,-.02],
  [1.52,.89,.24,0,-.074,1,.071,-.01],
  [2.39,.815,.28,.055,-.112,1,.033,-.003],
  [2.58,.64,.39,.16,-.03,.9,-.009,.04],
  [2.72,1.02,.14,-.145,-.09,1.11,.086,-.055],
  [3.02,.61,.13,.04,.09,.96,0,.024],
  [CAST.recast,.47,.28,.07,.01,1,0,0],
]);
const miss = poseTrack([
  [0,.41,.28,.06,.06,1,0,0],[.14,1.11,1,-.1,-.16,1.1,.09,-.07],
  [.28,.94,-.09,-.16,.11,.99,.062,-.04],[.54,.21,.32,.21,.26,.9,-.07,.07],
  [CAST.retry,.47,.28,.07,.01,1,0,0],
]);
const sit = poseTrack([
  [0,0,0,1,0],[.155,0,-.09,.81,.24],[.286,.21,.196,1.17,-.15],[.424,.55,.23,1.04,-.235],
  [.557,.947,.083,1.07,-.05],[.64,1,-.036,.83,.18],[.77,1,.023,1.076,-.082],[1,1,0,1,0],
]);
const pulse = (t,a,b,c) => smooth(a,b,t)*(1-smooth(b,c,t));
function setDown(node,t,x,z,floor) {
  const enter=smooth(0,.17,t);
  node.visible = t>0;
  node.position.set(x*enter,floor+.58*(1-enter)+.073*pulse(t,.17,.225,.32),z*enter);
  node.rotation.z = .43*(1-enter) - .14*pulse(t,.17,.21,.33);
  node.scale.setScalar(.19+.81*enter);
}
export function createFishingView(root, floor) {
  const group = new T.Group(), parts = fishingKit(group), line = fishingLine(group,parts);
  group.name = "Fishing";
  group.visible = false;
  root.add(group);
  const { back,front,seat,pail,box,lid,handle,rod,note } = parts;
  const anchor = new T.Vector3(), facing = new T.Quaternion();
  let fold = 0, axleY = 0;
  const pole = new T.Group();
  group.add(pole);
  const grip = { gun:pole, grips:[[0,0,.09],[0,0,-.071]], angling:true, reach:0 };
  const motion = { handwheel:grip };
  const base = new T.Vector3();
  function surface(x,z) {
    if (!floor) return 0;
    base.set(x,0,z).applyQuaternion(root.quaternion).add(root.position);
    return Math.max(-.35, Math.min(.35, (floor(base.x,base.z) ?? base.y)-base.y));
  }
  function pose(f) {
    if (fold) {
      fold = 0;
      group.position.set(0,0,0);
      group.quaternion.identity();
      group.scale.setScalar(1);
    }
    group.visible = true;
    anchor.copy(root.position);
    facing.copy(root.quaternion);
    const t = f.age, u = f.cast, reel = f.pull<0 ? -1 : u-f.pull;
    const seatY = surface(0,-.157), load = pulse(t,.554,.642,.74);
    axleY = seatY+.151;
    const open = smooth(.045,.264,t)+.052*pulse(t,.245,.292,.368);
    const y = seatY+.151+.46*(1-open)-.016*load, z = -.157-.433*(1-open);
    back.rotation.x = -.89*open;
    front.rotation.x = -back.rotation.x;
    back.position.set(0,y,z);
    front.position.copy(back.position);
    seat.position.set(0,y+.24*Math.cos(.89*open),z);
    const unfold = smooth(.025,.162,t);
    back.scale.setScalar(unfold);
    front.scale.setScalar(unfold);
    seat.scale.set(unfold,unfold,unfold*Math.max(.03,Math.sin(.89*open)*1.27));
    seat.visible = front.visible = back.visible = t>.025;
    setDown(pail,t-.183,PAIL.x,PAIL.z,surface(PAIL.x,PAIL.z));
    setDown(box,t-.305,.651,.483,surface(.651,.483));
    lid.rotation.z = 2.09*smooth(.428,.64,t)-.183*pulse(t,.573,.708,.806);
    handle.rotation.x = -2.19*smooth(.362,.581,t)+.18*pulse(t,.55,.633,.716);
    const plunk = reel-CAST.toss-.367;
    if (f.caught && plunk>0) {
      const wobble = Math.sin(plunk*30) * Math.exp(-plunk*8);
      pail.rotation.z += wobble*.19;
      handle.rotation.x += wobble*.48;
    }
    const water = f.level-root.position.y;
    const waiting = smooth(.83,1.2,u)*(1-smooth(f.bite-.04,f.bite+.09,u));
    const bite = reel<0 ? smooth(f.bite,f.bite+.109,u) : 0;
    const [pitch,bend,lean,nod,stretch,dy,dz] = reel<0 ? cast.evaluate(u) : (f.caught?hook:miss).evaluate(reel);
    const [seated,hop,squash,bow] = sit.evaluate(t);
    const breath = Math.sin(t*3.1), pull = f.caught? pulse(reel,.01,.19,.576) : 0;
    const present = f.caught ? pulse(reel,.745,1.18,2.82) : 0;
    const hum = pulse(u,.94,1.46,2.17)*waiting;
    note.visible = hum>.01;
    if (note.visible) {
      note.position.set(.157,1.023+.31*(u-.91),.584+.154*(u-.91));
      note.rotation.set(0,1.32,-.41+.22*breath);
      note.scale.setScalar(Math.sqrt(hum));
    }
    grip.seated = seated;
    grip.hop = hop+seated*seatY;
    grip.kick = .051*Math.sin(t*6.4) + pull*.139;
    grip.reach = smooth(.472,.798,t);
    grip.clench = grip.reach;
    grip.stretch = squash*stretch - .059*bite;
    grip.lean = bow+lean*grip.reach+.039*breath+.153*bite;
    grip.nod = nod+.046*Math.sin(t*3.1-.74)-.07*waiting;
    grip.turn = present*.69 + (.44+.038*breath)*waiting;
    grip.bend = bend;
    motion.shut = Math.max(waiting,load,pull);
    motion.joy = Math.max(.54*waiting,present);
    // Angle the casting arc outside the hair. Tilting the paired sockets,
    // rather than sliding either hand along the pole, keeps the wrists together.
    const sweep = pulse(u,-.216,.287,.509)+pull;
    const lift = smooth(.55,1.22,pitch);
    pole.rotation.set(-pitch+.17*lift+.18*bite, -.055-.174*present, .49*lift, "YZX");
    pole.position.set(-.013-sweep*.092,.608+grip.hop+dy*.74+.013*breath-.055*bite,.216+dz*.57+.043*bite);
    pole.updateWorldMatrix(true,false,true);
    rod.position.copy(pole.position);
    rod.quaternion.copy(pole.quaternion);
    rod.visible = t>.56;
    rod.scale.setScalar(smooth(.551,.74,t));
    line(f,water,grip);
    return motion;
  }
  // Release control at once. Leave the hinge on the old footprint while
  // the seat folds, even if the player changes direction during the snap.
  function putAway(dt,immediate) {
    const t=fold+=dt;
    if (immediate || t>=.269) {
      group.visible=false;
      return;
    }
    if (!t) return;
    const close=smooth(.021,.15,t), pack=smooth(.089,.269,t);
    group.quaternion.copy(root.quaternion).invert();
    group.position.copy(anchor).sub(root.position).applyQuaternion(group.quaternion);
    group.quaternion.multiply(facing);
    group.position.y+=.62*pack+.081*pulse(t,0,.11,.22);
    group.scale.setScalar(1-pack);
    front.rotation.x=.89*(1-close);
    back.rotation.x=-front.rotation.x;
    back.position.y=front.position.y=axleY+.091*close;
    seat.scale.z=Math.max(.03,1-close);
    seat.position.y=front.position.y+.24*Math.cos(front.rotation.x);
    lid.rotation.z=2.09*(1-close);
    note.visible=false;
  }
  function dispose() {
    group.removeFromParent();
    group.traverse(o=>{
      if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
      if (o.material && !o.material.userData.shared) o.material.dispose();
      if (o.isInstancedMesh) o.dispose();
    });
  }
  return { group, pose, putAway, dispose };
}
