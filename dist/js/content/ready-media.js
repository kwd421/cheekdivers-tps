import { packed } from "./pack.js";
import planet from "../../assets/props/bread-planet.webp";
import rings from "../../assets/props/bread-ring.webp";
import flightLog from "../../assets/ui-art/captains-log.webp";
import stamp from "../../assets/ui-art/bun-stamp.webp";
import seal from "../../assets/ui-art/mission-imprints.webp";
import descent from "../../assets/ui-art/descent.webp";
import backdrop1 from "../../assets/ui-art/ready-1.jpg";
import backdrop2 from "../../assets/ui-art/ready-2.jpg";
import backdrop3 from "../../assets/ui-art/ready-3.jpg";
import backdrop4 from "../../assets/ui-art/ready-4.jpg";
import statue from "../../assets/ui-art/rr-statue.jpg";
import mill from "../../assets/ui-art/rr-mill.jpg";
import relay from "../../assets/ui-art/rr-relay.jpg";
import eldmart from "../../assets/ui-art/rr-eldmart.jpg";
import press from "../../assets/ui-art/rr-press.jpg";
import bigwood from "../../assets/ui-art/rr-bigwood.webp";
import album from "../../assets/ui-art/rr-support.webp";

// The two destinations are identified in the same order on the deck,
// departure screen, HUD and chart. Nothing here changes a mission pick.
export function sortiePair(kit, pick) {
  const first = kit.jobs.find(job => job.id === pick) ?? kit.jobs[0];
  return [first, kit.jobs.find(job => job.id === first.partner)].filter(Boolean);
}

// The ready room: each seat's card backdrop and colour, and the calls' marks
// (24x24 paths; strike red, supply blue, cover green).
// Place the first pair in the middle columns of the hatch and the squad display.
export const DECK_LINEUP = [2,3,1,4];
export const DECK_STOPS = [
  { tab: "gear", name: "장비고", x:-5.628, z:1.142, angle:1.044, marker:{x:-5.96, y:1.076, z:.95}, shape: "round", radius: 2.08 },
  { tab: "launch", name: "강하구", underfoot: true, x: 0, z: -4.65, marker: {x:1.594, y:.27, z:-3.206}, shape: "round", radius: 2.35 },
  { tab: "briefing", name: "작전대", x:5.628, z:1.142, angle:-1.044, marker:{x:5.96, y:1.064, z:.95}, shape: "round", radius: 2.08 },
];

// Pressurised cabin in metres (+Z aft). One set of footprints serves the
// player, the station routes and the camera. Two faces of the galley are
// separate objects so the aisle between them remains usable.
export const DECK_LAYOUT = [
  {x:0,z:15.53,w:22,d:1.41,height:7},
  {x:-6.114,z:14.64,w:7.87,d:1.861,height:5.21},
  {x:-6.565,z:9.672,w:6.444,d:1.396,height:1.009},
  {x:-4.253,z:9.656,w:1.53,d:1.197,height:2.23},
  {x:-8.556,z:9.657,w:1.768,d:1.054,height:2.585},
  ...[-5.17,-6.699,-8.309].map(x=>({x,z:8.343,w:.831,d:.831,height:.676,shape:"round"})),
  {x:6.54,z:13.86,w:6.078,d:2.211,height:2.193},
  {x:6.54,z:10.366,w:4.519,d:1.731,height:.896},
  ...[-1,1].flatMap(s=>[
    {x:s*10.461,z:3.13,w:1.116,d:24.78,height:8},
    // The tray projects beyond this plinth, above the toes of the operator.
    {x:s*7.432,z:.092,w:7.243,d:2.919,angle:-s*1.044,height:5.633},
    {x:s*9.394,z:-1.078,w:2.527,d:6.611,height:5.324},
    {x:s*3.53,z:-7.62,w:2.558,d:2.558,shape:"round",height:2.183},
  ]),
  ...Array.from({length:11},(_,i)=>{
    const angle=(i-5)*.169;
    return {x:-11.705*Math.sin(angle),z:-.28-11.705*Math.cos(angle),w:2.054,d:2.076,angle,height:2.361};
  }),
];

export const READY_MEDIA = packed("media", "ready", {
  descent, planet, rings, flightLog, stamp, seal,
  // A plump bun with a bakery scarf and two ears of wheat.
  crest: `<svg class="deck-crest" viewBox="0 0 68 54" aria-hidden="true" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="3">
    <path fill="currentColor" d="M11 32Q8 15 26 11Q41 6 52 19C66 36 50 43 32 42Q12 42 11 32Z"/>
    <path class="crust" d="M15 24Q21 12 27 17M24 18Q30 22 28 23M33 12Q41 17 39 19M22 28v2m19-2v2m-13 1q3 4 7 0"/>
    <path fill="#de7246" stroke="#763e30" stroke-width="2" d="M15 38q12 7 32 1l6-2 11 1-6 5 3 6-13-5q-22 6-32-1Z"/>
    <path d="M6 31L4 24m3-5-1-4m49-3 4-5m2 10 5-2"/>
  </svg>`,
  backdrops: [backdrop1, backdrop2, backdrop3, backdrop4],
  jobs: { statue, mill, relay, eldmart, press },
  // Three across, four down. Field photographs share a single download.
  album,
  support: {
    cannaCannon: { frame: 0, tip: () => "냉장고에서 대전차포를 꺼내 직접 사격" },
    sandbag: { frame: 1, tip: c => `폭 ${c.cover.size.w}m, 높이 ${c.cover.size.height}m의 엄폐벽 설치` },
    carrotMortar: { frame: 2, tip: c => `사거리 안의 적을 자동 포격 · ${c.cover.sentry.ammo}발` },
    sionSnipe: { frame: 3, tip: c => `반경 ${c.target.search}m 안에서 가장 큰 적을 저격` },
    sionFleet: { frame: 4, tip: c => `반경 ${c.area}m에 ${c.marks.count}발 포격 후 중앙에 주포 발사` },
    eagleStrafe: { frame: 5, tip: c => `신호기부터 전방 ${c.run.length}m까지 일직선 사격` },
    eagleAirstrike: { frame: 6, tip: c => `신호기 좌우로 황크 ${c.run.count}발 투하` },
    eagleRockets: { frame: 7, tip: c => `반경 ${c.run.search}m에서 적을 찾아 ${c.run.per}발씩 ${c.run.volleys}연사` },
    truckDrop: { frame: 8, tip: () => "4인승 · 짐칸에서 기관총 직접 조작" },
    bigwoodDrop: { image:bigwood, tip: () => "1인승 · 손바닥에 올라타고 직접 걷는 숲의 거인" },
    grandeurDrop: { frame: 9, tip: () => "4인승 · 조수석과 뒷좌석에서 창밖 사격" },
    candyPitcher: { frame: 11, tip: ({cover:{sentry:s}}) => `${s.range}m · ${s.round.grade.name} ${s.ammo}발 · 분당 ${60/s.interval}발 · 피해 ${s.round.damage}` },
    orbital118: { frame: 10, tip: c => `꽂히고 ${c.blasts.seconds}초 뒤 폭발 · 반경 ${c.blasts.blast.radius}m` },
  },
  colors: ["#ffd84d", "#62c7ff", "#ff8f6b", "#d79bff"],
  calls: {
    reinforce: { tone: "supply", path: "M2 10a10 8 0 0 1 20 0H2l7 8h6l7-8M12 10v8M9 18v4h6v-4" },
    resupply: { tone: "supply", path: "M4 9h16v11H4zM8 9V5h8v4M12 11v7M8.5 14.5h7" },
    cannaCannon: { tone: "supply", path: "M2 11h12V8h6v9h-6v-2H8l-2 4H3l1-5H2zM17 8v9" },
    sandbag: { tone: "cover", path: "M3 15h8v5H3zM13 15h8v5h-8zM8 9h8v5H8z" },
    candyPitcher: { tone: "cover", path: "M10 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0Zm0 7a3 3 0 1 1-6 0 3 3 0 1 1 6 0Zm3-5h4m-4 3h4M5 17l-2 4m6-4 3 4m10-10.5a1 1 0 1 1-2 0 1 1 0 1 1 2 0Z" },
    carrotMortar: { tone: "cover", path: "M4.5 7.5 10 4l1.5 2.4L6 10zM7.4 9.3 14 19l4-2.6L11 6.8M11 14.7l4-2.6M16 18l2.5 3.5H21M4 12h6M2 21.5 7 12l4.5 9.5M4 18h5.5M5 3a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0z" },
    sionSnipe: { tone: "strike", path: "M12 2v6M12 16v6M2 12h6M16 12h6M12 5a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM12 11v2" },
    sionFleet: { tone: "strike", path: "M12 2l4 8h-8zM5 10l3 6H2zM19 10l3 6h-6zM12 13v9M5 18v4M19 18v4" },
    orbital118: { tone: "strike", path: "M8 2l4 2 4-2-1 6a5 5 0 0 1 2 4c0 4-3 7-5 7s-5-3-5-7a5 5 0 0 1 2-4zM3 6v6M21 6v6M3 17l4 4M21 17l-4 4M10 22h4" },
    // The Eagles: the plane over its run (bullets, bombs, rockets).
    eagleStrafe: { tone: "strike", path: "M12 2l1.5 4 5.5 3v1.5l-5.5-1.5-.5 3 2 1.5v1l-3-.7-3 .7v-1l2-1.5-.5-3L5 10.5V9l5.5-3zM6 18l2 4M11 18l2 4M16 18l2 4" },
    eagleAirstrike: { tone: "strike", path: "M12 2l1.5 4 5.5 3v1.5l-5.5-1.5-.5 3 2 1.5v1l-3-.7-3 .7v-1l2-1.5-.5-3L5 10.5V9l5.5-3zM5 20h3M10.5 20h3M16 20h3" },
    eagleRockets: { tone: "strike", path: "M12 2l1.5 4 5.5 3v1.5l-5.5-1.5-.5 3 2 1.5v1l-3-.7-3 .7v-1l2-1.5-.5-3L5 10.5V9l5.5-3zM9 17l-2 5M15 17l2 5" },
    // The armed truck: a truck with a gun on its back.
    truckDrop: { tone: "supply", path: "M2 17V11h10V7h5l3 4v6zM14 9v2h4M5 11V8h4l1-3M6 20a2 2 0 1 0 0-.1M17 20a2 2 0 1 0 0-.1" },
    bigwoodDrop: { tone: "supply", path: "M6 9 5 5l4 2h6l4-2-1 4 3 3v6h-4l-1-4-1 7H9l-1-7-1 4H3v-6ZM9 10l1 1m5-1-1 1m-2-4V4l3-2" },
    grandeurDrop: { tone: "supply", path: "M2 16v-5l4-1 3-4h7l3 4 3 1v5h-2m-4 0H8m-4 0H2M6 10h13m-7-4v4M6 18a2 2 0 1 0 0-4 2 2 0 1 0 0 4M18 18a2 2 0 1 0 0-4 2 2 0 1 0 0 4" },
  },
});
