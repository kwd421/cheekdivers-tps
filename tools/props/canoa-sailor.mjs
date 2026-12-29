import { bone, joint, front, side, back, light, white, grey, shadow, gloves, ink, aqua, ice, mix, grad, step, profile,
  min, abs, cos, sin, tau, loft, sweep, loop, net, between } from "./canoa-surface.mjs";

const dark = front(253,484), belt = front(268,462), border = front(247,18);
const satin = front(275,376), choker = front(246,324);
const body = (x, y) => y < 345 ? between("Neck","Chest",step(318,345,y))
  : y < 412 ? between("Chest","Spine1",step(376,412,y))
  : y < 446 ? between("Spine1","Spine",step(412,446,y)) : between("Spine","Hips",step(446,465,y));
const sideOf = k => k > 0 ? "_L" : "_R";

export function skeleton() {
  bone("Face","Head",[0,254,32]);
  for (const k of [-1,1]) {
    const s = sideOf(k);
    bone("Chain"+s,"Forearm"+s,[k*82,457,27]);
    bone("Hem"+s,"Hips",[k*59,451,16]);
  }
  bone("Tail","Hips",[0,492,-30]);
  bone("TailEnd","Tail",[50,568,-119]);
}

function sailorTop() {
  loft([[306,0,14,15,14],[322,0,14,18,16],[327,0,14,22,19],
    [331,0,14,38,24],[337,0,14,48,29],[348,0,15,51,34],[359,0,16,49,39],
    [373,0,18,49,47],[389,0,19,49,43],[406,0,21,48,39],
    [420,0,22,51,42],[438,0,23,58,44],[455,0,22,66,47],[475,0,20,64,48],[478,0,20,1,1]],
    {bind:body,n:32,curve:.88,soft:(x,y)=>step(329,343,y)*step(367,348,y)+step(393,413,y)*step(452,434,y),size:[420,256],paint(x,y,z) {
      const base = mix(light, shadow, .8*step(348,317,y) + .42*step(367,405,y)*step(424,405,y) + .26*step(34,52,abs(x)));
      if (y < 331 || y>441) return base;
      if (z > 20 && abs(x) < 46) {
        const c=front(247+x,y,base);
        if (y>350 && y<394 && abs(x)<44) return c;
        if (abs(x)<4 && y>421 && y<438) return c;
      }
      if (z < 0 && y>357 && y<394 && abs(x)<44) return back(247-x,y,base);
      return base;
    }});
  loft([[313,0,15,18,17],[316,0,15,21,19],[326,0,15,22,20],[329,0,15,19,18]],
    {bind:"Chest", n:20, size:[12,28],paint:(x,y)=>y<318||y>326?border:choker});
  // Separate fitted panels roll forward at the hem. The squared black
  // scallop of the lining between them remains on the torso.
  for(const k of [-1,1]){
    loft([[354,38,42,2,2],[361,33,44,10,9],[372,29,49,18,17],
      [382,25,51,24,18],[390,25,50,24,15],[394,25,50,21,11],[395,25,50,1,1]]
      .map(([y,x,z,w,d])=>[y,k*x,z,w,d]),
    {bind:"Chest", n:16,caps:[0],size:[202,110],paint(x,y,z) {
      const c=front(247+x,y,satin);
      const seam = Math.max(step(376,382,y)*step(69,47,z), step(390,393,y));
      if (c[1]<160) return y>391 || (y<388 && abs(x)<41) ? ink : satin;
      return mix(c, shadow, .5*seam);
    }});
  }
  const hem=(u,t,d)=>{
    const a=(u-.5)*tau, ripple=cos(a*12);
    return [sin(a)*(48+t*(6+3*ripple)-d),391+t*(16+1.5*sin(a*9)),18+cos(a)*(46+t*(5+3*ripple)-d)];
  };
  // Rows 3 and 4 turn the hem inward at the same height before the lining rises.
  net(72,5,(u,v)=>hem(u,min(1,v/.6,(1-v)/.2),step(.6,.8,v)*4),
    {bind:"Chest",size:[318,48],paint(x,y,z,u,v) {
      if (v>.55 || v<.085) return mix(ink,shadow,.27);
      const ripple = cos((u-.5)*tau*12);
      return mix(satin, shadow, .54*step(.6,-.76,ripple) + .38*step(.22,0,v));
    }});
  for(const k of [-1,1]){
    sweep([[0,396,69,1],[6*k,402,71,5],[10*k,413,73,9],[12*k,417,72,9],[12*k,419,70,1]],
      {bind:body,n:10,caps:[0,1],size:[80,62], paint:(x,y)=>front(247+x,y,light)});
  }
  loop([0,396,71],[4,0,0],[0,4,0],1.9,{bind:"Chest",paint:choker,count:10});
}

function arm(k) {
  const s=sideOf(k), upper="UpperArm"+s, fore="Forearm"+s, hand="Hand"+s;
  // The sleeve is a separate sweep. Let its cap move with the shoulder.
  // Blend around the elbow at ring 5, never across a tilted cross-section.
  const A=joint(upper),B=joint(fore),C=joint(hand);
  const along=(a,b,t,r,d=r)=>[...mix(a,b,t),r,d];
  const armBones=(x,y,z,ring)=>between(upper,fore,step(2.5,7.5,ring));
  sweep([along(A,B,-.18,.7),along(A,B,-.1,11),along(A,B,.03,15),along(A,B,.26,16),
    along(A,B,.65,17),along(A,B,1,17),along(B,C,.33,17.5),along(B,C,.69,18),along(B,C,1,17),along(B,C,1.08,.4)],
    {n:16,bind:armBones,soft:(x,y)=>step(432,401,y),size:[114,138],paint(x,y,z,u,v){
      const outer=(abs(x)-68)-(y-410)*.63;
      const edge=422+.072*(outer-18)**2;
      return y>edge ? gloves : mix(light, shadow, .5*step(23,-5,z) + .22*step(416,448,y));
    }});
  sweep([[.69,.5],[.75,22],[.78,25.5],[1,26],[1.06,25],[1.09,22],[1.11,.4]].map(([t,r])=>along(B,C,t,r)),
    {n:20,bind:fore,size:[110,50],paint(x,y,z,u,v){
      if(v<.21 || v>.8)return ink;
      const stripe = .5+.5*cos(3*tau*u + 1.9);
      return mix(mix(grey,ink,.19),light,step(.1,.91,stripe));
    }});
  // Four illustrated digits. The common pinky chain is retained for clip compatibility.
  const paint=(x,y,z)=>mix(gloves,border,.45*step(508,532,y));
  const knuckles=joint("Middle1"+s);
  sweep([[0,13,14],[.22,15,18],[.54,17,21],[.9,15,20],[1.09,12,19],[1.17,5,17],[1.2,.6,.7]]
    .map(([t,r,d])=>along(C,knuckles,t,r,d)),{axis:[0,0,1],n:14,bind:hand,size:[20,28],paint});
  for (const digit of ["Thumb","Index","Middle","Ring"]) {
    const names=[1,2,3,4].map(i=>digit+i+s),[a,b,c,end]=names.map(joint);
    const r=digit==="Thumb"?8:6.5;
    sweep([along(a,b,-.38,3),along(a,b,0,r),along(a,b,.55,r),along(b,c,0,r),
      along(b,c,.55,r),along(c,end,0,r),along(c,end,.69,.94*r),along(c,end,1,.66*r),along(c,end,1.19,.5)],
      {n:8,size:[12,16],paint,bind:(x,y,z,j)=>j<4?between(names[0],names[1],step(1,4,j)):between(names[1],names[2],step(4,6,j))});
  }
  // Alternating planes interlock. Round the corners enough to clear the inner tube at 12 segments.
  for(let i=0;i<3;i++) {
    const across=i%2?[2*k,0,7]:[7*k,0,0];
    loop([82*k,466+14*i,27],across,[0,10,0],2.75,
      {round:.5,bind:"Chain"+s,paint:(x,y,z,u)=>mix(ink,white,.82*step(.15,.87,abs(cos(u*tau)))),count:12});
  }
}

function pants() {
  loft([[452,0,21,55,43],[462,0,20,67,50],[477,0,20,71,54],[500,0,19,67,51],[510,0,19,47,47],[516,0,19,16,23],[517,0,19,.1,.1]],
    {bind:"Hips",n:28,curve:.9,size:[180,84],
      warp:(x,y,z,s)=>[x,y-abs(s)*14*step(480,512,y),z],
      paint(x,y,z){return mix(dark,border,.5*step(485,520,y));}});
  loft([[435,0,21,62,47],[436,0,21,69,53],[438,0,21,70,54],[454,0,21,71,54],
    [456,0,21,69,53],[457,0,21,60,46]],
    {bind:"Hips",n:32,warp:(x,y,z)=>[x*(.91+.07*step(-55,50,x)),y+9+.16*x,z-.035*x],size:[400,64],
      paint(x,y,z,u,v) {
        if(v>=.23 && v<=.73) return mix(belt,dark,.45+.3*sin(u*88));
        const hem = v < .5 ? front(271.5,451.5) : front(271.5,470.5);
        return mix(hem,border,step(.015,.058,min(abs(v-.23),abs(v-.73))));
      }});
  loop([0,458,76],[12,2,0],[0,13,0],3.3,
    {bind:"Hips",n:8,count:22,size:[24,94],paint:(x,y)=>mix(grey,light,.55+.4*sin(y*.23))});
  sweep([[4,457,77,1],[7,458,78,7],[21,460,77,7],[29,462,75,7],[34,463,73,2]],
    {bind:"Hips",paint:belt,n:8,caps:[0,1]});
}

function panels(k) {
  // Open-front skirt. Each folded hem point [x, y, z] runs up to the
  // belt on a separate bias. The hem turns under to a darker lining.
  const hem = [
    [56,556,79],[74,546,78],[89,536,72],[99,530,63],[101,530,59],[100,534,55],
    [92,547,43],[95,546,38],[109,534,25],[120,524,15],[122,520,10],[118,518,6],
    [110,525,-4],[108,530,-14],[112,536,-28],[116,533,-36],[117,528,-42],[109,521,-50],
    [103,514,-58],[98,517,-63],[95,523,-67],[99,537,-73],[92,546,-78],[75,556,-83],[58,564,-79]
  ];
  const rows = [[0,0],[.06,1],[.39,1],[.78,0],[.985,0],[1,-1],[.995,-3],[.65,-3],[0,-3]];
  net(hem.length-1,rows.length-1,(u,v)=>{
    const [x,y,z] = profile(hem,u), [t,roll] = profile(rows,v), a = .56 + u*2.04;
    const w = (1-t)*67+roll, d = (1-t)*54+roll;
    const top = 447 + 7*k*sin(a) - 4*step(.86,1,u) - 5*step(.14,0,u);
    const drop = k<0 ? 17*step(.35,0,u) : 0;
    return [k*(w*sin(a)+t*x), top+t*(y-drop-top), d*cos(a)+t*z+(1-t)*20];
  },{reverse:k<0,wrap:false,bind:(x,y)=>between("Hips","Hem"+sideOf(k),step(453,530,y)),
    size:[226,162],paint(x,y,z,u,v){
    if (v>.637) return mix(grey,ink,.42);
    if (u<.017||u>.983||v>.604||v<.031) return ink;
    const crease = Math.max(step(.115,.016,abs(u-.241)),step(.085,.02,abs(u-.55)),step(.092,.015,abs(u-.817)));
    const base = mix(satin, grey, .08+.76*crease + .11*step(.27,.06,v));
    if (u<.19 || u>.85) {
      const row=(y-520)/14,col=x/15+.5*(Math.round(row)%2);
      const d=Math.hypot(row-Math.round(row),col-Math.round(col));
      return mix(base,mix(front(330,524),grey,.39),step(.49,.42,d)*step(480,522,y));
    }
    return base;
  }});
}

function leg(k) {
  const s=sideOf(k);
  loft([[460,42,19,12,15],[472,41,20,30,35],[494,40,19,37,40],[518,40,19,33,36],
    [553,40,18,32,34],[580,41,16,32,33],[603,43,14,33,33],[621,43,14,33,32],
    [646,42,14,30,29],[666,40,15,27,28],[679,39,16,26,26],[682,39,16,24,25],[684,39,16,1,1]]
    .map(([y,x,z,w,d])=>[y,x*k,z,w,d]),
    {n:20,caps:[1],soft:()=>1,bind:(x,y,z)=>y<619?between("Thigh"+s,"Calf"+s,step(548,596,y))
      : y<665?between("Calf"+s,"Foot"+s,step(625,665,y)):between("Foot"+s,"Toe"+s,step(14,37,z)),size:[64,188],paint(x,y,z){
      const base=grad([[490,shadow],[546,light],[618,light],[668,front(201,670)],[684,aqua]],y);
      const c=front(247+40*k+(x-40*k)*.44,min(y,678),base);
      return mix(mix(base,c,.72*step(540,585,y)),shadow,.4*step(561,510,y) + .2*step(580,660,y)*step(26,-4,z));
    }});
}

function tail() {
  // Curled away from the body. The tip points to sheet-right in front.
  sweep([[0,484,-17,.2],[0,489,-33,27,25],[5,498,-55,37,32],
    [13,517,-77,38,34],[25,541,-96,35,32],[46,559,-115,31,27],[67,575,-136,25,22],
    [91,582,-153,19,15],[112,584,-169,13,12],[133,580,-181,7],[148,572,-188,.4]],
    {axis:[1,0,0],caps:[1],smooth:true,soft:"hair",bind:(x,y,z)=>between("Tail","TailEnd",step(87,148,-z)),n:16,size:[162,186],
      paint(x,y,z,u,v) {
        const base=grad([[0,ice],[.3,aqua],[.63,ice],[.8,white],[1,aqua]],v);
        const curve = .515 + .055*sin(v*5.8);
        const enamel = side(238+v*36,493+v*66,base);
        const sheen = step(.16,.2,v)*step(.59,.43,v)*step(.058,.027,abs(u-curve));
        return mix(mix(base, enamel[1]<198 ? base : enamel, .18), back(262,512), sheen);
      }});
}

export function sailor() {
  for (const k of [-1, 1]) arm(k);
  sailorTop(); pants(); tail();
  for (const k of [-1, 1]) { panels(k); leg(k); }
}
