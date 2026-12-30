import { groundDistance, shapeOverlaps } from "../../engine/areas.js";
import { chassisPoint, vehicleHp } from "../game/vehicle-drive.js";

// A bit identifies a physical bundle on a shelf. The host moves it between
// that shelf, one carrier and the dock. No individual item bodies or RPCs.
export function siteCargo(spec, origin, warp, yard) {
  if (!spec) return null;
  const at = item => ({ ...item, x:origin.x+item.x, z:origin.z+item.z });
  const area = spec.sweep ? { shape:"box", w:spec.reach*2, d:1.64 } : { shape:"round", radius:spec.reach };
  const goods = spec.goods.map((item,i)=>({ ...at(item), ...area, flag:1<<i, name:spec.take }));
  const dock={ shape:"round", radius:1.72, ...at(spec.dock) };
  const cargo={ ...spec, goods, dock, contact:at(spec.handoff), loads:[0,0,0,0], saved:0, taken:0 };
  if (spec.escape) {
    cargo.home={ ...at(spec.escape), shape:"round", radius:1, yaw:0 };
    cargo.warp={ ...warp, name:"빵주 화물 워프", shape:"round", radius:spec.escape.reach };
    if (yard) cargo.yard = { ...origin, ...yard, shape: "box" };
    if (yard?.turn) cargo.turn=at(yard.turn);
    cargo.parking={...warp,shape:"round",radius:spec.escape.parking};
    cargo.sent=cargo.unloaded=0;
    cargo.flights=[null,null,null,null];
  }
  return cargo;
}

// Binding by the original bay happens once. A support truck that comes by
// later can never claim the cargo or take this truck's place on a guest.
export function bindHauler(c,mode) {
  c.truck=mode.vehicles?.findIndex(v=>!v.deployCall && v.spec.drivable && shapeOverlaps(c.home,v)) ?? -1;
  const v=mode.vehicles?.[c.truck];
  if (!v) return;
  const y=mode.floorAt(c.warp.x,c.warp.z).y;
  c.warp.minY=y-3; c.warp.maxY=y+3;
  c.home.y=mode.floorAt(c.home.x,c.home.z).y;
  c.home.yaw=v.yaw;
  syncBed(c,v);
}

// Both local interaction and authoritative boarding read these restrictions.
// The last bag frees the cab at deposit, and the bed at pickup.
function syncBed(c,v) {
  v.loading=units(c.saved)<c.goal;
  v.bedLoaded=c.saved!==c.unloaded;
  v.collider.invulnerabilityLeft=v.loading ? Infinity : 0;
}

export function tailgate(c,v) {
  const dock=chassisPoint(v,0,.8,-v.spec.d*.5-.32,c.dock);
  dock.minY=dock.y-2;
  dock.maxY=dock.y+.82;
  return dock;
}

export function haulCargo(w,runtime,dt) {
  const {mode}=runtime;
  const c=w.cargo, v=mode.vehicles?.[c.truck];
  if (!v) return;
  syncBed(c,v);
  if (v.loading && v.body?.inWorld && (Math.abs(v.x-c.home.x)>.08 || Math.abs(v.z-c.home.z)>.08 ||
      Math.abs(v.yaw-c.home.yaw)>.04)) v.body.system.place(v.body,c.home);
  tailgate(c,v);
  const driver=v.occupants[0];
  c.driving=!!(driver && !v.boarding[0] && !driver.dead && !driver.extracted && !v.broken && vehicleHp(v)>0);
  if (v.loading) return;
  // Crossing the actual lot boundary commits this load. A wreck inside
  // the yard or after parking still has a usable tailgate.
  if (!c.departed && c.yard && !shapeOverlaps(c.yard, v)) c.departed = true;
  if (c.departed && !c.arrived && (v.broken || vehicleHp(v) <= 0)) {
    w.failed = true;
    return;
  }
  const close=shapeOverlaps(c.parking,v);
  if (close && c.driving && !c.arrived) {
    c.arrived=true;
    runtime.machineSound(c.warp,"tool:dispatch");
  }
  c.parked=v.broken || c.arrived && close && Math.abs(v.speed)<=1;
  // A released bag finishes even when its thrower is hit or gets back in.
  for (let i=0;i<c.flights.length;i++) {
    const flight=c.flights[i];
    if (!flight || (flight.t+=dt/c.escape.flight)<1) continue;
    c.sent|=flight.load;
    c.flights[i]=null;
    runtime.machineSound(c.warp,"tool:parcel");
    if (c.sent===c.saved) w.mask|=c.bit;
  }
}

export function units(bits) {
  let count=0;
  for (let v=bits; v; v&=v-1) count++;
  return count;
}

export function releaseLoads(cargo, players) {
  for (let i=0;i<players.length;i++) {
    if (!cargo.loads[i] || !(players[i].dead || players[i].extracted)) continue;
    // An interrupted run never strands a required object on an inaccessible slope.
    const held=cargo.loads[i];
    if (cargo.escape && held&cargo.saved) cargo.unloaded &= ~held;
    else cargo.taken &= ~held;
    cargo.loads[i] = 0;
  }
}

export function packSnapshot(out, cargo, runtime) {
  const { mode, team }=runtime;
  if (cargo.escape) {
    const v=mode.vehicles?.[cargo.truck], player=mode.players[mode.playerIndex??0];
    out.truck=cargo.truck;
    out.driving=Number(cargo.driving);
    out.parked=Number(!!cargo.parked);
    out.unloaded=cargo.unloaded;
    out.sent=cargo.sent;
    out.sending=Number(!!cargo.flights[mode.playerIndex??0]);
    out.truckSeat=v && player.vehicle===v ? player.vehicleSeat : -1;
  }
  out.taken = cargo.taken;
  out.saved = cargo.saved;
  out.carry = cargo.loads[mode.playerIndex ?? 0];
  for (let i=0;i<mode.players.length;i++) {
    out["load"+i]=cargo.loads[i];
    if (cargo.escape) out["flight"+i]=cargo.flights[i];
    out["carrier"+i]=mode.players[i].eventActor;
    const ch=(team?.[i] ?? runtime).channel;
    out["handoff"+i]=ch?.handoff===cargo ? (1-ch.remaining/ch.duration)*(ch.throwing ? .4 : 1) : 0;
  }
}

export function nearestStock(cargo,taken,player,requireReach=false) {
  let best=Infinity, point;
  for (const g of cargo.goods) {
    if (g.flag & taken) continue;
    // A pack straight across the aisle takes precedence over one in the
    // next bay. A diagonal distance alone can pick a still unreachable pack.
    if (shapeOverlaps(g,player)) return g;
    if (requireReach) continue;
    const d=groundDistance(player,g);
    if (d<best) { best=d; point=g; }
  }
  return point;
}

// The load stays on its owner until contact. A driver can move a truck
// (or lose it) while a teammate is still swinging the bag.
export function canHandOff(c,mode,p,started=false) {
  const i=mode.playerIndex ?? 0, actor=mode.players[i];
  if (!c.loads[i] || actor.dead || actor.extracted || actor.downed || actor.vehicle ||
      (!started && (actor.rolling || actor.inventoryOpen))) return false;
  if (c.loads[i]&c.saved) return started || shapeOverlaps(c.warp,p);
  if (!c.escape) return started || shapeOverlaps(c.dock,p);
  if (!shapeOverlaps(c.dock,p)) return false;
  const v=mode.vehicles?.[c.truck];
  return !!v && !v.broken && vehicleHp(v)>0 && Math.abs(v.speed)<=1;
}

function deliver(runtime,w,i) {
  const c=w.cargo, load=c.loads[i], h=c.handoff;
  c.saved |= load;
  c.loads[i]=0;
  if (!c.escape && units(c.saved)>=c.goal) w.mask |= c.bit;
  if (c.escape) {
    const v=runtime.mode.vehicles[c.truck];
    syncBed(c,v);
    const at=chassisPoint(v,h.x,h.y,h.z,c.contact);
    runtime.machineSound(at,c.depositCue,undefined,at.y);
  } else {
    const x=c.contact.x+(c.goods.find(g=>g.flag&load).lane ?? 0), z=c.contact.z;
    runtime.machineSound({x,z,soundHeight:h.y},c.depositCue);
  }
}

// Six snacks fill one bag. The same bits cannot be taken by two players
// on the same tick. A fresh interaction is needed for each throw.
function unload(runtime,c,i,p) {
  const {mode}=runtime;
  if (c.flights[i]) return "";
  if (c.loads[i]) {
    if (!canHandOff(c,mode,p)) return "";
    runtime.promptAt=c.warp;
    const player=mode.players[i], yaw=player.input.camera ? player.input.camera.yaw+Math.PI : player.yaw;
    const ahead=(c.warp.x-p.x)*Math.sin(yaw)+(c.warp.z-p.z)*Math.cos(yaw);
    const distance=groundDistance(c.warp,p);
    if (distance>2 && ahead<.64*distance) return "화물 워프 쪽을 바라보십시오";
    if (!mode.consume("KeyF")) return runtime.interactKey+" · 워프에 던지기";
    runtime.begin("가방 던지기",c.escape.windup,()=>{
      const at=mode.position();
      player.face(Math.atan2(c.warp.x-at.x,c.warp.z-at.z));
      c.flights[i]={...at,load:c.loads[i],t:0};
      c.loads[i]=0;
      runtime.machineSound(p,"tool:toss");
    });
    runtime.channel.throwing=true;
    runtime.channel.handoff=c;
    return "";
  }
  let available=c.saved & ~c.unloaded;
  if (!available || !c.parked || !shapeOverlaps(c.dock,p)) return "";
  runtime.promptAt=c.dock;
  if (!mode.consume("KeyF")) return runtime.interactKey+" · 간식 가방 꺼내기";
  for(let n=0;available && n<c.escape.bundle;n++,available&=available-1) c.loads[i]|=available&-available;
  c.unloaded|=c.loads[i];
  syncBed(c,mode.vehicles[c.truck]);
  runtime.machineSound(c.dock,"tool:grab");
  return "";
}

export function moveCargo(runtime,w,p) {
  const { mode,clock }=runtime, i=mode.playerIndex ?? 0, c=w.cargo;
  const load=c.loads[i], amount=units(load);
  const { dock }=c;
  const v=mode.vehicles?.[c.truck];
  if (c.escape && units(c.saved)>=c.goal) return unload(runtime,c,i,p);
  if (load && !v?.broken && shapeOverlaps(dock,p)) {
    runtime.promptAt=dock;
    if (v && Math.abs(v.speed)>1) return "트럭이 멈추면 실을 수 있습니다";
    // Running across the delivery path, even while sweeping a shelf, keeps
    // the bag in hand. Only a fresh interaction releases this player's load.
    if (!canHandOff(c,mode,p)) return "";
    if (!mode.consume("KeyF")) return runtime.interactKey+" · "+c.send;
    runtime.begin(c.send,c.handoff.seconds,()=>deliver(runtime,w,i));
    // Aim stays at release. A shove moves the operator, a truck driving
    // away moves the receiver and must still invalidate the transfer.
    if(c.escape) runtime.channel.releaseFrom={x:p.x,y:p.y,z:p.z};
    runtime.channel.handoff=c;
    return "";
  }
  if (amount>=c.capacity || units(c.taken)>=c.goal) return;
  const g=nearestStock(c,c.taken,p,true);
  if (!g) return;
  runtime.promptAt=g;
  const pressed=mode.consume("KeyF");
  if ((pressed || c.sweep && mode.isHeld("KeyF")) && clock>=(runtime.nextGrab ?? 0)) {
    if (c.alarm && !(w.mask&c.alarm) && !c.taken) {
      runtime.machineSound(w.objective,"tool:alarm",86);
      c.alarmAt=clock+8;
    }
    runtime.nextGrab=clock+.08;
    c.taken |= g.flag;
    c.loads[i] |= g.flag;
    runtime.machineSound(g,c.pickCue);
    return c.sweep ? "" : c.label+"  "+(amount+1)+"/"+c.capacity;
  }
  return c.sweep && mode.isHeld("KeyF") ? "" : runtime.interactKey+" · "+c.take;
}
