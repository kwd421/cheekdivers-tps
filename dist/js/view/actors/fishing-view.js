import * as T from "three";
import { smooth, lerp } from "../../engine/lib/math/scalar.js";
import { PAIL, CAST, FIGHT, RUN } from "../../content/anim/fishing.js";
import { poseTrack } from "./chibi-procedural.js";
import { fishingLine } from "./fishing-line.js";
import { fishingKit } from "./fishing-kit.js";

// Seconds, pitch of the handle, flex at the tip, spine, chin, stretch,
// lift and forward travel of the two-hand grip. Keep the tip trailing the
// wrists until release, then let the weight on the line bend it back.
const cast = poseTrack([
  [-.51,.07, .02, .12, .02,.97, -.06,.01],
  [-.31,.33, .18,-.06, .05,1.03,.02,0],
  [   0,.47, .28, .07, .01,1,0,0],
  [ .09,.58, .41, .15,-.07,.94,-.034,.03],
  [ .22,1.32,.52,-.24,-.14,.95,.11,-.155],
  [ .28,1.45,.12,-.31,-.19,.89,.13,-.15],
  [ .32,1.28,-.36,-.21,-.18,1,.14,-.08],
  [ .38,.37,-.97,.26,-.07,1.145,.072,.109],
  [ .455,.075,.37,.45,.075,.86,-.062,.147],
  [ .54,.145,.82,.39,.081,.916,-.042,.139],
  [ .677,.495,.32,.135,-.02,1.08,.038,.047],
  [ .83,.47,.19,.059,.018,.987,.023,.027],
  [1.08,.41,.29,.071,.051,1,0,0],
]);
// Rock back on the chair. Look up at the catch, turn to show it off,
// then roll it over the near shoulder and follow it into the bucket.
const hook = poseTrack([
  [0,.23,.48,.265,.01,.948,-.069,.072],
  [.089,.092,.63,.45,.047,.806,-.12,.116],
  [.173,1.18,1.75,-.27,-.24,1.21,.14,-.074],
  [.266,1.315,1.36,-.4,.04,1.025,.103,-.116],
  [.348,.84,1.47,.02,.12,.9,.019,.009],
  [.461,.51,1.23,.302,.096,.849,-.063,.099],
  [.557,1.337,1.02,-.42,-.108,1.23,.17,-.098],
  [.638,1.44,-.24,-.37,-.15,.986,.141,-.103],
  [.754,.96,.33,-.16,-.03,.946,.032,-.069],
  [.875,.61,.45,.12,-.07,1.025,.008,.005],
  [1.04,.86,.41,.22,-.14,.88,.023,.051],
  [1.222,1.075,.16,-.185,.05,1.124,.133,-.004],
  [1.41,.968,.289,-.145,.014,.976,.096,.015],
  [1.68,.924,.24,-.097,-.062,1,.086,.005],
  [2.13,.84,.28,.058,-.096,1,.041,.007],
  [2.39,.8,.26,.134,-.145,.98,.027,.032],
  [2.58,.621,.42,.24,-.1,.872,-.022,.048],
  [2.72,1.13,.09,-.187,-.1,1.14,.095,-.069],
  [2.912,.75,.18,.06,-.187,.95,.02,.029],
  [3.064,.525,.32,.16,-.196,.94,-.017,.047],
  [CAST.recast,.47,.28,.07,.01,1,0,0],
]);
const miss = poseTrack([
  [0,.34,.38,.146,.006,.966,-.03,.02],[.074,.23,.51,.269,.03,.86,-.08,.06],
  [.149,1.27,.94,-.25,-.16,1.149,.118,-.102],[.231,1.51,-.43,-.37,-.135,1.025,.121,-.136],
  [.398,.91,.37,-.095,-.171,1,.05,-.054],[.527,.856,.22,-.032,-.08,1,.025,-.026],
  [.727,.14,.41,.373,-.3,.856,-.099,.113],[.858,.213,.187,.302,-.244,.964,-.061,.09],
  [1.075,.219,.315,.297,-.21,.97,-.06,.074],[CAST.retry,.47,.28,.07,.01,1,0,0],
]);
const sit = poseTrack([
  [0,0,0,1,0],[.158,0,-.134,.773,.32],[.236,.076,.126,1.19,-.07],
  [.364,.42,.288,1.049,-.284],[.469,.71,.206,.99,-.229],
  [.569,.968,.066,1.103,-.035],[.641,1,-.047,.801,.259],[.753,1,.049,1.104,-.078],
  [.896,1,-.006,.978,.039],[1.05,1,0,1,0],
]);
// Tip the head after the shoulders change side. Linger at each end of
// the phrase and give the second foot a short, lazy answer.
const humming = poseTrack([
  [0,0,0,0,0,0],[.32,.066,.037,.045,.016,0],[.634,.111,.217,.143,.124,.018],
  [.864,.084,.249,.177,.069,.04],[1.22,-.074,-.06,.06,-.045,.013],
  [1.49,-.114,-.232,.124,-.091,.004],[1.79,-.092,-.236,.158,-.032,.025],
  [2.043,-.021,-.146,.08,.028,.001],[2.32,.025,-.008,-.036,.008,-.008],
  [2.53,0,0,0,0,0],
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
  let fold = 0, axleY = 0, seatedAtEnd = false;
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
    seatedAtEnd = f.age > .57;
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
    const place = PAIL.layouts[f.kit ?? 0];
    setDown(pail,t-.183,place.x,place.z,surface(place.x,place.z));
    setDown(box,t-.305,place.boxX,place.boxZ,surface(place.boxX,place.boxZ));
    lid.rotation.z = 2.09*smooth(.428,.64,t)-.183*pulse(t,.573,.708,.806);
    handle.rotation.x = -2.19*smooth(.362,.581,t)+.18*pulse(t,.55,.633,.716);
    const plunk = reel-CAST.toss-.367;
    if (f.caught && plunk>0) {
      const wobble = Math.sin(plunk*30) * Math.exp(-plunk*8);
      pail.rotation.z += wobble*.19;
      handle.rotation.x += wobble*.48;
    }
    const water = f.level-root.position.y;
    const first = f.bite-f.nips*CAST.nibble;
    const since = u-first, nudge = Math.max(0,since)%CAST.nibble;
    const waiting = smooth(.88,1.28,u)*(1-smooth(first-.08,first+.26,u));
    const peck = since>=0 && u<f.bite ? pulse(nudge,0,.125,.383) : 0;
    const listening = smooth(0,.21,since)*(1-smooth(f.bite,f.bite+.13,u));
    const bite = smooth(f.bite,f.bite+.13,u)*(1-smooth(0,.1,Math.max(reel,f.hook>=0 ? u-f.hook : -1)));
    const fight = FIGHT[f.kind], hooked = f.hook>=0 && fight.wind>0;
    const age = hooked ? u-f.hook : -1;
    const brace = smooth(.206,.374,age)*(1-smooth(0,.245,reel));
    let loadLine=0, sprint=0, surge=-1, warn=0;
    for (let i=0; hooked && i<fight.runs.length; i++) {
      const a = age-fight.runs[i];
      if (a < -RUN.warn || a >= RUN.pull+.28) continue;
      surge = a;
      warn = smooth(-RUN.warn,-.03,a)*(1-smooth(RUN.pull-.1,RUN.pull+.036,a));
      loadLine = smooth(-.074,.117,a)*(1-smooth(RUN.pull-.19,RUN.pull+.235,a));
      sprint = (i ? -1 : 1)*loadLine;
    }
    const crank = f.wound*(Math.PI*2/RUN.turn), winding = f.wind*brace;
    parts.winch.rotation.x = crank;
    const offhand = grip.grips[0];
    offhand[0] = .111*brace;
    offhand[1] = (-.096+.052*Math.cos(crank))*brace;
    offhand[2] = lerp(.09,.038+.052*Math.sin(crank),brace);
    const tug = loadLine*brace;
    const heave = tug*(1+.13*Math.sin(age*23));
    const shot = hooked && reel<0 ? Math.min(age,.348) : reel;
    const [pitch,bend,lean,nod,stretch,dy,dz] = shot<0 ? cast.evaluate(u) :
      (f.caught || reel<0 ? hook : miss).evaluate(shot);
    const [seated,hop,squash,bow] = sit.evaluate(t);
    const phrase = Math.max(0,u-.91)%2.53;
    const [sway,tilt,chin,foot,rise] = humming.evaluate(phrase);
    const breath = Math.sin(t*2.53), pull = pulse(shot,.01,.19,.416);
    const present = f.caught ? smooth(.915,1.258,reel)*(1-smooth(2.04,2.586,reel)) : 0;
    const pailLook = f.caught ? pulse(reel,2.4,2.96,CAST.recast) : 0;
    const failed = !f.caught ? pulse(reel,.523,.752,CAST.retry) : 0;
    const yank = f.caught ? pulse(reel,.39,.55,.78) : 0;
    const effort = pulse(shot,.03,.102,.238);
    const hum = Math.max(pulse(phrase,.087,.45,1.249),pulse(phrase,1.27,1.62,2.42))*waiting;
    note.visible = hum>.01;
    if (note.visible) {
      const drift = phrase>1.26 ? phrase-1.26 : phrase;
      note.position.set(.224+.119*drift,1.108+.348*drift,.523+.142*drift+.035*Math.sin(drift*8));
      note.rotation.set(.1,1.254,-.28+.265*Math.sin(5.3*drift));
      note.scale.setScalar(Math.sqrt(hum)*1.1);
    }
    grip.seated = seated;
    grip.lap = (seatY+.133)*seated;
    grip.hop = hop+seated*seatY;
    grip.kick = foot*waiting + .061*peck + .122*pull + .21*yank - .135*tug + .146*present - .067*pailLook;
    grip.reach = smooth(.442,.739,t);
    grip.clench = grip.reach;
    grip.stretch = squash*lerp(stretch,1-.109*heave+.046*winding,brace)-.083*bite+.034*peck;
    grip.lean = bow+lerp(lean,-.19+.492*heave-.049*winding*Math.sin(crank),brace)*grip.reach
      +.026*breath+.185*bite-.133*waiting+.088*listening+.095*peck;
    grip.nod = lerp(nod,-.12+.185*tug,brace)+.033*Math.sin(t*2.53-.74)+chin*waiting-.111*listening+.103*peck;
    grip.turn = .82*present+.96*pailLook+(.614+.58*sway)*waiting+.198*listening+.2*failed-.17*sprint*brace;
    grip.bend = lerp(bend,.827+.565*heave+.069*winding*Math.cos(crank),brace);
    grip.run = surge;
    grip.strain = sprint*brace;
    grip.warning = warn*brace;
    motion.swayLean = sway*waiting+.105*present-.159*sprint*brace-.111*failed;
    motion.swayTilt = tilt*waiting-.14*present+.19*pailLook-.123*failed+.124*peck+.16*sprint*brace;
    motion.shut = Math.max(waiting,load,effort,.81*yank,failed,pulse(reel,1.135,1.46,1.97)*present, .83*tug);
    motion.joy = Math.max(.31*waiting+.26*hum,present,.28*pailLook);
    motion.gasp = Math.max(bite,.59*pull,.68*heave,.9*yank,.67*pulse(reel,.12,.282,.613)*Number(!f.caught));
    // One shared transform for the pole and both grips. Counter the
    // fish sideways, then aim the loose end towards the pail.
    const angle = lerp(pitch,.956-.396*heave+.111*winding*Math.cos(crank),brace);
    const sweep = pulse(u,-.216,.287,.509)+pull+yank;
    const lift = smooth(.55,1.22,angle);
    pole.rotation.set(-angle+.17*lift+.18*bite-.94*rise*waiting+.089*peck,
      -.055+.23*present+.46*pailLook-.21*grip.strain, .49*lift+.123*grip.strain, "YZX");
    pole.position.set(-.013-sweep*.095-.077*sway*waiting+.089*pailLook,
      .608+grip.hop+lerp(dy*.74,.089-.136*heave+.023*winding*Math.cos(crank),brace)+.013*breath+rise*waiting-.05*bite,
      .216+lerp(dz*.57,-.037+.094*heave+.019*winding*Math.sin(crank),brace)+.043*bite);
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
    if (immediate || t>=.36) {
      group.visible=false;
      return;
    }
    if (!t) return;
    const close=smooth(.105,.236,t), pack=smooth(.17,.36,t);
    group.quaternion.copy(root.quaternion).invert();
    group.position.copy(anchor).sub(root.position).applyQuaternion(group.quaternion);
    group.quaternion.multiply(facing);
    group.position.y+=.62*pack+.081*pulse(t,.1,.191,.287);
    group.scale.setScalar(1-pack);
    front.rotation.x=.89*(1-close);
    back.rotation.x=-front.rotation.x;
    back.position.y=front.position.y=axleY+.091*close;
    seat.scale.z=Math.max(.03,1-close);
    seat.position.y=front.position.y+.24*Math.cos(front.rotation.x);
    lid.rotation.z=2.09*(1-close);
    note.visible=false;
  }
  // A voluntary stop borrows the last grip for the push off the seat.
  // A new action can take the hands back even on the first frame.
  function rise(interrupted) {
    if (interrupted) seatedAtEnd = false;
    if (!seatedAtEnd || !group.visible) return;
    const t = fold, up = smooth(.083,.196,t), push = pulse(t,0,.085,.195);
    const spring = pulse(t,.109,.194,.291), land = pulse(t,.215,.275,.356);
    grip.seated = 1-up;
    grip.hop = (axleY-.151)*(1-up)-.045*push+.088*spring-.04*land;
    grip.lap = (axleY-.018)*(1-up);
    grip.reach = grip.clench = 1-smooth(.087,.259,t);
    grip.kick = -.092*push;
    grip.stretch = 1-.139*push+.142*spring-.082*land;
    grip.lean = .35*push-.122*spring+.099*land;
    grip.nod = -.146*push+.093*spring-.06*land;
    grip.turn = motion.swayLean = motion.swayTilt = motion.gasp = 0;
    motion.shut = push;
    motion.joy = .36*spring;
    pole.updateWorldMatrix(true,false,true);
    return motion;
  }
  function dispose() {
    group.removeFromParent();
    group.traverse(o=>{
      if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
      if (o.material && !o.material.userData.shared) o.material.dispose();
      if (o.isInstancedMesh) o.dispose();
    });
  }
  return { group, pose, putAway, rise, dispose };
}
