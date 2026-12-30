import { groundDistance } from "../../engine/areas.js";
import { units, nearestStock, tailgate } from "../../rules/campaign/job-cargo.js";
import { vehicleEntryPoint } from "../../rules/game/vehicle-drive.js";
import { workStage } from "../../rules/campaign/mission-rules.js";

// Keep a single white ring on the nearest remaining item, plus the
// destination when carrying something. The lane itself needs no extra UI.
export function cargoRoute(work,frame,p,route,vehicles) {
  const c=work.cargo;
  const prev=work.nearStock;
  if (prev) prev.indicate=false;
  work.nearStock=null;
  c.dock.indicate=false;
  if (c.warp) c.warp.indicate=false;
  work.manifest="";
  work.haul="";
  if (p.workMask & c.bit || workStage(work,p.progress)<(c.stage??0)) return;
  let nearest=work.nearStock=nearestStock(c,p.taken,frame);
  const load=units(p.carry), saved=units(p.saved);
  const target=Math.min(c.capacity,c.goal-units(p.taken)+load);
  if (load>=target) nearest=null;
  const mark = point => {
    if (!point || frame.mapOpen || p.tool) return;
    const d=groundDistance(point,frame);
    point.indicate=d<=10 && d>1.5;
  };
  work.manifest=c.delivery+" "+saved+"/"+c.goal;
  const truck=vehicles?.[p.truck];
  if (truck) {
    const sent=units(p.sent);
    if (saved>=c.goal) {
      work.manifest="빵주로 보낸 가방  "+sent/c.escape.bundle+"/"+c.goal/c.escape.bundle;
      route.second=null;
      if (load || p.sending || units(p.unloaded)>=saved) {
        route.first=c.warp;
        work.haul=p.sending ? "워프로 보내는 중" : load ? "워프를 보고 가방 던지기" : "동료가 가방 운반 중";
        mark(c.warp);
        return;
      }
      if (p.parked) {
        route.first=tailgate(c,truck);
        work.haul=p.truckSeat>=0 ? "내려서 가방 꺼내기" : truck.broken ? "파손된 짐칸에서 가방 꺼내기" : "짐칸에서 가방 꺼내기";
        mark(c.dock);
        return;
      }
    }
    if (saved>=c.goal) {
      route.first=route.second=null;
      if (p.driving) {
        if (p.truckSeat!==0) {
          route.first=c.warp;
          work.haul="분대원이 화물 워프로 운전 중";
          return;
        }
        // Keep the next bend in view. A bearing far down the lane cuts
        // across its walls. Carry the final bearing past the gate until
        // the tail clears it, even when the warp is behind the truck.
        const length=truck.spec.d;
        const exit=work.departure?.at(-1);
        let next=work.departure?.find(point=>point.z>truck.z+2 && Math.abs(point.x-truck.x)<length*3);
        // A cross lane may be further out than the gate. Keep the driver
        // on the approach until there is a truck length left to turn.
        if(exit && !next && Math.abs(exit.x-truck.x)<length*3) {
          const z=c.turn?.z ?? exit.z+length+1;
          const turnIn=z-exit.z<1.65*length ? exit.z : z-length*.82;
          if(truck.z<(c.turn ? turnIn : exit.z+length*.5+1))
            next=work.apron ??= {x:exit.x,z};
        }
        if (!next && exit && c.turn && truck.z>=exit.z && truck.z<c.turn.z+3*length &&
            Math.abs(truck.x-exit.x)<Math.abs(c.turn.x-exit.x)-length) next=c.turn;
        route.first=next ?? c.warp;
        work.haul=next ? "출구로 운전하기" : groundDistance(c.warp,truck)<c.escape.parking ?
          "워프 옆에 정차하기" : "화물 워프로 운전하기";
      } else {
        vehicleEntryPoint(truck,truck.spec.seats[0],c.dock);
        route.first=c.dock;
        work.haul="운전석에 타기";
        mark(c.dock);
      }
      return;
    }
    tailgate(c,truck);
  }
  mark(nearest);
  if (load) mark(c.dock);
  if (c.sweep && load) {
    // Put the count on the large line through the return trip. The small
    // caption is the team's deposited total. The two figures differ in co-op.
    if (load<target) work.haul="가방에 담기  "+load+"/"+target;
    else work.haul=(truck && Math.abs(truck.speed)>1 ? "트럭이 멈추면 싣기" : "짐칸에 싣기")+"  ·  "+load+"개";
  } else if (load) work.manifest+="  ·  "+c.label+" "+load;
  if (c.alarm && p.taken && !(p.workMask&c.alarm)) work.manifest+="  ·  경보";
  const goal=nearest || (load && c.dock);
  if (goal) {
    if (route.first && route.first!==route.tool) route.second=route.first;
    route.first=goal;
    if (goal===nearest && load) route.second=c.dock;
  } else if (!route.first || c.escape) {
    // A teammate has the last bundle. Show where it's being delivered.
    route.second=route.first;
    route.first=c.dock;
    if (c.escape) work.haul="동료가 짐 운반 중";
  }
}
