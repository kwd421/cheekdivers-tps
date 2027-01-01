import * as T from "three";
import { ParticleEffect } from "../../engine/particles.js";
import { ROCKET_SMOKE, SOIL_CHIPS } from "../fx/grenade-burst.js";
import { smooth, lerp } from "../../engine/lib/math/scalar.js";
import { PAIL, CAST, fishRun, fishRushAge, RUN } from "../../content/anim/fishing.js";
import { poseTrack } from "./chibi-procedural.js";
import { fishingLine } from "./fishing-line.js";
import { fishingKit } from "./fishing-kit.js";

// Seconds, pitch of the handle, flex at the tip, spine, chin, stretch,
// lift and forward travel of the two-hand grip. Keep the tip trailing the
// wrists until release, then let the weight on the line bend it back.
const cast = poseTrack([
  [-.53,.07,.02,.12,.02,.97,-.06,.01],
  [-.31,.33,.18,-.06,.05,1.03,.02,0],
  [0,.47,.28,.07,.01,1,0,0],
  [.105,.27,.29,.23,-.07,.913,-.058,.064],
  [.206,1.41,.67,-.24,-.16,1.09,.14,-.14],
  [.275,1.92,.36,-.355,-.14,1.028,.164,-.205],
  [.339,1.89,-.16,-.31,-.16,.945,.136,-.177],
  [.38,1.41,-.47,-.089,-.17,1.035,.15,-.018],
  [CAST.release,.69,-.79,.267,-.08,1.14,.076,.129],
  [.467,.128,-.2,.444,.108,.895,-.04,.168],
  [.521,.093,.734,.423,.07,.89,-.064,.141],
  [.602,.382,.56,.24,-.086,1.048,.017,.076],
  [.709,.48,.071,.056,.008,1.046,.032,.042],
  [.831,.368,.248,.105,.023,.98,-.007,.023],
  [1.11,.413,.257,.071,.051,1,0,0],
]);
// The line parts under load. Land across the shoulders, then let the
// boots and the seat catch up independently. Rest on the back before
// kicking back into the chair. Angle, hip Y/Z, spine, chin, stretch, kick.
const capsize = poseTrack([
  [0,0,.394,-.116,.25,.015,.901,0],
  [.019,.021,.369,-.124,.156,.14,.862,-.018],
  [.049,.47,.587,-.633,-.29,.19,1.21,.032],
  [.086,.901,.645,-1.317,-.132,.132,1.139,.09],
  [.112,1.196,.498,-1.632,.026,.093,.988,.028],
  [CAST.impact,1.467,.169,-1.818,.19,.065,.774,-.03],
  [.167,1.583,.242,-1.92,.29,.085,.831,-.011],
  [.219,1.931,.567,-2.084,.349,.032,1.094,.092],
  [.282,2.054,.684,-2.146,.224,-.044,1.024,.014],
  [.364,1.99,.647,-2.158,.23,-.018,.957,-.047],
  [.47,2.033,.675,-2.166,.228,-.032,1.018,.016],
  [.613,2.009,.656,-2.167,.232,-.018,1,.024],
  [.754,1.963,.632,-2.166,.269,-.01,.997,-.062],
  [.95,1.786,.366,-2.151,.227,.089,1.063,.125],
  [1.056,1.452,.191,-2.129,.182,.036,.829,-.056],
  [1.144,1.54,.221,-2.116,.247,-.055,1.062,.05],
  [1.236,1.465,.186,-2.112,.28,.031,.971,.028],
  [1.399,1.487,.179,-2.11,.26,-.026,1,-.01],
  [1.719,1.487,.179,-2.11,.26,-.034,1,0],
  [1.838,1.426,.183,-2.11,.359,.09,.961,-.048],
  [1.951,1.332,.218,-2.1,.51,.201,.822,.057],
  [2.029,1.476,.179,-2.072,.399,.094,.84,.028],
  [2.12,.757,.676,-1.527,.219,.139,1.166,-.098],
  [2.231,-.208,.862,-.659,.127,.034,1.015,-.122],
  [2.334,-.111,.46,-.169,.023,-.048,1.083,.075],
  [2.377,.156,.311,-.116,-.095,.051,.804,.109],
  [2.441,-.029,.448,-.114,.063,.1,1.077,-.066],
  [2.512,.018,.387,-.116,.101,.014,.973,.026],
  [CAST.right,0,.394,-.116,.07,.01,1,0],
]);
const rock = poseTrack([
  [0,0,0],[.063,.162,0],[.151,.986,.053],[CAST.seat,1.48,0],
  [.331,1.299,.087],[.468,1.464,0],[.577,1.441,.015],[.967,1.447,0],
  [1.159,1.28,.036],[1.286,.33,.189],[1.398,-.143,0],
  [1.526,.041,0],[1.69,0,0],[2.325,0,0],[2.377,.057,-.034],[2.513,-.013,0],[CAST.right,0,0],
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
  const chair = new T.Group();
  group.add(chair);
  chair.add(back,front,seat);
  const anchor = new T.Vector3(), facing = new T.Quaternion();
  let fold = 0, axleY = 0, seatedAtEnd = false;
  // One puff batch, plus a few clods for the impacts only.
  const dust = new ParticleEffect([{ ...ROCKET_SMOKE, max:36, cone:.62, soften:.08,
    life:[.319,.578], size:[.29,.56], speed:[1.39,3.63], gravity:.086, drag:4.16,
    sizeLife:[[0,.672],[.18,1.59],[.72,1.88],[1,1.44]],
    colorLife:{c:[[0,[1,.91,.72]],[1,[1,1,1]]],a:[[0,.83],[.18,.79],[.48,.433],[1,0]]} },
    { ...SOIL_CHIPS, max:16, recycle:true, speed:[2.88,6.56], cone:.51, bounce:.23,
      size:[.04,.113], life:[.37,.766], gravity:1.54, drag:1.47 }],
    { name:"Fishing puffs" });
  const [puff,chips] = dust.emitters;
  const up = new T.Vector3(0,1,0), ochre = [.876,.756,.586];
  function scatter(z,y,power) {
    for (let side=-1;side<=1;side+=2) {
      base.set(.299*side,y+.117,z);
      puff.burst(6,base,up.set(side,.37,.44).normalize(),y,ochre,power,1.18);
      if (power>1.5) {
        base.z -= .231;
        puff.burst(6,base,up.set(.62*side,.58,-1).normalize(),y,ochre,power*.883,1.34);
      }
      chips.burst(power>1.5 ? 7 : 3,base,up.set(side,1,-.19).normalize(),y,undefined,power*.68);
    }
    up.set(0,1,0);
  }
  dust.stop();
  group.add(dust.group);
  let last = 0, slope = 0, ground = 0;
  const turnRod = new T.Quaternion(), rodDrop = new T.Euler(), across = new T.Vector3(1,0,0);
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
    const slipped = f.hook>=0 && reel>=0 && !f.caught;
    const dt = t-last;
    last = t;
    if (t<=dt || dt<0) {
      ground = surface(0,-2.334);
      slope = Math.max(-.15,Math.min(.31,(surface(0,-2.614)-surface(0,-1.954))/.66));
    }
    if (dt<0 || dt>.64) {
      dust.reset();
      dust.stop();
    } else if (dt>0) {
      if (!dust.done) dust.update(dt);
      if (t>=.088 && t-dt<.088) {
        for (let side=-1;side<=1;side+=2)
          puff.burst(7,base.set(side*.25,seatY+.117,-.154),up.set(side,.64,0).normalize());
        up.set(0,1,0);
      }
      if (t>=.228 && t-dt<.228) puff.burst(9,base.set(place.x,pail.position.y*.29+.079,place.z),up);
      if (t>=.368 && t-dt<.368) puff.burst(9,base.set(place.boxX,box.position.y*.29+.069,place.boxZ),up);
      if (slipped) {
        if (reel>=CAST.impact && reel-dt<CAST.impact) scatter(-2.231,ground,2.44);
        if (reel>=CAST.seat && reel-dt<CAST.seat) scatter(-.476,seatY,.68);
        if (reel>=1.056 && reel-dt<1.056) scatter(-1.833,ground,1.3);
        if (reel>=2.377 && reel-dt<2.377) puff.burst(8,seat.position,up);
      }
    }
    dust.group.visible = !dust.done;
    const first = f.bite-f.nips*f.gap;
    const since = u-first, nudge = Math.max(0,since)%f.gap;
    const departed = f.flee && u>=f.bite;
    const waiting = smooth(f.splash,f.splash+.49,u)*(1-smooth(first-.08,first+.26,u))*(1-smooth(0,.1,reel));
    const peck = since>=0 && u<f.bite && reel<0 ? pulse(nudge,0,.104,.32) : 0;
    const listening = smooth(0,.21,since)*(1-smooth(f.bite,f.bite+(departed?.46:.13),u));
    const bite = f.flee ? 0 : smooth(f.bite,f.bite+.13,u)*(1-smooth(0,.1,Math.max(reel,f.hook>=0 ? u-f.hook : -1)));
    const hooked = f.hook>=0;
    const age = hooked ? u-f.hook : -1;
    const brace = smooth(.101,.257,age)*(1-smooth(0,slipped?.052:.245,reel));
    const runIndex = fishRun(f), surge = fishRushAge(f,runIndex);
    const warn = smooth(-RUN.warn,-.03,surge)*(1-smooth(RUN.pull-.1,RUN.pull+.036,surge));
    const loadLine = smooth(-.074,.117,surge)*(1-smooth(RUN.pull-.19,RUN.pull+.235,surge));
    const side = runIndex===1 ? -f.direction : f.direction;
    const sprint = side*loadLine;
    const crank = f.spin*Math.PI*1.49;
    const pump = u-f.lastTap;
    const winding = (pulse(pump,0,.055,.22)-.21*pulse(pump,.15,.225,.32))*brace;
    parts.winch.rotation.x = crank;
    const offhand = grip.grips[0];
    offhand[0] = .111*brace;
    offhand[1] = (-.096+.052*Math.cos(crank))*brace;
    offhand[2] = lerp(.09,.038+.052*Math.sin(crank),brace);
    const tug = loadLine*brace;
    const heave = tug*(1+.13*Math.sin(age*23));
    const shot = hooked && reel<0 ? Math.min(age,.348) : reel;
    let [pitch,bend,lean,nod,stretch,dy,dz] = shot<0 ? cast.evaluate(u) :
      (f.caught || reel<0 ? hook : miss).evaluate(shot);
    const loose = slipped ? smooth(.02,.073,reel)*(1-smooth(2.197,2.365,reel)) : 0;
    const flat = slipped ? smooth(.067,.144,reel)*(1-smooth(1.957,2.162,reel)) : 0;
    grip.up = slipped ? smooth(.118,.261,reel)*(1-smooth(.796,1.055,reel)) : 0;
    grip.tip = grip.curl = 0;
    grip.free = loose;
    grip.flat = flat;
    grip.flail = flat*(pulse(reel,.131,.216,.362)-.25*pulse(reel,.398,.477,.539)+.51*pulse(reel,1.013,1.089,1.2));
    let kick = 0;
    if (slipped) {
      let tip, h, z;
      [tip,h,z,lean,nod,stretch,kick] = capsize.evaluate(reel);
      tip -= flat*(slope+.368)-.27*grip.up;
      h += flat*(.187-.17*grip.up+.068*pulse(reel,.098,CAST.impact,.249)
        +.088*pulse(reel,.743,.868,.979)+.045*pulse(reel,1.965,2.03,2.11));
      const c = grip.c = Math.cos(tip), s = grip.s = Math.sin(tip);
      const floor = lerp(seatY,ground,smooth(.51,1.835,-z));
      grip.tip = tip;
      grip.dy = floor+h-(seatY+.394)*c+.116*s;
      grip.dz = z+.116*c+(seatY+.394)*s;
      grip.curl = pulse(reel,.045,.117,.191)+pulse(reel,1.737,2.027,2.252);
      const [tilt,lift] = rock.evaluate(reel);
      chair.rotation.x = -tilt;
      chair.position.set(0,seatY*(1-Math.cos(tilt))+.36*Math.sin(tilt)+lift,
        seatY*Math.sin(tilt)-.36*(1-Math.cos(tilt)));
      pitch = .842+.476*pulse(reel,0,.052,.24)-.394*smooth(.19,.59,reel);
      bend = 1.183-1.692*smooth(0,.124,reel)+.78*smooth(.117,.197,reel);
      dy = dz = 0;
    } else {
      chair.position.set(0,0,0);
      chair.rotation.x = 0;
    }
    const [seated,hop,squash,bow] = sit.evaluate(t);
    const phrase = Math.max(0,u-f.splash)%2.53;
    const [sway,tilt,chin,foot,rise] = humming.evaluate(phrase);
    const breath = Math.sin(t*2.53), pull = pulse(shot,.01,.19,.416);
    const present = f.caught ? smooth(.915,1.258,reel)*(1-smooth(2.04,2.586,reel)) : 0;
    const pailLook = f.caught ? pulse(reel,2.4,2.96,CAST.recast) : 0;
    const failed = slipped ? Math.max(pulse(reel,.065,.151,.356),pulse(reel,.961,1.062,1.255),pulse(reel,1.803,2.007,2.283)) : !f.caught ? pulse(reel,.523,.752,CAST.retry) : 0;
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
    grip.lap = lerp(seatY+.133,ground,loose)*seated;
    grip.hop = hop+seated*seatY;
    grip.kick = slipped ? kick : foot*waiting + .061*peck + .122*pull + .152*winding + .21*yank - .135*tug + .146*present - .067*pailLook;
    grip.reach = smooth(.442,.739,t)*(1-loose);
    grip.clench = grip.reach;
    grip.stretch = squash*lerp(stretch,1-.118*heave+.108*winding,brace)-.083*bite+.034*peck;
    grip.lean = bow+lerp(lean,-.165+.493*heave-.239*winding+.038*Math.sin(crank),brace)*grip.reach
      +.026*breath+.185*bite-.133*waiting+.088*listening+.095*peck;
    grip.nod = lerp(nod,-.12+.185*tug-.128*winding,brace)+.033*Math.sin(t*2.53-.74)+chin*waiting-.111*listening+.103*peck;
    const target = f.turn*(1-smooth(.026,.522,reel))*smooth(.36,.83,t);
    grip.turn = .72*target+.82*present+.96*pailLook+(.614+.58*sway)*waiting+.198*listening+.2*failed-.28*sprint*brace;
    grip.bend = lerp(bend,.82+.591*heave+.262*f.wind-.119*winding,brace);
    grip.run = surge;
    grip.strain = sprint*brace;
    grip.warning = warn*brace;
    motion.swayLean = sway*waiting+.083*target+.105*present-.27*sprint*brace-.111*failed;
    motion.swayTilt = tilt*waiting-.14*present+.19*pailLook-.123*failed+.124*peck+.16*sprint*brace;
    motion.shut = Math.max(waiting,load,effort,.81*yank,failed,pulse(reel,1.135,1.46,1.97)*present, .83*tug);
    motion.spiral = slipped ? smooth(.3,.465,reel)*(1-smooth(1.756,1.935,reel)) : 0;
    motion.spin = reel*9;
    motion.joy = Math.max(.31*waiting+.26*hum,present,.28*pailLook);
    motion.gasp = Math.max(slipped ? Math.max(pulse(reel,0,.078,.231),pulse(reel,.737,.912,1.06),.46*motion.spiral) : 0,bite,.59*pull,.68*heave,.9*yank,.67*pulse(reel,.12,.282,.613)*Number(!f.caught));
    // One shared transform for the pole and both grips. Counter the
    // fish sideways, then aim the loose end towards the pail.
    const angle = lerp(pitch,.87-.437*heave+.351*winding+.051*Math.cos(crank),brace);
    const sweep = pulse(u,0,.302,.534)+pull+yank;
    const lift = smooth(.55,1.22,angle);
    pole.rotation.set(-angle+.17*lift+.18*bite-.94*rise*waiting+.089*peck,
      target-.055+.23*present+.46*pailLook-.34*grip.strain, .49*lift+.123*grip.strain, "YZX");
    pole.position.set(-.013+.179*Math.sin(target)-sweep*.095-.077*sway*waiting+.089*pailLook,
      .608+grip.hop+lerp(dy*.74,.089-.136*heave+.023*winding*Math.cos(crank),brace)+.013*breath+rise*waiting-.05*bite,
      .216+lerp(dz*.57,-.037+.094*heave+.019*winding*Math.sin(crank),brace)+.043*bite);
    pole.updateWorldMatrix(true,false,true);
    rod.position.copy(pole.position);
    rod.quaternion.copy(pole.quaternion);
    if (slipped) {
      rod.position.set(rod.position.x,grip.c*pole.position.y+grip.s*pole.position.z+grip.dy,
        grip.c*pole.position.z-grip.s*pole.position.y+grip.dz);
      rod.quaternion.premultiply(turnRod.setFromAxisAngle(across,-grip.tip));
      if (loose) {
        const flight = smooth(.057,CAST.pole,reel), jump = pulse(reel,CAST.pole,.745,.864);
        const catchUp = pulse(reel,2.067,2.261,2.367);
        // Throw the handle clear on the opposite side of the bucket.
        // Keep the blank out of the falling body and the bank.
        base.set(-.231-.44*flight,.962-.779*flight+1.856*flight*(1-flight)+.138*jump+.76*catchUp,-.117+.16*flight);
        rod.position.lerp(base,loose);
        rod.quaternion.slerp(turnRod.setFromEuler(rodDrop.set(-1.61+1.536*flight-.122*jump-.41*catchUp,-.32,.074,"YXZ")),loose);
        grip.bend = lerp(grip.bend,.102+.21*jump-.13*catchUp,loose);
      }
    }
    rod.visible = t>.56;
    rod.scale.setScalar(smooth(.551,.74,t));
    line(f,water,grip);
    return motion;
  }
  // Release control at once. Leave the hinge on the old footprint while
  // the seat folds, even if the player changes direction during the snap.
  function putAway(dt,immediate) {
    const t=fold+=dt;
    if (last && !dust.done) {
      dust.reset();
      dust.stop();
    }
    last = 0;
    dust.group.visible = false;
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
    grip.tip = grip.up = grip.flat = grip.flail = grip.curl = grip.free = motion.spiral = 0;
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
    dust.dispose();
    group.removeFromParent();
    group.traverse(o=>{
      if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
      if (o.material && !o.material.userData.shared) o.material.dispose();
      if (o.isInstancedMesh) o.dispose();
    });
  }
  return { group, pose, putAway, rise, dispose };
}
