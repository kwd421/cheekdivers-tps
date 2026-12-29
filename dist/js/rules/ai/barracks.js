// Barracks share the host population, placement and cover records. A
// departure is finite. No signal call is registered for a replacement.
import { groundDistance } from "../../engine/areas.js";
import { combatEvent, combatId } from "../simulation/combat-events.js";
import { enemySpawnSite, enemySpawnClear } from "./spawn-placement.js";

function doorway(record, rules) {
  const {u,v}=record.breakable.door, a=record.angle??0;
  const c=Math.cos(a), s=Math.sin(a);
  return {record,c,s, x:record.x+u*c+v*s,z:record.z-u*s+v*c,
    wait:rules.cycle, left:rules.waves, next:0};
}

export function barracks(combat, records) {
  const waves=combat?.ai?.patrolWaves, rules=waves?.config.barracks;
  if (!rules) return;
  const doors=records.filter(r=>r.breakable.door).map(r=>doorway(r,rules));
  if (!doors.length) return;
  const {ai}=waves, {members,radius,cycle}=rules;
  let delay=0, elapsed=0, file, open=0;
  const close=d=>ai.activePlayers.some(p=>groundDistance(d,p.position)<radius);
  function free(d, member) {
    const site=enemySpawnSite(ai.world,waves.placement(member),d.x+.83*d.s,d.z+.83*d.c);
    return site && enemySpawnClear(site,ai.players,ai.enemies) && site.position;
  }
  return dt=>{
    elapsed+=dt;
    if (file) open-=dt;
    if ((delay-=dt)>0) return;
    delay=.25;
    const tick=elapsed;
    elapsed=0;
    if (!file) {
      let nearest=radius;
      for (const d of doors) {
        if (d.record.disabled || !d.left) continue;
        if (!close(d)) { d.wait=cycle; continue; }
        d.wait-=tick;
        if (d.wait>0 || !free(d,members[d.next])) continue;
        for (const p of ai.activePlayers) {
          const distance=groundDistance(d,p.position);
          if (distance<nearest) {file=d; nearest=distance;}
        }
      }
      // The soldiers inside are a finite exception at the field limit.
      // Their seats still block further patrols and signal reinforcements.
      if (!file) return;
      // Stagger neighbouring houses instead of opening every door at once.
      for (const d of doors) if (groundDistance(file,d)<96) d.wait=cycle;
      if (!file.next) file.group="barracks-"+waves.groupsMade++;
      waves.departing=members.length-file.next;
      open=5.8;
      combatEvent(combat,"cover.open",combatId(combat,file.record),open);
      delay=.4;
      return;
    }
    const {record,x,z,s,c,next,group}=file;
    if (record.disabled || open<.65 || !close(file)) { waves.departing=0; file=null; return; }
    const member=members[next], start=free(file,member);
    // A shield bearer can pause at the sill. Keep the queue inside until it clears.
    if (!start) return;
    // Fan away from the actual sill into the work yard. Never relocate a
    // blocked spawn to the other side of a wall or behind a diver.
    let end;
    for (const side of [next%2 ? 4 : -4,0,next%2 ? -4 : 4]) {
      for (const range of [10+next*2,6,3]) {
        const gx=x+range*s+side*c, gz=z+range*c-side*s;
        if (enemySpawnSite(ai.world,waves.placement(member),gx,gz)) {end=[gx,gz]; break;}
      }
      if (end) break;
    }
    if (!end) { waves.departing=0; file=null; return; }
    const actor=ai.spawn({ ...member, group, points:[[start.x,start.z],end],
      arrival:{height:0,descent:.42,exitX:start.x,exitZ:start.z,dx:1.49*s,dz:1.49*c}});
    actor.startPatrol(0);
    // A blocked sill or a retreat pauses the same team inside this house.
    waves.departing--;
    if (++file.next===members.length) {
      file.next=0;
      file.left--;
      file=null;
    }
    delay=.9;
  };
}
