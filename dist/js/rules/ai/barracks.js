// Barracks share the host population, placement and cover records. A
// departure is finite. No signal call is registered for a replacement.
import { groundDistance } from "../../engine/areas.js";
import { Navigation } from "../../engine/game/navigation.js";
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
    return site && enemySpawnClear(site,ai.players,ai.enemies) && site;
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
    if (record.disabled || open<1.05 || !close(file)) { waves.departing=0; file=null; return; }
    const member=members[next], exit=free(file,member);
    // A shield bearer can pause at the sill. Keep the queue inside until it clears.
    if (!exit) return;
    // Fan away from the actual sill into the work yard. Never relocate a
    // blocked spawn to the other side of a wall or behind a diver.
    const start=exit.position;
    const nav=new Navigation(ai.world,{radius:exit.radius,height:exit.height,canOpenDoors:true});
    const flank=next%2 ? 1 : -1;
    let end,stepX,stepZ;
    for (const offset of next<2 ? [5.8,4,0,-4] : [2.9,4,0,-2.9,-4]) {
      const side=flank*offset;
      for (const range of [10+next*2,6,3]) {
        const gx=x+range*s+side*c, gz=z+range*c-side*s;
        if (!nav.segment(start,{x:gx,z:gz})) continue;
        // Clear the threshold before stopping to fire. The stride follows
        // the checked path, and may not end inside a player or shield.
        const stride=1.56/Math.hypot(gx-start.x,gz-start.z);
        stepX=(gx-start.x)*stride;
        stepZ=(gz-start.z)*stride;
        if(!enemySpawnClear({...exit,position:{x:start.x+stepX,z:start.z+stepZ}},ai.players,ai.enemies)) continue;
        end=[gx,gz];
        break;
      }
      if (end) break;
    }
    if (!end) return;
    const actor=ai.spawn({ ...member, group, points:[[start.x,start.z],end],
      arrival:{height:0,descent:.84,exitX:start.x,exitZ:start.z,dx:1.49*s,dz:1.49*c,stepX,stepZ}});
    // The sill is a one-way entry. Patrol the outer part of the cleared
    // leg so the second file can leave even in a narrow court.
    const back=actor.route.points[0];
    back.x+=(end[0]-back.x)*.78;
    back.z+=(end[1]-back.z)*.78;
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
