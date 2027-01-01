import { COUNT_IN } from "./chibi-humanoid.js";

// 권루트 챌린지. The dance keys are relative to the first kick.
// Four count-in poses, then a kick every 12 frames at 30 Hz.
// Offsets are local to the rig and never move the player capsule.
const base = [0,0,0], hop = [0,4,0], open = [15,0,0];
// Body: hip right/left & heave (cm, +x her left), lean, twist, forward
// bend, head cant (degrees), smile. Feet: outward, lift, forward (cm).
export const steps = [];
function step(frame, x, y, roll, yaw, bend, tilt, laugh, left = base, right = base) {
  steps.push([COUNT_IN+frame,x,y,roll,yaw,bend,tilt,laugh,...left,...right]);
}
function kicks(at, extent, bob, lift) {
  for (let n = 0; n < 4; n++) {
    const k = n % 2 ? -1 : 1, f = at + 12*n;
    const hit = [extent - (n===3 ? 4 : 0), lift, 22];
    const reach = [extent*.6, 4, 16];
    step(f, 0, bob, 17, -32, -10, -8, .98, hop, hop);
    step(f+3, 6*k, -2, 17+3*k, -31-3*k, -8, -8, 1, k>0?base:reach,k>0?reach:base);
    step(f+6, 8*k, -7, 18+4*k, -31-3*k, -6, -9-2*k, 1, k>0?base:hit,k>0?hit:base);
    if (n!==3) step(f+9, 5*k, -2, 17+3*k, -31-3*k, -9, -9, .95, k>0?base:reach,k>0?reach:base);
  }
}
// Tilt across the first two beats, sink under the top hand on three,
// then load both knees under the wide fourth pose for the jump.
step(-48, 0,-3, 4, 1,5, 4,.22);
step(-44,-3,-7, 6, 3,8, 6,.47);
step(-39,-3,-5, 5, 3,6, 5,.35);
step(-36, 3,-7,-7,-4,7,-9,.22);
step(-33, 4,-5,-8,-5,5,-9,.38);
step(-28, 3,-6,-6,-3,6,-8,.3);
step(-24,-4,-9,24,-14,-14,-19,.21);
step(-21,-5,-8,26,-15,-15,-21,.33);
step(-16,-4,-7,24,-14,-14,-19,.27);
step(-12, 0,-4, 0, 0,5, 1,.56);
step(-9,  0,-3,-1, 0,3, 0,.49);
step(-5,  0,-7, 1, 0,7, 0,.55);
step(-3,  1,-11,5,-6,10,-1,.74);
kicks(0, 28, 4, 11);
step(45,-4,-1,-2,5,1,1,.76,[11,5,13]);
step(48,0,-4,0,0,3,-2,.18,[-4,0,0],[-4,0,0]);
// Pump: knees stay soft and the elbows crest before the head.
for (let i=0; i<2; i++) {
  const a=48+i*18, together=[-5,0,1];
  step(a+5,2,-10,4,7,10,-5,.13,together,together);
  step(a+10,-1,-6,0,1,6,-1,.29,together,together);
  step(a+14,-3,-9,-5,-7,9,4,.11,together,together);
  step(a+18,0,-5,0,-3,5,0,.25,together,together);
}
step(87,1,-9,1,-2,9,-3,.31,[-4,0,0],[-4,0,0]);
step(91,0,2,-4,0,-4,3,.93,[0,3,0],[0,3,3]);
kicks(96,24,5,12);
step(141,-4,-4,-3,3,6,4,.68,[14,2,7]);
step(144,-1,0,1,-3,1,-2,.3,[10,3,0],[5,4,0]);
// Criss-cross. Hold the two wide contacts and change shoulders on the way in.
for (let i=0; i<3; i++) {
  const a=144+i*15, k=i%2?-1:1;
  step(a+4,-8*k,-8,11*k,-12*k,5,-4*k,.15,open,open);
  step(a+7,-10*k,-6,10*k,-15*k,2,-6*k,.2,open,open);
  step(a+11,-4*k,1,3*k,-2*k,-3,-3*k,.32,[5,5,0],[5,5,0]);
  step(a+14,0,-3,0,2*k,3,1*k,.21,[-5,0,1],[-5,0,-1]);
}
step(189,0,-5,-2,4,5,1,.39,[-4,0,0],[-4,0,0]);
kicks(192,27,5,14);
step(237,-6,-5,4,4,3,-1,.95,[13,6,14]);
step(240,-8,-3,12,-5,3,0,.98,[10,17,11]);
// High knees, then the extra left-knee hitch before jumping back.
step(244,-10,-4,21,-13,5,-3,1,[9,24,13]);
step(247,-9,-6,18,-10,6,1,.94,[8,20,15]);
step(251,0,1,1,2,-2,-2,.86,[2,5,3],[0,2,0]);
step(256,9,-4,-18,15,5,2,1,base,[6,18,16]);
step(259,9,-6,-20,12,7,4,1,base,[8,21,13]);
step(263,0,1,-3,0,-4,3,.88,[0,2,0],[3,5,2]);
step(267,-8,-3,11,-9,2,0,.98,[9,15,13]);
step(272,-10,-6,15,-5,6,1,1,[7,25,11]);
step(277,-9,-4,21,-14,4,-3,.99,[11,10,6]);
step(280,-10,-8,18,-12,8,-2,.97,[13,4,6]);
step(284,-6,1,10,-5,-2,1,1,[7,17,9],[0,3,0]);
kicks(288,25,6,12);
step(333,-5,-5,-6,7,4,1,.59,[12,3,15]);
step(336,-1,1,-3,-4,-1,3,.24,[3,5,9],[0,1,0]);
// Walk into the selfie, with one foot forward and the shoulders turned.
step(341,3,-4,3,-14,8,-5,.1,[-2,0,14],[-1,1,-6]);
step(347,2,-8,8,-22,15,-8,.16,[-2,0,14],[0,0,-7]);
step(353,1,-6,6,-28,11,-5,.2,[-2,0,14],[0,0,-7]);
step(361,1,-5,5,-23,6,-5,.24,[-2,0,14],[0,0,-7]);
step(369,2,-8,6,-20,11,-12,.47,[-2,0,14],[0,0,-7]);
step(374,2,-6,5,-18,8,-15,.63,[-2,0,14],[0,0,-7]);
step(383,2,-6,5,-18,9,-14,.6,[-2,0,14],[0,0,-7]);

// Offsets from each shoulder as a fraction of that arm's span. Outside,
// up, forward, fist closure. The left wrist bobs over the outer brow
// during the kicks. The free hand stays down at the belt.
const high=[.242,.713,.529,1], brow=[.247,.671,.567,1], low=[-.25,-.76,.54,.28];
// Present the left palm at the brow. Counter-rotate the head over the
// raised shoulder and bring the elbow forward to clear the cheek.
const letter={ neck:-.419, head:.363, elbow:2.07,
  palm:[-.012,.998,.055, -.218,-.054,.974],
  curl:{ Index:[.01,0,0], Thumb:[-.56,-.15,-.04] }, thumb:{spread:-.65,roll:-.05} };
const fist=[-.02,-.71,.654,.96];
const lift=[.73,.49,.5,.97], ear=[.68,.26,.63,.96], cheek=[.31,.13,.85,.91];
const down=[.35,-.87,.07,.88], wide=[.75,-.58,.05,.81], belt=[.04,-.62,.52,.9];
const front=[.28,-.03,.85,.7], chest=[-.2,-.23,.82,.93], bend=[.66,-.22,.42,.9];
const peace=[.48,.1,.827,.98];
export const wrists = [];
// Last two channels blend the two-hand V and the leading hand sign.
function hands(f,l,r,v=0,sign=0) { wrists.push([COUNT_IN+f,...l,...r,v,sign]); }
function salute(start) {
  for (let i=0;i<4;i++) {
    hands(start+i*12,high,fist,0,1);
    hands(start+i*12+6,brow,fist,0,1);
  }
}
// Left and right wrist angles in the picture, and extension of each
// digit. The outer fingers open together for the third beat. The thumb
// fans out on four, giving four distinct tips on the short rig.
const count = [];
function beat(f,l,r,angleL,angleR,middle,outer,thumb) {
  hands(f,l,r);
  count.push([COUNT_IN+f,angleL,angleR,middle,outer,thumb,1]);
}
const one=[.5,.15,.81,1], two=[.56,.19,.78,1];
const top=[.56,.67,.50,1], bottom=[.31,-.14,.9,1], four=[.52,.13,.8,1];
beat(-48,one,one, 0,12,0,0,0);
beat(-44,[.48,.25,.8,1],[.51,.09,.82,1], -4,13,0,0,0);
beat(-39,one,[.51,.06,.82,1],-2,12,0,0,0);
beat(-36,[.62,.09,.74,1],two, 21,24,1,0,0);
beat(-33,[.62,.08,.74,1],[.54,.26,.78,1], 20,27,1,0,0);
beat(-28,[.62,.1,.74,1],two, 18,24,1,0,0);
beat(-26,[.57,.48,.6,1],[.06,-.1,.95,1], 83,11,1,.5,0);
beat(-24,top,bottom, 119,0,1,1,0);
beat(-21,[.53,.7,.51,1],[.35,-.11,.89,1], 124,-3,1,1,0);
beat(-16,top,bottom, 121,0,1,1,0);
beat(-14,[.65,.51,.51,1],[.19,-.16,.92,1], 80,9,1,1,.4);
beat(-12,four,four, -8,-8,1,1,1);
beat(-9,[.56,.18,.77,1],[.56,.18,.77,1], -11,-11,1,1,1);
beat(-5,four,four, -8,-8,1,1,1);
beat(-3,[.44,.22,.81,1],[.42,-.08,.85,1], 0,-5,1,1,1);
count.push([COUNT_IN,0,0,0,0,0,0]);
salute(0);
hands(44,cheek,belt,0,.46); hands(46,ear,front);
for (let i=0;i<2;i++) {
  const a=48+i*18;
  hands(a,ear,lift); hands(a+4,bend,cheek); hands(a+6,ear,ear);
  hands(a+9,lift,lift); hands(a+13,cheek,bend); hands(a+15,ear,ear);
}
hands(84,lift,lift); hands(86,cheek,ear); hands(89,lift,chest); hands(92,high,low,0,.33);
salute(96);
hands(140,ear,low,0,.46); hands(142,front,belt); hands(144,belt,belt);
hands(148,down,ear); hands(151,wide,cheek); hands(156,bend,chest);
hands(161,ear,belt); hands(164,cheek,wide); hands(168,chest,wide);
hands(172,belt,bend); hands(177,down,ear); hands(180,wide,cheek);
hands(185,belt,chest); hands(187,front,low); hands(190,ear,low,0,.47);
salute(192);
hands(236,cheek,belt,0,.46); hands(239,belt,front);
hands(242,down,ear); hands(246,down,ear); hands(251,bend,front);
hands(255,ear,down); hands(258,ear,down); hands(261,bend,belt); hands(264,bend,front);
hands(267,belt,lift); hands(269,bend,ear); hands(272,bend,front);
hands(276,belt,ear); hands(279,down,ear); hands(283,ear,front); hands(286,high,chest,0,.54);
salute(288);
hands(333,high,front,0,.46); hands(337,lift,ear); hands(341,front,front);
hands(345,low,low); hands(351,down,down); hands(357,wide,wide);
hands(361,[.81,-.18,.45,.95],[.74,-.2,.51,.96],.32);
hands(366,[.51,.04,.825,.98],[.61,.03,.76,.96],.97);
hands(371,peace,[.61,.08,.775,.96],1);
hands(378,peace,[.61,.12,.775,.97],1); hands(383,peace,[.61,.12,.775,.97],1);

// Short gestures use the same hip, foot and hand tracks. The upper body
// leads the wrists, and the hands settle back into the idle crossfade.
const rest=[.44,-.8,.1,.06], hip=[.3,-.62,.43,.49];
const hello=[.75,.29,.55,0], hi=[.43,.24,.802,0], cheer=[.74,.51,.39,.94];
const brim=[.61,.53,.54,0];
const together=[-.165,-.21,.82,.03], apart=[.39,-.16,.77,.025];
const up=[.68,-.12,.59,0];
function short(rows, palms) {
  const steps=[], wrists=[];
  for (const [f,y,roll,bend,tilt,joy,l=rest,r=rest,amount=0,x=0] of rows) {
    steps.push([f,x,y,roll,0,bend,tilt,joy,...base,...base]);
    wrists.push([f,...l,...r,amount]);
  }
  return { steps, wrists, palms };
}
const start=[0,0,0,0,0,0];
const out = [0,1,.1, 0,0,1], inward = [0,.77,.64, -1,0,0], ask=[.54,.21,.84,0,1,0];
// Expressions have their own keys. A blink can lead the wrist, and
// a smile can linger while both hands have already dropped.
function look(f, {eyes=0,wink=0,grin=0,intent=0,gasp=0,dizzy=0,pout=0} = {}) {
  return [f,eyes,wink,grin,intent,gasp,dizzy,pout];
}
export const gestures = [
  { steps, wrists, count, palms: [out,out], victory:true, lead:letter },
  short([start,[5,-5,3,6,-2,.45,hip,front],[11,-1,-5,-2,-5,1,hip,hello,1,4],
    [17,-4,-7,2,-6,.91,hip,hi,1,5],[23,-2,-5,0,-4,1,hip,hello,1,4],
    [29,-4,-7,3,-7,.94,hip,hi,1,5],[35,-1,-5,0,-4,1,hip,hello,1,4],
    [42,-2,-3,1,-2,.88,hip,hi,.98,2],[48,-4,2,4,1,.67,hip,front,.42],[54,0,0,0,0,.31]],[null,out]),
  short([start,[4,-4,0,6,0,.2,down,front,.21],[8,-1,0,-3,0,.18,down,hi,.77],[12,0,0,-4,1,.1,down,brim,1],
    [15,0,0,1,2,.12,down,brim,1],[29,0,0,0,1,.1,down,brim,1],
    [34,0,0,-2,0,.32,down,hi,.8],[39,-2,0,2,0,.37,rest,front,.26],[43,-2,0,2,0,.34,rest,hip],[47,0,0,0,0,.18]],
    [null,[-.94,.32,.08, .27,.45,.83]]),
  short([start,[5,-2,0,-2,3,.75,apart,apart,.8],
    ...[10,20,30,40].flatMap(f=>[[f,-5,1,6,-1,.95,together,together,1],
      [f+1,-5,1,6,-1,.95,together,together,1],[f+5,-2,-2,0,3,.78,apart,apart,1]]),
    [49,-3,1,3,2,.57,front,front,.58],[54,0,0,0,0,.32]],[inward,inward]),
  { steps: [[0,0,0,0,0,0,0,.2,...base,...base],[7,0,-14,0,0,15,0,.51,...base,...base],
    [12,0,6,0,0,-6,-3,1,...hop,...hop],[16,0,19,-4,0,-11,-6,1,8,26,-7,6,24,-8],
    [20,0,6,-3,0,-9,-4,1,7,8,0,7,8,0],[24,0,-11,0,0,10,0,.94,7,0,0,7,0,0],
    [30,0,0,0,0,-4,5,1,8,0,0,8,0,0],[40,0,-2,0,0,0,-2,.89,8,0,0,8,0,0],
    [48,0,-4,0,0,3,0,.65,5,0,0,5,0,0],[53,0,0,0,0,0,0,.26,...base,...base]],
    wrists: [[0,...rest,...rest,0],[7,...chest,...chest,0],[13,...cheer,...cheer,0],
      [20,...cheer,...cheer,0],[24,...ear,...ear,0],[30,...cheer,...cheer,0],
      [40,...cheer,...cheer,0],[46,...bend,...bend,0],[53,...rest,...rest,0]] },
  { ...short([start,[5,-1,0,-4,0,.3,hip,hip],[13,-5,0,42,0,.11,low,low],
    [17,-6,0,49,0,.08,low,low],[30,-5,0,45,0,.08,low,low],
    [39,-2,0,9,0,.37,low,low],[44,0,0,-3,-3,.61,hip,hip],[50,0,0,0,0,.4]]), nod: .08 },
  short([start,[6,-4,-4,5,3,0,hip,hip],[13,0,1,0,16,0,up,up,1],
    [20,-2,2,1,15,.01,up,up,1],[31,-2,1,2,14,.04,up,up,1],
    [37,-4,-2,3,9,.14,hip,hip,.36],[46,0,0,0,0,.12]],[ask,ask]),
  { ...short([start,[6,-7,4,11,6,0,belt,hip],[10,-6,5,8,2,.01,chest,belt,.15,2],
    [14,0,6,-4,8,.22,[.89,.29,.34,1],belt,1,-4],[18,-3,4,1,6,.65,[.78,.095,.55,1],belt,1,-3],
    [25,-1,7,-3,8,.56,[.86,.16,.45,1],belt,1,-5],[37,-2,6,-2,7,.35,[.82,.105,.52,1],belt,1,-4],
    [42,-3,4,0,4,.25,[.74,.08,.6,1],hip,.94,-2],[48,-5,-2,6,-1,.14,front,hip,.14],[55,0,0,0,0,0]],
    [[.08,1,-.04, -.17,-.04,-1],null]),
    fingers: { curl:{ Middle:[-.035,.01,.015], Index:[1.32,1.54,1.03], Thumb:[.6,.78,.69] } },
    face:[look(0), look(6,{eyes:1}), look(11,{eyes:.14,grin:1,intent:.86}),
      look(18,{grin:1,intent:1}),look(23,{grin:1,intent:.86,wink:1}),look(29,{grin:1,intent:.82,wink:1}),
      look(34,{grin:1,intent:1}),look(43,{grin:1,intent:.71}),look(53)] },
  { ...short([start,[6,-7,-3,8,-4,.25,belt,belt],[11,-3,3,0,1,.64,front,front,.45],
    [16,-1,6,1,11,.94,peace,peace,1,-6],[22,-4,8,5,7,.83,peace,peace,1,-7],
    [37,-3,6,3,6,.9,peace,peace,1,-6],[44,-4,3,4,3,.71,front,front,.64],
    [53,0,0,0,0,.32]],[out,out]), victory:true },
  // Expressions. The centre is a short wink, the rest run clockwise.
  { ...short([start,[5,-4,2,8,-2,.14,hip,belt],[10,0,-7,-4,-10,.89,hip,cheek,1,4],
    [15,-2,-5,1,-6,.72,hip,cheek,1,3],[26,-1,-6,0,-7,.47,hip,cheek,.98,3],
    [34,-4,-1,4,1,.34,hip,front,.4],[45,0,0,0,0,0]],[null,out]),
    face:[look(0),look(6,{grin:.8}),look(10,{wink:-1,grin:1}),look(24,{wink:-1,grin:1}),look(30,{grin:1}),look(44)] },
  { ...short([start,[8,-5,1,12,3,0,belt,belt],[14,0,-2,-12,-4,.32,hip,hip],
    [22,-2,1,-5,2,.17,hip,hip],[30,0,2,-10,4,.16,hip,hip],[42,-1,2,-7,4,.19,hip,hip],
    [49,-3,0,4,0,.13,belt,belt],[57,0,0,0,0,0]]), nod:.17,
    face:[look(0),look(10,{eyes:.72}),look(14,{eyes:1,grin:1}),look(23,{eyes:1,grin:1}),
      look(28,{grin:1,intent:.9}),look(44,{grin:1,intent:.82}),look(55)] },
  { ...short([start,[4,-5,0,7,1,0,chest,chest],[8,4,3,-13,5,0,hello,hello,1,-3],
    [12,0,1,-8,4,0,hi,hi,1,-2],[17,-6,1,7,3,0,apart,apart,.9,-1],
    [23,-2,-2,-4,-4,0,front,front,.7],[32,-3,-1,2,-3,0,chest,chest],[42,0,0,0,0,0]],[out,out]),
    face:[look(0),look(4,{eyes:1}),look(7,{gasp:1}),look(18,{gasp:1}),look(28,{gasp:.62}),look(39)] },
  { ...short([start,[6,-5,-3,8,-2,0,front,front],[13,-2,8,-5,8,0,chest,chest,0,-4],
    [17,-4,4,2,5,0,belt,belt,0,-3],[24,-2,6,-4,6,0,hip,hip,0,-3],
    [41,-3,6,-2,5,0,hip,hip,0,-4],[48,-4,1,5,-1,0,belt,belt],[55,0,0,0,0,0]]),nod:.14,
    face:[look(0),look(6,{intent:.96}),look(12,{eyes:1,intent:1,pout:.6}),look(18,{eyes:.1,intent:1,pout:.57}),
      look(41,{eyes:.12,intent:1,pout:.45}),look(53)] },
  { ...short([start,[6,-6,1,13,-3,0,hip,hip],[13,-1,9,-4,14,0,bend,hello,.46,-6],
    [25,-5,-8,4,-12,0,hello,bend,.77,6],[37,-2,7,-3,9,0,bend,up,.68,-5],
    [49,-4,-4,4,-6,0,up,hip,.4,3],[57,-6,1,9,4,0,belt,belt],[64,-1,-1,-3,-1,0],[70,0,0,0,0,0]],[out,out]),
    face:[look(0),look(6,{eyes:1}),look(11,{gasp:.7,dizzy:1}),look(50,{gasp:.83,dizzy:1}),
      look(57,{eyes:1,gasp:.35}),look(64)] },
  { ...short([start,[12,-1,-2,2,-6,0],[25,-5,-3,19,-9,0],[30,-3,1,5,3,0],
    [42,-4,2,12,7,0],[54,-6,4,24,9,0],[59,-6,4,23,10,0],
    [64,0,-1,-8,-3,0,up,up,.63],[69,-4,-2,3,-1,0,front,front,.2],[81,0,0,0,0,0]]),nod:.1,
    face:[look(0),look(13,{eyes:.66}),look(22,{eyes:1}),look(30,{eyes:.62}),look(42,{eyes:1}),
      look(60,{eyes:1}),look(64,{gasp:.8}),look(71,{gasp:.39}),look(79)] },
  { ...short([start,[10,-4,2,9,3,0,hip,front],[17,-6,-3,13,-3,0,hip,cheek,1],
    [23,-3,-3,6,-5,0,hip,hi,1],[32,-6,2,11,2,0,front,front,.31],
    [39,-3,4,7,5,0,cheek,hip,1],[47,-5,4,10,2,0,hi,hip,1],[54,-3,0,6,2,0,front,hip,.31],[62,0,0,0,0,0]]), nod:.3,
    face:[look(0),look(8,{pout:.9}),look(17,{eyes:1,pout:1}),look(29,{pout:1}),
      look(39,{eyes:1,pout:1}),look(50,{pout:.94}),look(62)] },
  { ...short([start,[7,-5,0,11,0,.21,belt,belt],[13,0,-4,-10,-5,1,chest,ear],
    [19,-6,-2,12,-3,.8,chest,front],[23,-1,-3,-5,-4,1,chest,cheek],
    [30,-5,2,11,1,.86,chest,front],[35,-1,3,-4,5,1,chest,cheek],
    [42,-4,2,9,3,.73,chest,front],[50,-2,-1,0,-3,.52,hip,hip],[60,0,0,0,0,0]]),nod:.33,
    face:[look(0),look(7,{grin:1}),look(13,{eyes:1,grin:1}),look(40,{eyes:1,grin:1}),
      look(49,{grin:1}),look(60)] },
  { ...short([start,[5,0,-3,-4,1,.19,hip,hip],[11,-6,4,8,7,.5,cheek,cheek,1,-3],
    [20,-4,2,5,6,.18,cheek,cheek,1,-2],[32,-5,-4,9,-6,.26,cheek,cheek,1,3],
    [42,-4,-4,5,-5,.71,front,cheek,1,4],[49,-5,1,8,1,.31,chest,chest,.45],[60,0,0,0,0,0]]),
    face:[look(0),look(6,{grin:.8}),look(11,{eyes:1,grin:1}),look(18,{eyes:1,grin:1}),
      look(24,{wink:1,grin:1}),look(31,{eyes:1,grin:1}),look(43,{grin:1}),look(59)] },
];
