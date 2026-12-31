// Local metres from the site, +Z towards the square. One host pick selects both sites.
// Bits latch finished controls. Runs are automatic machine passes: "after" is
// the required set of bits, "stage" the number of passes that must already be done.
// Normalized flow for rated shaft speed as each feeder picks up its load.
export const STORE_ROOF = [
  ...[-1,1].map(s=>["fixture",7.45*s,-4.75,10.2,17.5,.32,6.28]),
  ["fixture",0,-9.89,4.7,7.22,.32,6.28], ["fixture",0,3.71,4.7,.62,.32,6.28],
];
export const MILL_DIAL = { x: -7.58, loads: [.23,.51,.82], circuits: ["발전소 조명","수문 조명","모노레일"], width: .22 };
export const TOOL_HINT = {
  wheel: "마우스로 시계 방향 두 바퀴",
  polish: "A D  문지르기    W S  줄 바꾸기",
  pull: "S  손잡이 내리기",
  type: "A D  고르기    S  찍기",
  scan: "A D  선택    W S  올리기 · 내리기",
  balance: "A D  유량을 조절해 초록 칸에 맞추기",
};
export const CUTOFF_LANES = [1,0,2];
// Each gondola is accessible from either side. The tile occupied by the
// product is solid, so a sweep uses its aisle, not the player's trigger area.
export const AISLES = [-7.5,-2.5,2.5,7.5];
const groceries = AISLES.flatMap((x,row)=>Array.from({length:6},(_,i)=>({
  x, z:-8.75+i*1.5, row, y:1.17,
})));
export const LATHE = { pass:28, crush:2.71, seated:3.55 };
export const TIMBER = [-1,1].map(s=>({ x:s*9, z:-4, y:.87, lane:s*.47 }));
// The left press selects a frame of the same roll. The right press
// chooses how to break that story, even when operated by a second player.
// elfriday.webp has 768 × 432 pages. A 276 × 251 photo comes from the
// 3:1 negative on its bottom row. This fraction also sets the film gate.
export const FILM_GATE = 276 / 251 / 3;
// The screens project over the roof. The loading bay and the pavement
// underneath stay at street level, with the same approach on foot.
const tower = { x:12, z:-5.35, width:11.2, sill:8.1, roof:32.8, crown:51.4 };
export const NEWS_TOWER = {
  ...tower, outlet:{ x:3.84, y:tower.roof-1.4, z:tower.width/2+1.4 },
  dispatch:{ x:2.24, y:2.72, z:6.42 },
  start:4.4, stop:7.8, // continuous feed between the air valve opening and the rack shutting
};
export const PRESS_SECONDS = 30;
export const FRONT_PAGES = [
  { photo:"버터", episode:"230번 만의 단맛", titles:[
    "230번 씹은 죄로\n단맛까지 압수",
    "우주식량에서\n단맛 검출",
    "“몇까지 셌더라?”\n버터, 또 한 봉지",
  ] },
  { photo:"하이디", episode:"멜루나의 판결문", titles:[
    "뇌물로 건넨 멜론\n망치로 돌아왔다",
    "멜루나 유죄\n무한 망치질 형",
    "도시락 단독 포착\n본지 기자 볼 뒤에",
  ] },
  { photo:"시온", episode:"사라진 6찬 도시락", titles:[
    "팔 땐 안 오더니\n버린다니 문전성시",
    "전량 폐기 소식에\n뒤늦게 줄 섰다",
    "“제 뒤였잖아요”\n본지 기자 새치기",
  ] },
];
const subjects = FRONT_PAGES.map(page=>page.photo);
const stories = ["특종", "속보", "뒷이야기"];
export const headline = number => FRONT_PAGES[Math.floor(number / 3)].titles[number % 3].replace("\n"," ");

// The dishes and target lamps stand on the same level work floor. The two
// axes command bearing and elevation from the head, not the hand grip.
export const DISH = { y:2.72, rest:.12, pitch:.52 };
export const LINKS = [
  { x:-4.1, bit:1, motion:"west", name:"왼쪽 수신탑 조준", mast:{x:-13.5,y:6.52,z:-9.25} },
  { x: 4.1, bit:2, motion:"east", name:"오른쪽 수신탑 조준", mast:{x:11.5,y:8.85,z:-10.5} },
].map(({ x, bit, motion, name, mast }) => {
  const dx=mast.x-x, elevation=Math.atan2(mast.y-DISH.y,Math.hypot(dx,mast.z));
  return { x, z:1.7, y:.98, bit, motion, name, mast, pan:motion+"Pan", tilt:motion+"Tilt",
    targetX:Math.atan2(dx,-mast.z), targetY:(DISH.rest-elevation)/DISH.pitch,
    gesture:"tune", overviewAngle:-Math.sign(dx)*.24, overlook:-3, direct:true, cue:"tool:radio" };
});

const lights=(x,z,turn)=>["powerTrailer",x,z,4.4,2.18,2.44,turn];
const reels=(x,z,turn)=>["newsprint",x,z,6,2.13,2.28,turn];

export const FIELD_JOBS = [
  {
    id: "statue", partner: "press", name: "수상한 대표 동상 제작",
    brief: "목재를 모아 대표를 조각하고 광장에서 동상을 공개하십시오.",
    steps: ["목재 두 묶음 운반 · 절삭기 시동", "회전대 돌리기 · 양쪽 금박 광내기", "광장에서 동상 공개"],
    site: { panelZ: 4, stock: [["timberBay",4,-12,6,2.24,2.21],lights(-8,11,1),["revetment",9,8,6,1.32,1.88,1]], blocks: [
      ["workshop", 0, 0, 4.8, 3.8, 5],
      ["fixture", 0,-2.115,2.72,.43,1.94],
      ["fixture", 0,-2.2,1.45,.44,.96,1.94], ["fixture", 0,-2.65,1.75,.64,.37,.44],
      ["fixture", -4.8, 0, 1.55, 1.65, 1.9], ["fixture", 4.8, 0, 1.55, 1.65, 1.9],
      ["fixture",0,.86,10.96,1.107,.183,4.955],
      ...[-1,1].map(s=>["fixture",s*5.35,.196,.189,.243,3.1,1.9]),
      ["fixture", 0, 7, .64, .64, 1.3],
      ...TIMBER.map(p=>["fixture",p.x,p.z,2.14,1.3,1.09]),
    ] },
    work: { lathe:LATHE, machine:{x:0,z:0}, finishing: "가림막 걷는 중", result: "수상한 대표 동상 완성", finishSeconds: 2.6, finishCue:"tool:curtain",
      runs: [
        { after: 1, seconds: 25, phases: ["절삭기 시동","전원 공급","절삭기 예열","칼날 회전","절삭 높이 맞춤"], cycles:1, cue: "tool:motor", noise: 48 },
        { after: 33, seconds: LATHE.pass, phases: ["목재 압축","밑동 다듬기","발 조각","다리 조각","허리 조각"], cycles:1, cue: "tool:grind", noise: 58 },
        { after: 16, seconds: 30, phases: ["몸통 조각","팔 조각","얼굴 조각","머리 마무리"], cycles:1, cue: "tool:finishCut", noise: 61 },
        { after: 6, seconds: 27, phases: ["금박 들어 올리기","금박 이송","금박 덮기","금박 압착","가림막 내리기","압착기 복귀"], cue: "tool:gild" },
      ],
      cargo: { goods: TIMBER, bit: 32, goal: 2, capacity: 1, label: "목재", take: "목재 짊어지기", send:"목재 밀어 넣기",
        dock: { x:0, z:-3.55, name:"절삭기 뒤쪽 투입구" }, delivery: "목재 투입", reach:2.32,
        handoff: { motion:"push", seconds:.8, x:0, y:1.18, z:-2.55 },
        pickCue:"tool:timber", depositCue:"tool:hopper" },
      points: [
        { x: -1.28, z: 2.7, bit: 1, motion: "button", name: "절삭기 시동", gesture: "pull", strokes: 1, travel: 1.47, cue: "tool:starter" },
        { x: -4.8, z: 1.5, bit: 2, after: 1, stage:1, motion: "leftFoil", axis:"leftPad", name: "왼쪽 금박 광내기", overviewAngle:1.426, overlook:4, gesture: "polish", strokes: 3 },
        { x: 1.28, z: 2.7, bit: 16, stage: 2, motion: "crank", name: "회전대 돌리기", overviewAngle:1.119, overlook:12, gesture: "wheel", laps: 2 },
        { x: 4.8, z: 1.5, bit: 4, stage: 2, motion: "rightFoil", axis:"rightPad", name: "오른쪽 금박 광내기", overviewAngle:1.426, overlook:4, gesture: "polish", strokes: 3 },
        { x: 0, z: 8.18, bit: 8, stage: 4, motion: "cord", name: "줄 당기기", overviewAngle:1.22, overlook:4, yank:true, seconds:.61, cue:"tool:rope" },
      ] },
  },
  {
    id: "mill", partner: "statue", name: "수력발전소",
    brief: "상류 수문을 열고 밭에 물을 댄 뒤 발전기를 전력망에 연결하십시오.",
    steps: ["취수문 들어 올리기", "밭을 한 곳 골라 물길 열기", "터빈을 돌리고 부하에 맞춰 발전기 출력 조절"],
    site: { offsetZ: 2, panelZ: -2.5, armorLane: [[0, -19.25], [0, -14.25]],
      stock: [["penstocks",6,-12,6,2.4,2.45,1],lights(7.5,-3.85,2)],
      blocks: [["waterworks", -10.3, -8, 5.6, 5, 5], ["fixture",-12.206,-7.3,1.68,2.531,1.378,5],
        ["fixture",0,-5.375,4,2.33,3.75],
        ["fixture",-4.92,-6.2,13.72,.94,.68,5.38], ["fixture",-5.04,-6.15,6.5,.54,.54,2.82],
        ["fixture",0,-6.2,.52,.48,1.9,3.48], ["fixture",-10.3,-6.6,.52,1.26,.83,4.55],
        ["fixture",-9,4.5,4,.59,2.67], ["fixture",9,4.5,4,.59,2.67]] },
    work: { machine:{x:-10.03,z:-6.14}, finishSeconds: 3.1, finishing: "송전선 연결 중", finishCue: "tool:grid",
      result: "수력발전소 가동 완료",
      runs: [
        { after: 1, seconds: 30, phases: ["취수로 개방","수로 채우기","양쪽 수로로 물 보내기","밭 입구까지 물 보내기","수위 안정화"], cycles: 1, cue: "tool:sluice", source:{x:0,z:-4.5} },
        { after: 16, seconds: 30, phases: ["터빈 시동","수차 가속","발전기 가속","발전 전압 상승","발전 전압 안정화"], cycles: 1, cue: "tool:turbine", noise: 54 },
      ],
      dial: MILL_DIAL,
      points: [
        { x: 1.45, z: -3.21, bit: 1, motion:"intake", name: "취수문 올리기", overlook: 18, overviewAngle:1.147, gesture:"wheel", laps:2, travelCue:"tool:rack", cue:"tool:gate" },
        { x: -10.45, z: 5.78, bit: 2, after:1, until:6, motion:"west", name: "당근밭 수문", overlook: 16, overviewAngle:-1.116, gesture:"wheel", laps:2, travelCue:"tool:rack", cue:"tool:gate" },
        { x: 10.45, z: 5.78, bit: 4, after:1, until:6, motion:"east", name: "사탕수수밭 수문", overlook: 16, overviewAngle:1.116, gesture:"wheel", laps:2, travelCue:"tool:rack", cue:"tool:gate" },
        { x: -12.24, z: -4.72, bit: 16, any:6, stage:1, motion: "crank", name: "터빈 유량 밸브 열기", overviewAngle:-1.028, overlook:14, gesture: "wheel", laps: 2 },
        { x: MILL_DIAL.x, z: -4.55, bit: 8, stage: 2, motion: "governor", name: "발전기 부하 받기", overviewAngle:.45, overlook:-6, gesture: "balance", lock: .67, strokes: MILL_DIAL.loads.length, cue: "tool:contact" },
      ] },
  },
  {
    id: "relay", partner: "mill", name: "작전 자료 송신",
    brief: "두 수신탑을 연결하고 빵주에 정찰 자료를 보내십시오.",
    site: { panelZ: 3.5, stock: [["spools",8,8,6,2.1,2.25,1],lights(-2,-10,0),["revetment",-9,8,6,1.32,1.05]],
      blocks: [["relay",0,0,4,4,5],
      ...LINKS.flatMap(({x,mast})=>[["fixture",x,0,1.65,1.65,3.8],["fixture",mast.x,mast.z,1.8,1.8,mast.y+.64]])] },
    steps: ["접시를 각 수신탑의 점멸등에 맞추기", "양쪽 응답 후 중앙 송신 레버 내리기", "빵주 수신 확인"],
    work: { finishSeconds:2.2, finishing:"빵주 수신 중", finishCue:"tool:received", result:"빵주 수신 완료",
      runs: [
        { after:3, seconds:25, phases:["수신탑 연결","왼쪽 신호 확인","오른쪽 신호 확인","주파수 맞춤","빵주 응답 대기"], cue:"tool:sweep" },
        { after:11, seconds:30, phases:["회선 열기","정찰 자료 송신","지형 자료 송신","수신 확인 요청"], cycles:8, cue:"tool:modem", noise:42 },
      ],
      points: [
        ...LINKS,
        { x:0, z:3.5, y:.98, bit:8, stage:1, motion:"crank", name:"중앙 송신 레버 내리기",
          gesture:"pull", direct:true, hint:"S  레버를 내려 송신", overviewAngle:.46, travel:.72, cue:"tool:lever" },
      ] },
  },
  {
    id: "eldmart", partner: "relay", name: "엘드마트 강탈",
    brief: "간식 18개를 싣고 화물 워프까지 운전한 뒤, 짐칸에서 꺼낸 가방을 빵주로 던져 보내십시오.",
    steps: ["진열대를 훑어 간식 담기 · 경보 차단은 선택", "매장 앞 트럭 짐칸에 던져 싣기", "화물 워프로 운전 · 가방 세 개 던져 넣기"],
    site: { panelZ: 6, branch: 125, interior: { x: 0, z: -4.5, w: 24, d: 16, h: 6.28 }, blocks: [
      ["market",0,-13,25,1,6.6], ...STORE_ROOF,
      ...[-1,1].flatMap(s=>[["fixture",3.242*s,-1.05,.78,11.2,1.791,6.6],
        ["fixture",2.398*s,-1.05,.917,11.2,.733,8.189]]),
      ["fixture",0,-1.05,3.906,11.2,.514,8.938],["fixture",0,-1.05,2.453,11.2,.307,9.452],
      ...[-1,1].map(s=>["fixture",s*6.64,s<0?5.27:5.07,5.31,s<0?2.9:2.5,.521,3.422]),
      ["fixture",0,3.75,25,.55,2.05,4.24], ["fixture",-12.25,-4.25,.5,16.5,6.6], ["fixture",12.25,-4.25,.5,16.5,6.6],
      ["fixture",0,3.75,8,.5,6.6], ...[-1,1].map(s=>["fixture",10.9*s,3.75,3.2,.5,6.6]),
      ...AISLES.map(x=>["fixture",x,-5,1.22,9.36,1.8]),
      ["fixture",0,-12,21,1,2.95], ["fixture",0,1.34,3.69,1.36,1.23],
      ...[-1,1].map(s=>["fixture",s*2.111,1.34,.532,1.06,1.23]),
    ] },
    work: { finishSeconds: 2.2, finishing: "빵주에서 간식 받는 중", finishCue: "tool:receipt",
      result: "간식은 빵주로", runs: [],
      cargo: { goods: groceries, bit: 8, capacity: 12, goal: 18, label:"간식", take:"누른 채 매대를 따라 달리기", send:"짐칸에 던져 싣기",
        dock:{ x:0, z:7.28, name:"운반 트럭 짐칸" }, delivery:"실은 간식", reach:3.08, sweep:true, alarm:2,
        handoff: { motion:"toss", seconds:.7, x:0, y:1.2, z:-1.64 },
        escape:{ model:"porter2", x:0, z:11, distance:170, parking:15, reach:8, bundle:6, windup:.34, flight:.62, boxes:6, height:4.38 },
        pickCue:"tool:grab", depositCue:"tool:bag" },
      points: [
        { branch: true, bit: 2, motion:"cutoff", gesture:"scan", name:"경보 차단 (선택)", hint:"A D  불 켜진 칸으로    W S  올리기 · 내리기", lanes:CUTOFF_LANES, travel:1.25, cue:"tool:contact" },
      ] },
  },
  {
    id: "press", partner: "eldmart", name: "낚시성 뉴스 제목 짓기",
    brief: "모나티엄 25 취재 사진을 골라 엘프라이데이 호외를 발행하십시오.",
    steps: ["필름에서 사진 자르기 · 제목 뽑기", "롤러에 잉크를 먹이고 호외 인쇄", "호외를 승강기에 싣고 송출 스위치 켜기"],
    site: { panelZ: 3.7, stock: [reels(-7,9,1),reels(-4,-13,0)], blocks: [
      ["press",0,-3,16,10.8,7.4], ["fixture",tower.x,-3.35,7.2,7.2,tower.sill],
      ["fixture",tower.x,tower.z,tower.width,tower.width,tower.roof-tower.sill,tower.sill],
      ["fixture",tower.x,tower.z,2.6,2.6,tower.crown-tower.roof,tower.roof],
      ["fixture",12,7,3.5,.94,2.52],
    ] },
    work: { edition:4, finishSeconds: 12, finishing: "호외 살포 중", finishCue: "tool:shower",
      cargo: { goods: [{ x:0,z:2.22,y:.918 }], stage:3, bit:32, capacity:1, goal:1, label:"호외", send:"승강대에 호외 놓기",
        take:"호외 묶음 들기", dock:{ x:12, z:1.77, name:"송출탑 승강기" }, delivery:"호외 투입", reach:2.31,
        handoff: { motion:"place", seconds:.6, x:12, y:1.19, z:1.19 }, finishAtDock:true,
        pickCue:"tool:pages", depositCue:"tool:tray" },
      runs: [
        { after: 3, seconds: 25, phases: ["사진판 맞추기","제목판 맞추기","활판 고정","활판 수평 맞춤","인쇄판 장착"], cue: "tool:typeset" },
        { after: 4, seconds: 24, phases: ["롤러에 잉크 펴기","잉크 분포 조정","교정지 급지","교정지 인쇄","교정지 배출","교정지 정렬"], cue: "tool:proof" },
        { after: 16, seconds: PRESS_SECONDS, phases: ["윤전기 가속","호외 연속 인쇄","접지·재단","호외 묶음 정리"],
          cycles: 1, cue: "tool:feed", noise: 57 },
      ],
      result: "호외 발행 완료", points: [
        { x: -3.85, z: 3.5, bit: 1, motion: "subject", place:3, choices: subjects, gesture: "type", name: "취재 사진 자르기", hint:"A D  필름 옮기기    S  자르기", selectCue:"tool:gear", cue:"tool:pages" },
        { x: 3.85, z: 3.5, bit: 2, motion: "story", place:1, choices: stories, gesture: "type", name: "제목 뽑기", hint:"A D  제목 고르기    S  찍기", selectCue:"tool:stamp" },
        { x: -1.34, z: 3.5, bit: 4, stage: 1, motion: "crank", gesture: "wheel", name: "인쇄 롤러 돌리기", ink:true, laps: 2 },
        { x: 1.34, z: 3.5, bit: 16, stage: 2, motion: "cord", gesture: "pull", name: "호외 발행", impression:true, hint:"S  교정지 위로 롤러 내리기", strokes: 1, travel: .85 },
        { x: 12.55, z: 8.18, angle:-.96, bit: 8, after: 32, motion: "switch", name: "송출 스위치 켜기", seconds: .52, cue: "tool:contact" },
      ] },
  },
];
