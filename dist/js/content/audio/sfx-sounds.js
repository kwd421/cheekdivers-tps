import { FIELD_CLIPS } from "./field-clips.js";
import fieldMotion from "../../../assets/sfx/field-motion.mp3";
import foley from "../../../assets/sfx/body-foley.mp3";
import fieldAir from "../../../assets/sfx/field-air.mp3";
import bankAir from "../../../assets/sfx/bank-air.mp3";
import orchard from "../../../assets/sfx/orchard.mp3";
import downrush from "../../../assets/sfx/downrush.mp3";
import lakeside from "../../../assets/sfx/lakeside.mp3";
import deckAir from "../../../assets/sfx/deck-air.mp3";
import battlecry from "../../../assets/sfx/enemy-battlecry.mp3";
import grab from "../../../assets/sfx/item-grab.mp3";
import muffin from "../../../assets/sfx/muffin-soft.mp3";
import muffinFull from "../../../assets/sfx/muffin-blast.mp3";
import locomotion from "../../../assets/sfx/locomotion.mp3";
import workbench from "../../../assets/sfx/workbench.mp3";
import structure from "../../../assets/sfx/structural-failure.mp3";
import homecoming from "../../../assets/sfx/homecoming.mp3";
import missionSuccess from "../../../assets/sfx/mission-success.mp3";
import actions from "../../../assets/sfx/field-actions.mp3";
import rotary from "../../../assets/sfx/rotary.mp3";
import relay from "../../../assets/sfx/relay.mp3";
import parcel from "../../../assets/sfx/parcel-gate.mp3";
import charge from "../../../assets/sfx/flagship-charge.mp3";
import laser from "../../../assets/sfx/laser-hit.mp3";
import carStart from "../../../assets/sfx/car-start.mp3";
import carIdle from "../../../assets/sfx/car-idle.mp3";
import carGear from "../../../assets/sfx/car-gear.mp3";
import carLow from "../../../assets/sfx/car-low.mp3";
import carShift from "../../../assets/sfx/car-shift.mp3";
import carHigh from "../../../assets/sfx/car-high.mp3";
import applianceCrash1 from "../../../assets/sfx/appliance-crash-1.mp3";
import applianceCrash2 from "../../../assets/sfx/appliance-crash-2.mp3";
import applianceCrash3 from "../../../assets/sfx/appliance-crash-3.mp3";
import bodySlam from "../../../assets/sfx/body-slam.mp3";
import bodyThud from "../../../assets/sfx/body-thud.mp3";
import bossGrunt1 from "../../../assets/sfx/boss-grunt-1.mp3";
import bossGrunt2 from "../../../assets/sfx/boss-grunt-2.mp3";
import bossGrunt3 from "../../../assets/sfx/boss-grunt-3.mp3";
import bossInhale from "../../../assets/sfx/boss-inhale.mp3";
import bossPant from "../../../assets/sfx/boss-pant.mp3";
import bossRun from "../../../assets/sfx/boss-run.mp3";
import chairCrash from "../../../assets/sfx/chair-crash.mp3";
import dizzy from "../../../assets/sfx/dizzy.mp3";
import dodge from "../../../assets/sfx/dodge.mp3";
import giantImpact from "../../../assets/sfx/giant-impact.mp3";
import giantRise from "../../../assets/sfx/giant-rise.mp3";
import giantWindup from "../../../assets/sfx/giant-windup.mp3";
import grabSwipe from "../../../assets/sfx/grab-swipe.mp3";
import laserLock from "../../../assets/sfx/laser-lock.mp3";
import shelfCrash from "../../../assets/sfx/shelf-crash.mp3";
import throwWhoosh from "../../../assets/sfx/throw-whoosh.mp3";
import woodCreak from "../../../assets/sfx/wood-creak.mp3";
import speakiJoayo from "../../../assets/sfx/speaki-joayo.mp3";
import speakiSpeaki from "../../../assets/sfx/speaki-speaki.mp3";
import speakiEeu from "../../../assets/sfx/speaki-eeu.mp3";
import speakiEuang from "../../../assets/sfx/speaki-euang.mp3";
import speakiE from "../../../assets/sfx/speaki-e.mp3";
import speakiYeolsimhi from "../../../assets/sfx/speaki-yeolsimhi.mp3";
import speakiJoayoJoayo from "../../../assets/sfx/speaki-joayo-joayo.mp3";
import speakiJoayoSingle from "../../../assets/sfx/speaki-joayo-joayo-single.mp3";
import fridgeOpen from "../../../assets/sfx/fridge-open.mp3";
import droneRotor from "../../../assets/sfx/drone-rotor.mp3";
import orbitalLand from "../../../assets/sfx/orbital-118-land.mp3";

// One recording per sheet. Keep the native rate when decoding and cut
// each region on preload, including its short attack and release margins.
const region = url => (offset, duration, loop = false) => ({ url, sampleRate: 32000, offset, duration, loop });
const boot = region(locomotion), tool = region(workbench), cabin = region(deckAir);
const fall = region(downrush);
const shore = region(lakeside), field = region(fieldMotion), body = region(foley), bank = region(bankAir);
const steps = (slot, count = 6, width = 1) => Array.from({ length: count }, (_, i) =>
  boot((slot + width * i) * .4, width * .4));
const bench = (...takes) => takes.map(([offset, duration]) => tool(offset, duration));

// Recorded one-shots the user supplied (assets/sfx/LICENSE.txt): an enemy's
// alarm call, pitched up three octaves and 3x faster (user 2026-11-05), an
// item picked up or put down, and the 폭발 머핀 going off (Trickcal Revive's
// own sound, from the user's recording, 2026-11-09), and the flagship's
// charge: a whine rising for 2 s into its boom, and a salvo laser's hit
// (user 2026-11-11), both as loud as the blast (its LEVEL).
// The car's engine, cut from one recording (user 2026-11-12; view/audio/vehicle-sound.js).
// The hidden boss's moves and the just dodge (content/audio/cue-sounds.js):
// CC0 recordings from Freesound, cut and levelled (assets/sfx/LICENSE.txt).
// 스피키's voice (the user's WAVs, source unknown; content/audio/vehicle-sounds.js),
// picked by file name and length: no one has heard them in the game yet.
// The supply pod's doors opening (content/fx/hellpod.js; user 2026-12-07).
// The air drone's rotors, a loop (content/audio/actor-hums.js; user 2026-12-18).
// A set of several is picked from at random per play.
// Kept by the menu mixer across field teardown. Cut by gesture, so waiting
// for another player, skipping the flight or reduced motion can't fire a stamp.
const take = (offset,duration) => [{url:homecoming,offset,duration}];
export const SORTIE_CLIPS = {
  deckAir: [{...cabin(0, 6.58, true), ambient:true}],
  folio: [cabin(6.606, .269)],
  openRack: [cabin(6.901, .393)],
  release: [cabin(7.32, .224)],
  lockSeat: [cabin(7.57, .4)],
  missionSuccess: [missionSuccess],
  album:take(0,1.197), ascent:take(1.2,4.49), seat:take(34.4,5.19),
  voyage:[{url:homecoming,offset:18.1,duration:16.2,music:true}],
  chart:take(6.7,.398), printA:take(5.7,.997), printB:take(6.7,.997),
  sealA:take(7.7,.997), sealB:take(8.7,.997),
  heldStamp: [cabin(7.996, .763)],
  count:take(9.7,1.193), arrival:take(10.9,2.79),
  deckStep:[13.7,14.1,14.5,14.9].map(offset=>take(offset,.384)[0]),
  lift:[{url:actions,offset:12.86,duration:1.465}], turn:[{url:actions,offset:18.5,duration:.88}],
  entryWind:[{url:actions,offset:15.2,duration:1.25}],
  slipstream:[{url:actions,offset:16.46,duration:1.85,loop:true}],
  fitGear:take(15.3,.59), readyLatch:take(15.9,.69), launch:take(16.6,1.42),
};
export const SFX = { ...FIELD_CLIPS, battlecry: [battlecry], grab: [grab],
  lunge: [field(0, .59)], launcher: [field(.616, .8)], bash: [field(1.442, .405)],
  rushAir: [field(1.873, .53)], pressure: [field(2.429, 2.47)], spill: [field(4.925, 1.85)],
  crumple: [field(6.801, 1.3)], doorSeat: [field(8.127, .567)],
  tyreBed: [field(8.72, 3.41, true)], tyreWash: [field(12.156, 2.5, true)],
  sleeve: [body(0, .48)],
  bodyCheck: [0,1,2].map(i => body(.48+.4*i, .4)),
  strap: [body(1.68, .5)],
  thrust: [body(2.18, .5)],
  fishPuff: [shore(0.0, 0.581)],
  chairOpen: [shore(0.624, 0.77)],
  bankPail: [shore(1.437, 0.704)],
  tackleBox: [shore(2.184, 0.615)],
  sit: [shore(2.842, 0.693)],
  packRod: [shore(3.578, 0.696)],
  flex: [shore(4.317, 0.622)],
  cast: [shore(4.982, 0.694)],
  plunk: [shore(5.719, 0.653)],
  nibble: [shore(6.415, 0.352), shore(6.81, 0.352), shore(7.205, 0.352)],
  bite: [shore(7.6, 0.704)],
  reel: [shore(8.347, 0.708)],
  spool: [shore(9.098, 0.313), shore(9.454, 0.313), shore(9.81, 0.313), shore(10.166, 0.313)],
  fishDrag: [shore(10.522, 0.612)],
  thrash: [shore(11.177, 1.036), shore(12.256, 1.036)],
  breach: [shore(13.335, 0.972)],
  slip: [shore(14.35, 0.84)],
  pail: [shore(15.233, 0.883)],
  prize: [shore(16.159, 1.007)],
  lineSnap: [shore(17.209, 0.627)],
  bankRoll: [shore(17.879, 0.727)],
  heelTap: [shore(18.649, 0.572)],
  bankFlop: [shore(19.264, 1.066)],
  springBack: [shore(20.373, 0.517)],
  biteBell: [shore(20.933, .651)],
  hookNow: [shore(21.627, .221)],
  haul: [shore(21.891, .588)],
  // The beds include 120 ms of matching handles for sample-bank's wrap.
  fieldAir: [{ url:fieldAir, sampleRate:32000, loop:true }],
  creek: [bank(0, 13.449, true)],
  canopy: [bank(13.499, 15.859, true)],
  birds: [bank(29.408, 6.55), bank(36.008, 5.44), bank(41.498, 5.18), bank(46.728, 6.96)],
  fracture: [{url:structure,offset:0,duration:1.55}],
  masonry: [{url:structure,offset:1.55,duration:3.1}],
  shear: [{url:structure,offset:4.65,duration:.94}],
  // Cue at the joint and floor contacts, skipping the recorded lead-ins.
  girder: [{url:structure,offset:5.721,duration:1.479}],
  slab: [{url:structure,offset:7.363,duration:4.377}],
  lever: bench([0, 0.75]),
  workStarter: bench([0.75, 0.6], [1.35, 0.55]),
  ratchet: [42.4,42.7,43].map(offset => ({url:rotary,offset,duration:.29})),
  polish: bench([2.95, 0.7], [3.65, 0.5], [4.15, 0.5]),
  workFoil: bench([4.65, 1.1]),
  workRope: bench([5.75, 0.85], [6.6, 0.65]),
  stamp: [{url:rotary,offset:43.3,duration:.67}],
  contact: bench([8.05, 0.95]),
  receiver: bench([9, 1.1]),
  barcode: bench([10.1, 0.85]),
  workPacket: bench([10.95, 1.3]),
  workCarve: bench([12.25, 7.15]),
  workFinishcut: bench([19.4, 8.15]),
  workGild: bench([27.55, 4.5]),
  workCurtain: [{url:rotary,offset:57,duration:2.62}],
  workSluice: bench([34.65, 6.4]),
  workTurbine: bench([41.05, 6.5]),
  workGrid: bench([47.55, 3.55]),
  workSweep: bench([51.1, 4.75]),
  // Five accelerating pulses and the uplink in a single 30/8 s clip.
  workModem: [0,3.75,7.5].map(offset=>({url:relay, offset, duration:3.735})),
  workReceived: [{url:relay, offset:11.25, duration:2.18}],
  workTypeset: bench([61.95, 4.9]),
  workProof: bench([66.85, 3.2]),
  press: [{url:rotary,offset:0,duration:30}],
  workGrab: bench([78, 0.5], [78.5, 0.45], [78.95, 0.5], [79.45, 0.55]),
  workBag: bench([80, 1.2]),
  gateOpen: [{url:parcel, offset:0, duration:1.44}],
  gateParcel: Array.from({length:3},(_,i)=>({url:parcel,offset:1.5+i*.68,duration:.66})),
  gateClose: [{url:parcel,offset:3.54,duration:1.95}],
  bagToss: [{url:parcel,offset:5.5,duration:.6}],
  workAlarm: bench([85.15, 1.8]),
  workPages: bench([86.95, 0.95]),
  workTray: bench([87.9, 0.95]),
  aftershock: [{url:actions,offset:0,duration:5.58}],
  breech: [{url:actions,offset:12.86,duration:1.465}],
  cockFlare: [{url:actions,offset:14.34,duration:.78}],
  unwrap: [{url:actions,offset:6.8,duration:.784}],
  catchFull: [{url:actions,offset:7.6,duration:.389}],
  packSeat: [{url:actions,offset:8,duration:.887}],
  slingSeat: [{url:actions,offset:8.9,duration:.888}],
  tyreScrub: [{url:actions,offset:9.8,duration:2.094}],
  ricochet: [5.6,6.2].map(offset=>({url:actions,offset,duration:.57})),
  diveKick: [fall(0.0, 0.906)],
  diveWind: [fall(0.95, 3.87)],
  diveRush: [fall(4.864, 0.862)],
  diveImpact: [fall(5.77, 2.018)],
  divePop: [fall(7.832, 1.077)],
  diveReady: [fall(8.953, 1.028)],
  podRush: [fall(10.025, 0.394)],
  podLand: [fall(10.463, 1.502)],
  woodAir: [fall(12.009, 1.665)],
  woodLand: [fall(13.718, 2.362)],
  workShower: [{url:rotary,offset:30.4,duration:11.93}],
  workSpindle: [{url:rotary,offset:44,duration:4.54}],
  workTeeth: [{url:rotary,offset:48.6,duration:3.96}],
  workGrind: [{url:rotary,offset:52.6,duration:4.36}],
  workTimber: bench([98.4, 0.9]),
  workHopper: bench([99.3, 1.6]),
  workMotor: bench([100.9, 4.95]),
  // Each tooth has a short stroke. The release splash belongs only to the last one.
  rack: [11.9,12.22,12.54].map(offset=>({url:actions,offset,duration:.305})),
  workGate: bench([108.305, 3.19]),
  workChannel: bench([35.88, 3.29]),
  workGenerator: bench([112.48, 10.6]),
  stepGrass: steps(0), stepEarth: steps(6), stepHard: steps(12), stepWater: steps(18), roll: steps(24, 3, 2),
  blast: [bodySlam], muffin: [muffin], muffinFull: [muffinFull], charge: [charge], laser: [laser, ...FIELD_CLIPS.laser], orbitalLand: [orbitalLand],
  carStart: [carStart], carIdle: [carIdle], carGear: [carGear], carLow: [carLow], carShift: [carShift], carHigh: [carHigh],
  inhale: [bossInhale], grunt: [bossGrunt1, bossGrunt2, bossGrunt3], pant: [bossPant], run: [bossRun],
  bodyThud: [bodyThud], bodySlam: [bodySlam], giantImpact: [giantImpact], giantRise: [giantRise], windup: [giantWindup],
  branch: [region(orchard)(0,.757)],
  creak: [woodCreak], shelfCrash: [shelfCrash], chairCrash: [chairCrash],
  applianceCrash: [applianceCrash1, applianceCrash2, applianceCrash3], throw: [throwWhoosh], swipe: [grabSwipe],
  dizzy: [dizzy], lockOn: [laserLock], dodge: [dodge], fridgeOpen: [fridgeOpen], droneRotor: [droneRotor],
  speakiOn: [speakiJoayo], speakiGo: [speakiSpeaki], speakiOff: [speakiEeu], speakiCry: [speakiEuang],
  speakiBump: [speakiE], speakiDown: [speakiYeolsimhi], speakiCall: [speakiJoayoJoayo, speakiJoayoSingle] };
// Small, medium, heavy. Both sets use one voice. A missing layer falls
// back to a physical impact, never to the muffin call.
// [sample, gain, speed, delay, skip, fade-in] with times in seconds.
const hits = [
  [["skyHit", .48, 1.06], ["bodySlam", .25, 1.24], ["bodyThud", .23, 1.1], ["pressure", .182, 1.82]],
  [["bodySlam", .29], ["pressure", .408, 1.28], ["aftershock", .28, 1.36, .014]],
  [["bodySlam", .43, .88, .008], ["pressure", .615, .97],
    ["aftershock", .52, 1, .013], ["spill", .205, .93, .21]],
];
export const SFX_VARIANTS = {
  whiz: [[["rushAir", 1.38, 1.42], ["whiz", .52, 1.03, .012]]],
  slab: [
    [["slab", .72, 1.18], ["spill", .52, 1.11, .155]],
    [["slab", .52, .974], ["crumple", .44, .92], ["spill", .42, .88, .312]],
  ],
  // Butt and thrust. Existing cloth and air transients crest just before
  // the 240 ms contact. Impacts still depend on the actual hit.
  swipe: [
    [["strap", 1.15], ["throw", .72, 1.21, .024]],
    [["thrust", 1.21], ["throw", .54, 1.63, .061]],
  ],
  // Air compression leads the impact. The latch hits several frames after the sub hit.
  // A housing buckles, then the loose pieces scatter. Reuse the same
  // short mechanical impact budget as doors and equipment landings.
  applianceCrash: [[["applianceCrash", .7, 1.58], ["clink", .32, 1.23, .045], ["shelfCrash", .8, 1.8, 0, .4]],
    [["bodySlam", .56, .94], ["applianceCrash", .59, 1.55, .017], ["clink", .52, 1.41, .116]],
    [["applianceCrash", .53, 1.23, .014], ["clink", .49, 1.15, .093]]],
  blast: [...hits,
    [...hits[0], ["muffin", .86, 1, .01]],
    [...hits[1], ["muffin", .91, 1, .018]],
    // Six bombs land 133 ms apart. Leave space for the start of each call.
    [...hits[2].map(([clip, gain, ...rest]) => [clip, gain * .7, ...rest]), ["muffin", 1, 1, .012]],
    // The orbital strike must carry across its 30 m damage zone. A low
    // thump under the initial crack, then the full voice over the rumble.
    [["bodySlam", .52, 1.08], ["pressure", .825, .815, .012], ["aftershock", .71, .94, .036],
      ["spill", .244, .76, .38], ["aftershock", .41, .716, .57, .26, .108], ["muffinFull", .8, 1, .065]]],
};
// How many of a set are heard at once (engine/audio/sample-bank.js limits).
// Recent nearby impacts share headroom, including repeated muffin calls.
const impacts = { window: .42, level: .28 };
const impactLimit = (gap, fade) => ({
  voices: 4, gap, fade, mix: impacts,
  congested: { voices: 2, gap: gap * 2 },
});
export const SFX_LIMITS = {
  spool: { voices: 3, gap: .054, fade: .025 },
  fishDrag: { voices: 2, gap: .106, fade: .05 },
  thrash: { voices: 2, gap: .087, fade: .07 },
  lunge: { voices: 2, gap: .11, fade: .03 },
  launcher: { voices: 2, gap: .16, fade: .03 },
  bash: { voices: 2, gap: .12, fade: .03 },
  crumple: { voices: 2, gap: .105, fade: .062 },
  doorSeat: { voices: 2, gap: .066, fade: .039 },
  fracture: { voices: 3, gap: .068, fade: .044 },
  masonry: { voices: 3, gap: .102, fade: .094 },
  girder: { voices: 2, gap: .183, fade: .061 },
  slab: { voices: 3, gap: .135, fade: .11 },
  shear: { voices: 2, gap: .06, fade: .04 },
  ratchet: { voices: 1, gap: .125, fade: .02 },
  polish: { voices: 2, gap: .12, fade: .06 },
  whiz: { voices: 3, gap: .045, fade: .014 },
  clink: { voices: 3, gap: .027, fade: .022 },
  // Keep squad actions short. The inventory has a separate pickup bank.
  grab: { voices: 1, gap: .2, fade: .04 },
  rack: { voices: 3, gap: .072, fade: .03 },
  ricochet: { voices: 2, gap: .107, fade: .028, rolloff: .42 },
  catchFull: { voices: 1, gap: .45, fade: .03 },
  breech: { voices: 2, gap: .1, fade: .04, promote: 1.9 },
  cockFlare: { voices: 2, gap: .18, fade: .026, promote: 1.4 },
  packSeat: { voices: 1, gap: .23, fade: .045 },
  slingSeat: { voices: 1, gap: .23, fade: .045 },
  swipe: { spatialOnly: true, voices: 2, gap: .12, fade: .035 },
  applianceCrash: { spatialOnly: true, voices: 2, gap: .1, fade: .04, promote: 1.6 },
  woodLand: { spatialOnly: true, voices: 2, gap: .085, fade: .04, promote: 1.5 },
  diveImpact: { spatialOnly: true, voices: 2, gap: .085, fade: .04, promote: 1.5 },
  bodyThud: { spatialOnly: true, voices: 2, gap: .1, fade: .04, promote: 1.6 },
  // Separate starters still follow each vehicle, including simultaneous starts.
  carStart: { spatialOnly: true, voices: 4, gap: 0, fade: .07, mix: { window: .22, level: .24 } },
  // Keep the 6 m close mix. The whole strafing pass is one clip, with
  // its own headroom so the line of impacts cannot suppress the cannon.
  blast: { ...impactLimit(.1, .12), rolloff: .55, promote: 4, accent: { offset: hits.length, reach: 55 },
    // Crossfade the physical and voiced heavy hits of a single rolling pass.
    // The longer solo take (7) must keep its own release.
    blend: { variants: [3, 6], window: .28, fade: .123 } },
  // Keep a single intelligible line through simultaneous landings.
  orbitalLand: { voices: 1, gap: 2.1, fade: .05, rolloff: .28 },
  cannonRun: { spatialOnly: true, rolloff: .32, voices: 2, gap: .06, fade: .09,
    mix: { window: .9, level: .24 }, congested: { voices: 1, gap: .15 } },
  laser: impactLimit(.055, .09),
};
