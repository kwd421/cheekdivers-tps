import { navigationNow } from "../simulation/context.js";
import { profiler } from "../../engine/profiler/frame-profiler.js";
import { SightQuery } from "../game/sight.js";
import { Enemy } from "./enemy.js";
import { audioEvents } from "../simulation/audio-events.js";
import { assembleMobs, shareGroupTargets } from "./group-share.js";
import { bulletPassed } from "./bullet-notice.js";
import { notifyDamage } from "./damage-notice.js";
import { SoundField } from "./sound-field.js";
import { encounterRoutes } from "./archetypes.js";
import { copyViewValues, emitView, viewValues } from "../simulation/view-events.js";
import { advancePaths } from "./scheduling.js";
import { shapeOverlaps, sphereDistance } from "../../engine/areas.js";
import { mixin } from "../../engine/lib/mixin.js";
import { populationMethods } from "./system-population.js";
import { PatrolWaves } from "./patrol-waves.js";
import { BodySeparation, scaledBody, separateChassis } from "./body-separation.js";
import { combatTargets, equipmentTargets, markBattle, onScreen, playerScreens, targetPlayer, updateLocalPlayerSight } from "./system-players.js";
import { gameFor } from "../../content/games/index.js";
import { rulesOf } from "../../content/games/rules-of.js";
// Weight off for now (user 2026-11-06): no heavy-load footsteps.
// import { DANGER_SHARE, MAX_WEIGHT } from "../../content/inventory/items.js";

// Duckov night sight (SearchEnemyAround, TimeOfDayPost default): the view
// angle narrows to sightAngle * lerp(0.2, 1, nightVisionAbility); distance
// stays. nightVisionAbility defaults to 0.5 (CharacterRandomPreset; scav-low
// on the wiki), so 100 degrees becomes 60 at night.
const NIGHT_VIEW_ANGLE_FACTOR = 0.2;

export class AISystem {
  constructor(map, world, players, session, view, { worldVisibility = null, localPlayerIndex = 0, selectPlayer = null } = {}) {
    this.players = Array.isArray(players) ? players : [players];
    this.battleRange = gameFor(map.id).battleMusic?.range;
    this.localPlayerIndex = localPlayerIndex;
    this.selectPlayer = selectPlayer;
    const player = this.players[localPlayerIndex];
    this.map = map;
    this.world = world;
    this.equipment = rulesOf(map).enemyRules?.targetEquipment ? equipmentTargets(world) : null;
    this.view = view;
    this.events = player.events;
    this.eventActor = "ai";

    this.session = session;
    this.raidId = session?.raid?.id ?? "";
    this.sight = new SightQuery(world);
    this.audio = audioEvents(this.events, world.vehicles);
    this.assembleEnemy = (route, index) => {
      const enemy = new Enemy(route, { events: this.events, poseLead: (index % 2) / 120,
        bleedingEnabled: rulesOf(map).bleedingEnabled, enemyWalkOnly: map.enemyWalkOnly, hitSway: rulesOf(map).hitStagger?.sway }, this.diagnostics);
      enemy.initializeEquipment();
      enemy.initialize(world, index, {});
      return enemy;
    };
    view?.initialize(this);
    this.sounds = new SoundField(this.sight);
    const alarmArea = { shape: "sphere", radius: rulesOf(map).enemyRules?.alarmRadius, inclusive: true };
    const visualAlarmOnly = rulesOf(map).enemyRules?.profile?.requireVisualContact;
    this.initializeActorQueries();
    view?.audio(this, worldVisibility);
    this.frameWork = this.diagnostics ? { sounds:0, actors:0, separation:0, paths:0, visibility:0, effects:0 } : null;
    // Farther than this from every player an enemy is asleep when calm, and slower when not.
    this.awakeRange = rulesOf(map).enemyRules?.awakeRange ?? 65;
    this.awakeOnScreen = rulesOf(map).enemyRules?.awakeOnScreen;
    // How a group fights together (enemyRules.squads: content/games/shoulder-enemies.js;
    // group-share.js, damage-notice.js), or null: only a named leader's group shares.
    this.squads = rulesOf(map).enemyRules?.squads ?? null;
    this.decisionPolicy = map.aiPolicy || "baseline";
    this.world.onDoorEvent = (door, actor) => {
      const distance = Math.hypot(
        door.record.x - player.position.x,
        door.record.z - player.position.z,
      );
      if (distance < 20)
        this.audio.door(0.1 / (1 + distance * 0.1), door.record);
      if (this.diagnostics)
        console.info(
          "[REEDLINE AI] " +
            JSON.stringify({
              event: "door",
              id: door.id,
              actor,
              open: door.open,
              time: Number(this.sounds.time.toFixed(2)),
            }),
        );
    };
    this.worldVisibility = worldVisibility;
    this.spawnListeners = [];
    this.despawnListeners = [];
    this.spawned = 0;
    this.actorsById = new Map();
    this.enemies = encounterRoutes(map).map((route, i) => this.createEnemy(route, i));
    // A placed squad leaves in the same order as a crossing. Its last
    // soldier used to wait behind the entire map's roster on waking.
    if (this.squads) {
      const slots = new Map();
      for (const enemy of this.enemies) {
        const { group } = enemy.route;
        if (!group) continue;
        const index = slots.get(group) ?? 0;
        enemy.startPatrol(index);
        slots.set(group, index + 1);
      }
    }
    if (this.diagnostics) {
      const totals = {};
      for (const enemy of this.enemies)
        for (const [key,value] of Object.entries(enemy.setupProfile || {}))
          if (key.endsWith("Ms")) totals[key] = (totals[key] || 0) + value;
      for (const key in totals) totals[key] = Number(totals[key].toFixed(2));
      console.info("[REEDLINE ENEMY SETUP] " + JSON.stringify({count:this.enemies.length,
        totals,slowestSpawns:this.enemies.map((enemy,index)=>({index:index+1,
          spawnMs:Number(enemy.setupProfile.spawnMs.toFixed(2)),
          shift:Number(enemy.setupProfile.spawnShift.toFixed(2))}))
          .sort((a,b)=>b.spawnMs-a.spawnMs).slice(0,3)}));
    }
    this.mobs = this.squads?.leader === false ? assembleMobs(this) : null;
    this.bodySeparation = new BodySeparation(this.enemies.length + 64);
    this.prepareNavigation();
    view?.register(this);
    this.sounds.onEmit = (event) => {
      // In a loading interior the outside hears nothing now; the loudest shot
      // waits for the door (leaveInterior).
      if (this.interior) {
        if (event.kind === "gunshot" && this.players.includes(event.source) &&
            event.radius * event.volumeMultiplier > (this.heldShot ? this.heldShot.radius * this.heldShot.volumeMultiplier : 0))
          this.heldShot = event;
        return;
      }
      const motion = rulesOf(map).thirdPerson && ["vehicle", "horn", "footstep", "roll"].includes(event.kind);
      const wakeCandidate = this.decisionPolicy === "scheduled" &&
        (motion || ["gunshot", "impact", "allyHit", "casualty", "alarm", "whistle"].includes(event.kind));
      const urgent = event.kind === "allyHit" || event.kind === "casualty";
      const source = event.source, target = source?.focusPlayer;
      if (alarmArea.radius && event.kind === "alarm" && event.threat &&
          (!visualAlarmOnly || (target && source.hasFiringSight?.(target, this.sight)))) {
        const { x, y, z } = source?.position ?? event.position;
        alarmArea.x = x; alarmArea.y = y; alarmArea.z = z;
        for (const enemy of this.enemies) {
          if (enemy === source || !enemy.alive || enemy.profile.inert ||
              !shapeOverlaps(alarmArea, enemy.position)) continue;
          enemy.answeredAlarm = true;
          if (!visualAlarmOnly) enemy.alarmPlayer = target;
          if (enemy.profile.rangeOnlyAfterContact) enemy.combatPlayer = target;
          enemy.noticeThreat(event.threat, visualAlarmOnly ? "reported" : "shared", false);
        }
      }
      for (const enemy of this.enemies) {
        // All policies receive each sound at emission time using the actor's
        // current position. Death alone does not dispose the source listener.
        const receipt = this.sounds.receive(event, enemy);
        if (!receipt || !enemy.alive || !wakeCandidate) continue;
        // Wake a guard on the first step. Following steps keep its ordinary cadence.
        if (motion && (enemy.state === "investigate" || enemy.state === "combat")) continue;
        // Actual allied damage must not wait behind an ordinary sound wake.
        if (!urgent) {
          if (this.sounds.time < (enemy.nextSoundWake || 0)) continue;
          enemy.nextSoundWake = this.sounds.time + .12;
        }
        // Bring the authored FSM observation forward. Receipt is already
        // recorded, including sounds inside this wake throttle; no extra sight
        // query or synchronous threat/combat promotion occurs here.
        enemy.thinkDelay = 0;
        enemy.remoteDelay = 0;
      }
      // AIMainBrain.MakeSound invokes AI callbacks before player filtering.
      const value = this.events?.take("ai.sound", this.eventActor ?? this.id ?? "player");
      if (value) {
        value.source = event.source?.eventActor ?? event.source?.id ?? null;
        value.id = event.id; value.radius = event.radius; value.kind = event.kind; value.time = event.time;
        value.weaponKind = event.weaponKind; value.volumeMultiplier = event.volumeMultiplier;
        copyViewValues(value.position ||= {}, event.position);
        if (event.threat) {
          value.threat ||= {};
          copyViewValues(value.threat, event.threat);
        } else value.threat = null;
      }
    };
    this.pathCursor = 0;
    this.stepTimer = 0;
    this.perceptionClock = 0;
    this.patrolWaves = rulesOf(map).patrolWaves && new PatrolWaves(this, rulesOf(map).patrolWaves);
    // Declared here, not on first use: a field added mid-raid changes this
    // object's shape under every function that reads the system.
    this.activePlayerList = []; this.hearingEvent = {};
    view?.createCues(this);
  }
  get player() { return this.players[this.localPlayerIndex]; }
  // One list refilled in place (asked per enemy per frame; a fresh filter
  // each time was garbage). Read it, do not keep it.
  get activePlayers() {
    const list = this.activePlayerList;
    list.length = 0;
    for (const player of this.players) if (!player.dead && !player.extracted) list.push(player);
    return list;
  }
  targetPlayer(enemy, players, dt) { return targetPlayer(this, enemy, players, dt); }
  // On some player's screen (unknown screens count as showing it).
  onScreen(enemy) { return onScreen(this.screens, enemy); }
  bulletPassed(origin, end, shooter, struck = null, options = {}) {
    return bulletPassed(this, origin, end, shooter, struck, options);
  }
  notifyDamage(victim, hostile = true, { casualty = !victim.alive, from = null } = {}) {
    return notifyDamage(this, victim, hostile, { casualty, from });
  }
  observeCasualties(enemy) {
    // A profile can ignore fallen allies (seesCasualties: false, field-combat.js).
    if (enemy.profile.seesCasualties === false) return;
    const p = enemy.position;
    for (const victim of this.enemies) {
      if (victim.alive || enemy.seenCasualties.has(victim.id)) continue;
      const q = victim.position,
        dx = q.x - p.x,
        dz = q.z - p.z;
      if (Math.hypot(dx, dz) > 13) continue;
      const angle = Math.atan2(
        Math.sin(Math.atan2(dx, dz) - enemy.yaw),
        Math.cos(Math.atan2(dx, dz) - enemy.yaw),
      );
      if (Math.abs(angle) > (enemy.fovDegrees * Math.PI) / 360) continue;
      const point = { x: q.x, y: q.y + 0.35, z: q.z };
      if (!this.sight.clear({ x: p.x, y: p.y + 1.55, z: p.z }, point)) continue;
      enemy.seenCasualties.add(victim.id);
      enemy.noticeThreat(point, victim.friendlyFireCasualty ? "impact" : "casualty");
    }
  }
  *update(dt, moved, extraction = null) {
    const profile = this.frameWork;
    profiler.enter("규칙: AI › 화면 범위");
    this.screens = playerScreens(this);
    profiler.exit();
    this.patrolWaves?.update(dt, extraction, this.screens);
    // Each fallen enemy leaves its flagged pack and fades away (a fresh kill,
    // with the kill X; deaths before this raid's first frame, a restored
    // raid, are just there).
    profiler.enter("규칙: AI › 쓰러진 적 표시");
    for (const enemy of this.enemies)
      if (!enemy.alive && !enemy.graveEmitted) {
        enemy.graveEmitted = true;
        emitView(this, "ai.grave", { enemy: enemy.id, primed: Number(!!this.gravesPrimed), ...enemy.position });
      }
    this.gravesPrimed = true;
    if (!this.interior) { const v = viewValues(this, "ai.gravesUpdate"); if (v) v.dt = dt; }
    profiler.exit();
    yield; // Grave creation consumes presentation randomness before AI decisions.
    let mark = profile ? performance.now() : 0;
    profiler.enter("규칙: AI › 소리·발소리");
    this.sounds.update(dt);
    { const v = viewValues(this, "ai.hearingUpdate"); if (v) v.dt = dt; }
    // Duckov CharacterSoundMaker: a step sound 4 times a second walking, 7
    // running, while moving at 0.5 m/s or more; none while aiming (or
    // rolling); 1.5x radius at 75% of the carry limit.
    // Standing still holds the time walked so far instead of clearing it (ours,
    // user 2026-11-05; Duckov clears it): short taps add up to a step.
    const players = this.activePlayers, targets = combatTargets(this.equipment, players);
    const thirdPerson = rulesOf(this.map).thirdPerson;
    const daylight = this.playerViews?.find(state => state.runtime.canAct)?.vision.daylight ??
      this.playerVision?.daylight ?? 1;
    for (const player of players) {
      player.whistleCooldown = Math.max(0, (player.whistleCooldown || 0) - dt);
      const runtime = this.playerViews?.[player.input?.player]?.runtime;
      const distance = runtime?.moved ??
        (player === this.player ? moved : (player.lastMovement || 0) * dt);
      const quiet = player.rolling || player.aiming || (thirdPerson && player.vehicle && !player.vehicle.spec?.walker),
        still = !(dt > 0) || distance / dt < 0.5;
      player.soundStepTimer = quiet ? 0 : (player.soundStepTimer || 0) + (still ? 0 : dt);
      const heavy = false, // (this.session?.weight ?? 0) >= (this.session?.carryLimit ?? MAX_WEIGHT) * DANGER_SHARE,
        radius = (player.crouched ? 2.2 : player.sprinting ? 15 : 7) * (heavy ? 1.5 : 1);
      if (player.soundStepTimer >= 1 / (player.sprinting ? 7 : 4)) {
        player.soundStepTimer = 0;
        this.sounds.emit(
          player.position,
          radius,
          "footstep",
          player,
        );
      }
      // The audible step lands with each planted foot (every half walk cycle
      // of the player's phase); the noise enemies hear keeps Duckov's rate above.
      const plant = Math.floor(player.phase / Math.PI);
      if (plant !== player.soundLastPlant && player.soundLastPlant !== undefined && !player.rolling && !player.vehicle) {
        // The sound and tutorial ring are personal, even when the host ticks all feet.
        const volume = player.crouched ? .035 : player.sprinting ? .16 : .09;
        emitView(runtime ?? this, "audio.play", { name: "footstep", args: [volume, null, plant % 2 ? -1 : 1] });
        emitView(runtime ?? this, "ai.soundStep", { radius });
      }
      player.soundLastPlant = plant;
    }
    profiler.exit();
    if (profile) { const now=performance.now(); profile.sounds=now-mark; mark=now; }
    profiler.enter("규칙: AI › 공간 색인");
    for (let i = 0; i < this.enemies.length; i++) this.indexActor(this.enemies[i], i);
    for (let i = 0; i < this.players.length; i++) this.indexActor(this.players[i], this.enemies.length + i);
    profiler.exit();
    const wakeVisible = this.awakeOnScreen && this.screens?.length && this.screens.every(Boolean);
    for (const player of this.players) player.inBattle = false;
    for (const enemy of this.enemies) {
      // Distant habitats advance at a lower cadence; nearby combat stays frame-rate driven.
      enemy.remoteIdle = false;
      // frozen: stopped (freeze); outside a loading interior the
      // player is in, everything holds still until they come out.
      if (!enemy.alive || this.heldOutside(enemy) || enemy.advanceArrival(dt)) continue;
      // A hit's sway springs back whatever holds it (enemy/knock.js).
      enemy.swayStep(dt);
      // Knocked down (enemy/knock.js): thrown and lying, not thinking (a
      // frozen one too: being thrown is not its AI).
      if (enemy.watch?.disabled) enemy.loseFooting();
      if (enemy.forced) {
        enemy.updateForced(dt);
        yield;
        continue;
      }
      if (enemy.frozen) continue;
      if (enemy.profile.inert) {
        enemy.updateInert(dt);
        yield;
        continue;
      }
      const e = enemy.position;
      let far = true;
      for (const player of this.players) {
        if (player.extracted || (player.dead && !player.combat?.reinforcing)) continue;
        if (sphereDistance(e, player.position) < this.awakeRange) { far = false; break; }
      }
      for (let i = players.length; far && i < targets.length; i++)
        if (sphereDistance(e, targets[i].position) < (enemy.profile.combatVision ?? enemy.profile.vision)) far = false;
      if (far && wakeVisible && this.onScreen(enemy)) far = false;
      // Far and calm (patrolling, nothing heard or noticed): asleep, no AI at all.
      // Cross-country squads keep travelling between sightings at the distant cadence.
      const travelling = enemy.route.once || (this.squads && enemy.route.group && (!enemy.route.area || enemy.state === "return"));
      if (far && !travelling && (enemy.state === "patrol" || enemy.state === "return") && !this.sounds.receipts.has(enemy) &&
          !enemy.sourceNotice?.noticed) { enemy.remoteIdle = true; enemy.remoteClock = 0; continue; }
      const target = this.targetPlayer(enemy, targets, dt + enemy.remoteClock);
      if (enemy.focusPlayer && enemy.focusPlayer !== target) {
        enemy.canSee = false;
        enemy.attackIntent = null;
        enemy.thinkDelay = 0;
      }
      if (!target) { enemy.canSee = false; enemy.tracePlayer = enemy.combatPlayer = null; }
      enemy.focusPlayer = target;
      enemy.remoteClock = (enemy.remoteClock || 0) + dt;
      if (far) {
        enemy.remoteDelay -= dt;
        if (enemy.remoteDelay > 0) continue;
        enemy.remoteDelay += 0.3;
      }
      const step = enemy.remoteClock;
      enemy.remoteClock = 0;
      const nearby = this.neighbors(enemy, e);
      enemy.fovDegrees = enemy.profile.fov * ((1 - daylight) *
        ((1 - (enemy.profile.nightVisionAbility ?? 0.5)) * NIGHT_VIEW_ANGLE_FACTOR +
          (enemy.profile.nightVisionAbility ?? 0.5) * 1) + daylight * 1);
      enemy.casualtyCheck = (enemy.casualtyCheck || 0) - step;
      const casualtyDue = enemy.casualtyCheck <= 0;
      if (casualtyDue) enemy.casualtyCheck = 0.45;
      // Low evidence is accepted on the updated Enemy.clock, before expiry and
      // movement. Keep the existing casualty cadence/rays and other roles' order.
      enemy.update(step, target, this.sight, this.sounds, nearby,
        casualtyDue ? enemy.observeCasualties : null);
      // A distant hit report can start pursuit without visual contact.
      if (enemy.canSee && enemy.state === "combat" && target) markBattle(this, target.position);
      yield;
      const heard = viewValues(this, "ai.hearingStep");
      if (heard) { heard.enemy = enemy.id; heard.distance = enemy.actualMovementSpeed * step; }
      if (casualtyDue && !enemy.presetEnemy) this.observeCasualties(enemy);
    }
    profiler.enter("규칙: AI › 무리 표적 공유");
    shareGroupTargets(this.enemies, this.mobs);
    profiler.exit();
    if (profile) { const now=performance.now(); profile.actors=now-mark; mark=now; }
    profiler.enter("규칙: AI › 몸 겹침 풀기");
    this.bodySeparation.run(this.enemies, dt);
    profiler.exit();
    profiler.enter("규칙: AI › 플레이어와 몸 겹침");
    // Kept across frames: the contact test runs per player per enemy.
    const contactArea = this.contactArea ||= { shape: "round", x: 0, z: 0, radius: 0.88, inclusive: false,
      minY: -1.2, maxY: 1.2, inclusiveHeight: true };
    const contactPoint = this.contactPoint ||= { x: 0, y: 0, z: 0 };
    for (let pi = 0; pi < players.length; pi++) {
      const player = players[pi], p = player.position;
      // Solid bodies remain separate even when an idle guard has no route to follow.
      for (let ei = 0; ei < this.enemies.length; ei++) {
        const enemy = this.enemies[ei], q = enemy.position;
        if (!enemy.alive || enemy.arrival || enemy.committedMotion) continue;
        if (enemy.chassis) {
          if (!player.vehicle) separateChassis(enemy, player, .46);
          continue;
        }
        const box=scaledBody(enemy);
        contactArea.x = p.x; contactArea.z = p.z; contactArea.radius=.46+(box?.radius ?? .42);
        contactPoint.x = q.x; contactPoint.y = q.y - p.y; contactPoint.z = q.z;
        if (!shapeOverlaps(contactArea, contactPoint)) continue;
        const distance = Math.hypot(p.x - q.x, p.z - q.z), depth = contactArea.radius - Math.max(.001, distance);
        const dx = distance < .001 ? 1 : (p.x - q.x) / distance;
        const dz = distance < .001 ? 0 : (p.z - q.z) / distance;
        // Walk up to a planted fighter without carrying them along. Preserve
        // the sideways step, passing on only what a wall prevented us undoing.
        const planted = thirdPerson && player.moving && !(enemy.actualMovementSpeed > .01) &&
          !player.forced && !enemy.forced && !player.vehicle && !player.rolling;
        let push = planted ? depth : depth * .52;
        const playerPoint = player.movementWorld.resolveMove(p, dx * push, dz * push, .46, player.crouched ? 1.79 : 1.91);
        if (planted) push -= Math.max(0, (playerPoint.x - p.x) * dx + (playerPoint.z - p.z) * dz);
        player.place(playerPoint.x, playerPoint.y, playerPoint.z);
        if (planted && push <= 1e-6) continue;
        const enemyPoint = enemy.movementWorld.resolveMove(q, -dx * push, -dz * push, box?.radius ?? .42, box?.height ?? 1.91);
        enemy.place(enemyPoint.x, enemyPoint.y, enemyPoint.z);
      }
    }
    profiler.exit();
    if (profile) { const now=performance.now(); profile.separation=now-mark; mark=now; }
    // All NPC path requests share a frame budget; a crowd cannot each claim a full frame.
    profiler.enter("규칙: AI › 길찾기 예산");
    advancePaths(this, navigationNow);
    profiler.exit();
    if (profile) { const now=performance.now(); profile.paths=now-mark; mark=now; }
    profiler.enter("규칙: AI › 플레이어 보임 판정");
    updateLocalPlayerSight(this, dt);
    profiler.exit();
    if (profile) { const now=performance.now(); profile.visibility=now-mark; mark=now; }
    { const v = viewValues(this, "ai.pulses"); if (v) v.dt = dt; }
    if (profile) profile.effects=performance.now()-mark;
  }
  whistle(player = this.player) {
    if (player.dead || player.extracted || player.whistleCooldown > 0) return false;
    player.whistleCooldown = 2.4;
    const sound = this.sounds.emit(
      player.position,
      27,
      "whistle",
      player,
    );
    if (this.diagnostics)
      console.info(
        "[REEDLINE AI] " +
          JSON.stringify({
            event: "whistle",
            soundId: sound.id,
            origin: sound.position,
            time: Number(this.sounds.time.toFixed(2)),
          }),
      );
    this.audio.whistle();
    emitView(this, "ai.whistle", { ...player.position });
    return true;
  }
  // Loading interiors (map.interiors, rules/game/linked-doors.js): entering
  // one stops every enemy outside it; leaving lets them go on where they were
  // and fires the loudest shot made inside, once, at the door (at).
  enterInterior(area) {
    this.interior = area;
    this.heldShot = null;
  }
  leaveInterior(at) {
    const shot = this.heldShot;
    this.interior = this.heldShot = null;
    if (shot) this.sounds.emit(at, shot.radius, "gunshot", shot.source, null,
      { weaponKind: shot.weaponKind, volumeMultiplier: shot.volumeMultiplier });
  }
  heldOutside(enemy) {
    const a = this.interior;
    return Boolean(a) && !(Math.abs(enemy.position.x - a.x) < a.w / 2 && Math.abs(enemy.position.z - a.z) < a.d / 2);
  }
  // Stop an enemy's AI, movement and attacks entirely, or let it go on (the
  // dev API, a map's AI switch: rules/game/map-switches.js).
  freeze(enemy, on = true) {
    enemy.frozen = on;
    if (on) { enemy.navigator.stop(); enemy.attackIntent = null; }
  }
  // An enemy is after the player (fighting or hunting the last place seen).
  pursuing() {
    return this.enemies.some((e) => e.alive && !e.profile.inert && e.state === "combat");
  }
  doorNoise(player = this.player) {
    this.sounds.emit(player.position, 8, "door", player);
  }
  updateCues() { emitView(this, "ai.cues"); }
  dispose() {
    for (const enemy of this.enemies) enemy.dispose();
    this.view?.dispose(this);
    this.actorsById.clear();
    this.world.onDoorEvent = null;
  }
}

mixin(AISystem, populationMethods);
