import { eyes, sockets } from "./canoa-eyes.mjs";
import { bone, between, front, back, white, light, grey, ink, shadow, ice, mix, step, grad,
  max, abs, tau, cos, sin, power, profile, net, loft, sweep, loop } from "./canoa-surface.mjs";

const head = "Head";
const strand = (x, y) => grad([[141, white], [200, [215,232,250]], [255, [248,254,255]], [329, [161,226,240]], [357, ice]], y);
const clean = (c, fallback, threshold = 160) => !c || c[1] < threshold ? fallback : c;

export function face() {
  // Slightly flattened planes for the eyes. The sides turn back at the
  // cheeks and the last three rings roll in to a short chin.
  const surface = loft([[131,0,16,2,2], [151,0,24,66,54], [188,0,26,91,76], [214,0,24,98,87],
    [239,0,23,99,89], [253,0,22,100,86], [266,0,19,101,88], [273,0,19,101,93],
    [279,0,18,102,98], [287,0,18,100,95], [296,0,19,95,90], [304,0,20,85,81],
    [310,0,21,69,68], [316,0,22,42,47], [318,0,22,22,26], [319,0,22,1,1]], {
    n: 64, curve: .91, bind: "Face", soft: "face", size: [944, 288], sockets,
    paint(x, y, z) {
      // Milk-white in the centre, blue under the fringe, warm near the chin.
      return grad([[195, [214,217,234]], [234, [241,236,244]], [258, [251,248,251]],
        [278, [255,252,247]], [305, [255,247,241]], [320, [239,224,236]]],y);
    }
  });
  eyes(surface);
  // The corners stay pinned to the cheek. Lower the centre over the curved
  // chin and reveal the teeth only for the clenched grin in the shot take.
  bone("Mouth","Face",[0,288,111]);
  bone("Teeth","Face",[0,288,111]);
  const edge = a => 285.7 + 2.2*sin(Math.PI*abs(a)) - .75*a;
  const gap = x => .02 + .98*(1-(x/12.5)**2)**.78;
  net(24,10,(u,v)=>{
    const a = 2*u-1, x = 12.5*a, y = edge(a)+v*(.42+2.28*gap(x));
    return [x,y,surface(x,y)+1.55];
  }, {wrap:false, size:[104,72],bind:(x,y,z,r)=>between("Face","Mouth",r*.1*gap(x)),
    paint:(x,y,z,u,v)=>{
      const lip = step(.08,.18,v)*step(.94,.79,v)*step(11,8,abs(x));
      return mix(ink,mix([55,55,71],[127,128,149],step(.48,.69,v-.07*(x/9)**2)),lip);
    } });
  net(20,3,(u,v)=>{
    const x = 10*(2*u-1), y = edge(x/12.5)+.62+v*1.45;
    return [x,y,surface(x,y)+2.63];
  }, {wrap:false, size:[104,32],bind:(x,y,z,r)=>between("Teeth","Mouth",(.12+.19*r)*gap(x)),
    paint:x=>mix([247,241,233],ink,step(.92,.27,abs(abs(x)-3.55)))});
}

// Restore the v6 paint edges lost to the two bilinear sampling steps.
// Constrain every channel to its source neighbourhood to avoid light halos.
function detail(x, y, fallback) {
  const c = front(x,y);
  if (!c) return fallback;
  const a = front(x-1,y,c), b = front(x+1,y,c), d = front(x,y-1,c), e = front(x,y+1,c);
  return c.map((v,i) => {
    const edge = v + .24*(4*v-a[i]-b[i]-d[i]-e[i]);
    return max(Math.min(v,a[i],b[i],d[i],e[i]), Math.min(edge,max(v,a[i],b[i],d[i],e[i])));
  });
}

function cap() {
  const head = "Hat";
  bone(head,"Head",[0,154,-12]);
  const peaks = [[18,.02], [19,9], [24,23], [34,42], [50,64], [68,85], [89,105],
    [112,126], [137,145], [156,157], [166,169], [178,185], [190,199], [197,204], [202,205]];
  // A sloping crown flares into the low back of the cap. Front edge
  // arches up above the fringe. The polka dot band turns under the brim.
  const rim = (a, y, r) => {
    const c = cos(a), f = max(0, c), b = max(0, -c), t = (y - 18) / 184;
    return [r * sin(a), y + powMix(t, f, b), -21 - 9 * t + r * (.52 + .18 * b) * c];
  };
  const powMix = (t, f, b) => 13 * t ** 2 * b ** 2 - 120 * t ** 1.37 * f ** 2.92;
  const seam = (u, v) => rim(tau * (u - .5), ...profile(peaks, v));
  net(48, peaks.length - 1, seam, { bind: head, size: [768, 280], paint(x, y, z, u, v) {
    const a = (u - .5) * tau, f = max(0, cos(a));
    const cTop = back(247 + x * .67, max(32 + abs(x) * .7, y - 6), white);
    const crown = mix(clean(cTop, white, 198), grey, .1 + .19 * step(119,216,y));
    const arc = y - 42 - x*x*.0043;
    const sheen = mix(white, shadow, step(-16, 1, arc)*step(34, 0, arc));
    return mix(crown, sheen, step(.34, .95, f));
  } });
  const lip = [[0,0], [.045,1], [.17,4], [.51,17], [.84,35], [.97,47], [1,52]];
  const band = (u, v) => {
    const a = tau * (u - .5), [t,d] = profile(lip, v), [x,y,z] = seam(u, 1);
    const rear = max(0,-cos(a));
    return [x - d * sin(a), y + t * (54 + 45 * rear**2 - 16 * max(0, cos(a))), z - d * cos(a) * (.73 + .46*rear)];
  };
  net(48, lip.length - 1, band, { bind: head, size: [1320, 184], paint(x, y, z, u, v) {
    const rear = max(0, -cos((u - .5) * tau));
    const stripe = 202 + 57 * rear**2;
    if (rear > .05 && y < stripe) return mix(white, shadow, .24 + step(211,260,y)*.36);
    const row = (y - 284) / 18;
    const col = u * 41 + (Math.round(row) % 2) * .5;
    const dot = Math.hypot(row - Math.round(row), col - Math.round(col));
    const c = cos((u-.5)*tau), lit = step(-.14, .46, c);
    const base = mix(mix(back(248, 266),ink,.09), mix(front(419,200),shadow,.43), lit);
    const polka = mix(back(248, 281), front(412, 220), lit);
    const under = step(245, 248, y + 46*(abs(x)/205)**3.3) * step(-.16,.04,c);
    return mix(mix(base, polka, step(.438, .382, dot)), front(412,234), under);
  } });
  net(48, 3, (u, v) => {
    const [x,y,z] = band(u, 1);
    return [x * (1 - v * .999), y + v * (236 - y), z * (1 - v * .999)];
  }, { bind: head, paint: front(407,231) });
  // Narrow sculpted forehead band.
  net(36, 7, (u, v) => {
    const a = (u - .5) * tau, c = cos(a), t = max(0, c), [yy,w,d] = profile([
      [12,101,100],[2,106,105],[0,110,108],[4,112,111],[33,114,116],[39,113,115],[40,111,111],[38,104,103]], v);
    return [w * sin(a), 200 + yy - 120 * t ** 1.58, -27 + d * c];
  }, { bind: head, size:[524,64], paint(x,y,z,u,v) {
    const c = front(247 + x, y, grey);
    const shade = grad([[0, grey], [.2, light], [.42, white], [.68, grey], [1, shadow]], (x + 119) / 238);
    return (v > .81 || v < .32) ? ink : mix(clean(c, shade, 158),shade,.45);
  } });
}

function locks() {
  // The interior stays blue under the pearly outer edge. Keep the large
  // broken reflections on the rolled fringe clear of the moving sky band.
  const frost = [183,210,232], glass = [249,255,255];
  function highlight(c,x,y) {
    const drop = (a,b,w,h) => ((x-a)/w)**2 + ((y-b+.24*(x-a))/h)**2;
    const glint = Math.min(drop(-23,150,11,9), drop(-29,155,7,6),
      drop(-17,152,7,6), drop(10,151,4,6), drop(27,145,1.65,2.2));
    return mix(c,glass,step(1.23,.76,glint));
  }
  // Rear hair cap, two distinct temple locks and a folded fringe.
  loft([[117,0,2,5,5],[124,0,5,46,67],[143,0,3,83,97],[178,0,0,108,101],
    [217,0,-7,115,98],[256,0,-14,114,89],[289,0,-14,105,70],[308,0,-18,81,51],
    [318,0,-20,32,25],[319,0,-13,2,2]],
    { n:32, bind:head, soft:"hair", size:[128,96], paint:(x,y,z)=>mix(strand(x,y),grey,.28*step(62,-23,z)) });
  for (const k of [-1, 1]) {
    const lock = k < 0 ? "Lock_R" : "Lock_L";
    bone(lock,head,[k*100,229,21]);
    loft([[132,42,61,4,4],[146,61,52,21,24],[163,76,44,29,32],[188,91,33,24,36],
      [210,96,29,19,34],[231,100,24,18,32],[254,103,16,18,28],[279,102,14,17,25],
      [303,99,19,15,24],[324,92,27,12,18],[341,84,35,8,12],[351,77,39,4,6],[355,73,42,1,1]]
      .map(([y,x,z,w,d])=>[y,k*x,z,w,d]), {
      n: 18, bind:(x,y)=>between(head,lock,step(214,307,y)), soft:"hair", size: [176,240], paint(x,y,z,u) {
        const a = sin(u*tau), border = step(.76,.99,abs(a));
        const flare = step(2.4,.42,((a+.34*k)/.115)**2+((y-242+10*a)/28)**2);
        const base = mix(strand(x,y),frost,border*.75);
        return mix(base,glass,.68*flare+.25*step(279,323,y)*step(.5,.94,k*a));
      }
    });
  }
  loft([[126,-17,91,8,7],[132,-34,94,31,12],[146,-46,96,36,17],[164,-54,92,36,22],
    [184,-66,83,25,20],[207,-75,86,14,16],[230,-75,89,4,6],[243,-74,89,.3,.4]],
    { bind:head, n:16, soft:"hair", size:[152,152], paint:(x,y,z,u)=>{
      const c = mix(strand(x,y),frost,step(.57,.94,abs(sin(u*tau)))*.71);
      return mix(c,glass,step(1.25,.75,((x+66)/6)**2+((y-156+x*.04)/8)**2));
    } });
  loft([[132,24,78,5,7],[144,42,73,24,14],[160,58,70,22,14],[178,70,66,16,14],
    [192,75,70,8,8],[208,84,62,.4,.5]],
    { bind:head, n:14, soft:"hair", size:[96,96], paint:(x,y,z,u)=>
      mix(strand(x,y),frost,step(.48,.99,abs(sin(u*tau)))*.69) });
  // A rolled forelock with two oval marks. The bottom narrows into two
  // points at different heights, with a short inward crease between them.
  const rows = [[119,4,86,3],[121,21,87,9],[128,35,91,14],[142,46,95,19],
    [162,51,102,21],[192,51,108,21],[212,48,113,19],[231,42,116,16],[235,39,117,12],[233,33,116,5]];
  net(40,rows.length-1,(u,v)=>{
    const [y,w,z,d] = profile(rows,v), a = tau * (u-.5);
    const x = power(sin(a),.83)*w;
    const fold = 27 * step(8,0,abs(x-1.7)) * step(.58,.91,v);
    return [x - fold * .15,y-fold,z + power(cos(a),.78)*d - x*x*.0035];
  }, {bind:head, soft:"hair", size:[448,256],paint(x,y,z,u,v) {
    const base = grad([[128,[226,232,246]],[146,[237,246,254]],[172,[215,234,247]],
      [201,[160,221,240]],[221,[177,235,245]],[235,[199,249,248]]],y+.0027*x*x);
    if (v>.87 && z>106) return mix([140,194,216],ice,step(.98,.875,v));
    if (z<101 || y<123) return base;
    if (abs(x)>14 && abs(x)<45 && y>204 && y<228) {
      const d=abs(x)-29, e=Math.hypot(d/10.5,(y-216+d*.2)/5.9);
      const mark = mix(front(215.5,216.5),front(215.5,210.5),step(.78,.92,e));
      return mix(mark,base,step(1.07,1.21,e));
    }
    return highlight(mix(base,frost,.63*step(36,51,abs(x))),x,y);
  }});
}

function pigtail(k) {
  const model = path => path.map(([x,y,z,w,d])=>[k*x,y,z,w,d??w]);
  const tuft = k < 0 ? "Tuft_R" : "Tuft_L", tip = tuft + "Tip";
  bone(tuft,head,[k*142,269,-22]);
  bone(tip,tuft,[k*158,300,-76]);
  const spray = (x,y,z) => z > -61 ? between(head,tuft,step(-18,-61,z)) :
    between(tuft,tip,step(-61,-113,z));
  // Bands and the loose split ends swept toward the back of the hat.
  const main = (path, n=10) => sweep(model(path), { bind:spray, n, soft:"hair", smooth:true, size:n===16?[120,148]:[76,102], paint(x,y,z) {
    const base = grad([[252, shadow],[287, ice],[329,[143,220,244]],[362,[184,247,238]]], y);
    const ref = detail(247+x, y, base);
    return mix(base, clean(ref,base,205), .38);
  } });
  loft([[240,136,3,1,1],[242,136,3,9,12],[246,137,2,17,18],[252,138,0,22,21],
    [266,139,-20,24,27],[282,138,-44,22,23],[289,138,-52,13,11]]
    .map(([y,x,z,w,d])=>[y,k*x,z,w,d]),
    {bind:head, n:18, size:[72,48], paint:(x,y,z,u,v)=>mix(shadow,ink, .18+.14*cos(u*tau))});
  main([[136,256,-8,1,1],[139,261,-10,14,19],[143,274,-15,20,25],[146,290,-47,23,27],
    [157,305,-78,26,23],[173,317,-103,23,18],[191,319,-115,14,13],[199,314,-122,6,7],[202,309,-125,.5,1]],16);
  main([[145,282,-47,7],[165,289,-64,17],[187,299,-104,15],[201,298,-126,10],
    [208,285,-135,6],[215,276,-143,4],[223,275,-148,3],[229,280,-152,.5]]);
  main([[167,305,-94,8],[184,324,-106,14],[194,336,-116,8],[205,336,-124,5],[210,333,-130,.5]]);
  main([[147,292,-55,8],[153,313,-69,17],[164,336,-93,13],[164,351,-105,8],[158,359,-112,.5]]);
  main([[151,301,-55,8],[147,319,-63,20],[137,336,-83,14],[124,337,-79,7],[114,332,-76,.6]]);
}

export function headwear() {
  cap();
  locks();
  for (const k of [-1,1]) pigtail(k);
  anchor();
}

function anchor() {
  const head = "Hat";
  // The right-hand ribbon is pinched into the band under a glazed badge.
  loft([[96,154,21,1,1],[101,144,20,15,12],[113,134,20,25,19],[128,125,22,32,21],
    [147,129,22,38,24],[159,139,20,32,23],[173,145,20,19,17],[188,148,23,2,2]], {
    n:18, bind:head, size:[234,142],warp:(x,y,z)=>[x,y,z-(x-138)*.22],
    paint(x,y,z) {return clean(detail(247+x,y),white,180);}
  });
  const hard = front(340, 119), bronze = front(321,128);
  const anchorInk = (x,y,z) => {
    const c=front(x+247,y,hard);
    return c[1]<155?detail(x+247,y,hard):hard;
  };
  const zAt = x => 79-(x-95)*.6;
  const mk = rows => rows.map(([x,y,w,d])=>[x,y,zAt(x),w,d]);
  // Cast anchor, with two flukes, stock and shank.
  sweep(mk([[82,192,.8],[88,194,6],[95,204,9],[112,211,10],[129,203,9],[139,189,7],[141,177,.6]]),
    {bind:head,size:[96,120],paint:anchorInk});
  for (const blade of [[[80,202,.5],[84,192,7],[85,185,5],[96,190,.4]],[[130,190,.5],[139,181,7],[141,174,4],[149,185,.5]]])
    sweep(mk(blade), {bind:head,size:[48,60],paint:anchorInk});
  sweep(mk([[106,167,4],[109,182,5],[112,201,8],[113,217,2]]), {bind:head,size:[60,80], paint:anchorInk});
  loop([108,170,zAt(108)+3],[10,0,-5],[0,9,0],3,{bind:head,paint:bronze});
  loop([101,148,zAt(101)+3],[10,0,-7],[7,21,0],3.5,{bind:head,paint:grey});
  loop([97,139,zAt(97)+2],[4,0,6],[7,16,0],3.2,{bind:head,paint:bronze});
  // The upper crest curls away from the badge.
  sweep([[80,83,48,18],[74,72,39,14],[75,61,27,13],[82,51,22,9],[89,49,19,6],[94,50,16,1]],
    {bind:head, n:12, size:[132,64], paint:anchorInk});
  loft([[74,78,99,2,2],[77,78,99,16,14],[85,78,99,28,23],[101,78,99,35,26],
    [119,78,99,32,25],[132,78,99,24,16],[138,78,99,12,12],[139,78,99,1,1]],
    {bind:head, n:24,size:[320,172], warp:(x,y,z)=>[x,y,z-37-(x-78)*.52+(y-100)*.44],
      paint(x,y,z) {
        const c=detail(247+x,y,hard);
        return (y<80 || y>135) && c[0]>180 ? hard : c;
      }
    });
  for (const [x,y,w] of [[48,91,6],[49,130,9],[71,138,10],[96,132,10],[115,117,9],[109,89,6]]) {
    loft([[-1,.1],[-.6,.85],[0,1],[.65,.78],[1,.1]].map(([t,k])=>[y+t*w,x,69-(x-78)*.52+(y-100)*.44,k*w,k*w]),
      {n:10,bind:head,size:[20,20],paint:anchorInk});
  }
}
