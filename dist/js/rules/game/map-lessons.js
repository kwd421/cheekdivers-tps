
// Room visibility owns root.visible, so a body is taken out of play by
// moving it under the floor.
const OUT_OF_PLAY = 60;

// Map-authored lessons use the same lifecycle, roll guard and fall presentation.
export class MapLessons {
  constructor(mode, say) {
    this.say = say;
    this.mode = mode;
    this.age = 0;
    this.turn = -1;
    // Map hazards (the dream's toy bricks) are engine areas: their box, up to
    // 1 m off the ground.
    (mode.map.hazards || []).forEach((h, i) => {
      const y = mode.map.height(h.x, h.z);
      mode.areas.add(`hazard:${i}`, { shape: "box", x: h.x, z: h.z, w: h.w, d: h.d, angle: h.rotation,
        minY: y - 1, maxY: y + 1, data: h });
    });
  }
  // Map-authored entrances (profile.appearsWhenDown: map spawn ids): the enemy
  // waits out of play under its spot until those are all down, then after
  // appearAfter s it stands at its spawn, awake, and the body it replaces
  // (profile.replaces) goes (user 2026-11-11, the dream's Tig).
  entrances(dt) {
    const enemies = this.mode.ai.enemies, byId = id => enemies.find(e => e.route.spawnId === id);
    for (const e of enemies) {
      const pr = e.profile;
      if (!pr.appearsWhenDown || e.appeared) continue;
      if (!e.waitAt) {
        e.waitAt = { ...e.position };
        e.place(e.waitAt.x, e.waitAt.y - OUT_OF_PLAY, e.waitAt.z);
      }
      if (!pr.appearsWhenDown.every(id => byId(id) && !byId(id).alive)) continue;
      e.appearIn = (e.appearIn ?? pr.appearAfter ?? 0) - dt;
      if (e.appearIn > 0) continue;
      e.appeared = true;
      const gone = pr.replaces && byId(pr.replaces);
      if (gone) gone.place(gone.position.x, gone.position.y - OUT_OF_PLAY, gone.position.z);
      e.place(e.waitAt.x, e.waitAt.y, e.waitAt.z);
      pr.inert = false;
      // Heard (WorldAudio.cue, content/audio/cue-sounds.js "role:appear").
      this.mode.ai.audio?.cue?.(`${e.route.role}:appear`);
      if (pr.appearLine) this.say(() => pr.speakAt ? { ...pr.speakAt, y: e.position.y } : e.position, pr.appearLine, undefined, pr.speakAt ? null : e.eventActor);
    }
  }
  // An enemy that gives up (profile.downLine): it says so where it fell (or
  // at its dropAt), and with vanishes it is gone from the field.
  departures() {
    for (const e of this.mode.ai.enemies) {
      const pr = e.profile;
      if (e.alive || e.departed || !(pr.downLine || pr.vanishes)) continue;
      e.departed = true;
      const at = { ...e.position, ...(pr.speakAt ?? pr.dropAt) };
      if (pr.downLine) this.say(() => at, pr.downLine, 4);
      if (pr.vanishes) e.place(e.position.x, e.position.y - OUT_OF_PLAY, e.position.z);
    }
  }
  update(dt) {
    const t = this.mode, active = (t.playerStates ?? [t]).filter(({ player }) => !player.dead && !player.extracted);
    this.age += dt;
    this.entrances(dt);
    this.departures();
    if (!this.opened && t.map.openingLine && active.length) {
      this.opened = true;
      for (const { player } of active) this.say(() => player.position, t.map.openingLine, 4, player.eventActor);
    }
    for (const { player, combat } of active) {
      for (const area of t.areas.containing("hazard:", t.areaBody(player))) {
        const h = area.data;
        if (h.unlessRolling && player.rollInvulnerable) continue;
        combat.checkpointReturn = { ...h.checkpoint, health: combat.vitals.health };
        combat.vitals.health = 0;
        combat.fall();
        break;
      }
    }
    const turn = Math.floor(this.age / 3.5);
    const speakers = t.ai.enemies.filter(e => e.profile.dialogue?.length);
    for (const e of speakers) {
      if (e.wokenByHit && !e.spokeOnHit) {
        e.spokeOnHit = true;
        if (e.profile.hitLine) this.say(() => e.position, e.profile.hitLine, undefined, e.eventActor);
      }
    }
    if (turn !== this.turn && speakers.length) {
      this.turn = turn;
      const e = speakers[turn % speakers.length];
      if (e.alive && e.profile.inert && active.some(({ player: { position: p } }) => Math.hypot(p.x-e.position.x,p.z-e.position.z)<15))
        this.say(() => e.position, e.profile.dialogue[Math.floor(turn/speakers.length)%e.profile.dialogue.length], undefined, e.eventActor);
    }
  }
}
