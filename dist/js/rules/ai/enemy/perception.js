import { angleDelta } from "../../../engine/lib/math/scalar.js";
import { groundDistance, shapeOverlaps, sphereDistance } from "../../../engine/areas.js";
import { TEAM } from "../../simulation/team.js";
import { rangedReach } from "../tactics.js";
import { SHOT_HEIGHT } from "../../combat/ballistics.js";

// An ally's body (user, 2026-10-30): a "!" search within radius m of it for
// seconds, then back to the route. It ranks below gunfire and sight: it never
// replaces a stronger reaction, and any of those cuts it short.
// Every search lasts 8 s (user 2026-11-04; ours, as Duckov forgetTime).
export const SEARCH_SECONDS = 8;
// A finder's alarm call only warns the player that they were spotted, heard
// this far (user 2026-11-05); no enemy answers it (user 2026-11-06: was every
// enemy within 10 m; ai/sound-perception.js ignoresSound). Groups with a
// leader still share their target (ai/group-share.js).
// shout: seconds the call lasts, its clip's length (assets/sfx/enemy-battlecry.mp3).
export const ALARM = Object.freeze({ heard: 30, shout: 0.43 });
export const CORPSE = Object.freeze({ radius: 10, seconds: SEARCH_SECONDS });
// Tracing the player (user 2026-11-05). force: closer than this (m, 3D) an
// enemy already fighting keeps the player as its target even unseen, as
// Duckov forceTracePlayerDistance (which also applies unprovoked)
// (AICharacterController.Update); reach: after sight is lost a won trace roll
// follows the player only this far; overTime: for this long (decision.js).
// A unit's own force and reach: profile.trace.
export const TRACE = Object.freeze({ overTime: 8, force: 25, reach: 35 });
// A box searched for (user 2026-11-05): one inside the search rings is lifted
// with this chance, rolled once per wearing, once the searcher is in reach (m).
export const BOX_LIFT = Object.freeze({ chance: 0.3, reach: 1.2 });

// sightGeometry's touching-distance test: one scratch area and point (refilled
// per call, fields first set to fractions so their shape never changes).
const NOD = 30 * Math.PI / 180;
const CLOSE_CONTACT = { shape: "round", x: .5, z: .5, radius: 1.25, inclusive: false, minY: -1.2, maxY: 1.2 };
const CONTACT_POINT = { x: .5, y: .5, z: .5 };

// Enemy methods. Perception: sight, sound and being hit, turned into threat
// memory and a combat target.
const IMMEDIATE_THREATS = new Set(["hit", "friendlyHit", "allyHit", "casualty", "nearMiss", "contact"]);
const CORPSE_BLOCKED = new Set(["combat", "alert", "suspicious", "investigate"]);
const TARGET_CLUES = new Set(["hit", "shared", "reported", "forced", "traced"]);

export const perceptionMethods = {
  noticeThreat(point, kind, react = true) {
    if (!this.alive || this.health <= 0) return;
    if (kind === "casualty") return this.noticeCorpse(point);
    if (this.profile.trace?.lastKnown && this.threat.combatCertain && (kind === "nearMiss" || kind === "allyHit")) return;
    this.corpseSearch = null; // Any other threat outranks a body.
    const entering = kind === "reported" && this.state !== "combat";
    const fresh = this.threat.notice(point, kind, react);
    if (this.threat.combatCertain) {
      this.transition("combat", kind);
    } else if (this.state !== "combat") {
      const clue = this.threat.point;
      if (clue) this.suspiciousPoint = { ...clue };
      this.transition("investigate", kind);
    }
    if (fresh) this.trace("threat", { kind, point: this.threat.point });
    if (this.decisionPolicy !== "scheduled" || fresh || entering ||
        IMMEDIATE_THREATS.has(kind)) {
      this.thinkDelay = 0;
      if (this.decisionPolicy === "scheduled") this.remoteDelay = 0;
    }
  },
  // Seen dying, heard dying or found: each body once (seenCasualties).
  noticeCorpse(point) {
    if (!point || this.canSee || this.threat.active ||
        CORPSE_BLOCKED.has(this.state)) return;
    this.transition("search", "corpse");
    this.corpseSearch = { x: point.x, y: point.y, z: point.z, until: this.clock + CORPSE.seconds };
    this.trace("threat", { kind: "casualty", point: this.corpseSearch });
    this.thinkDelay = 0;
    if (this.decisionPolicy === "scheduled") this.remoteDelay = 0;
  },
  get combatTarget() {
    // A newer incoming hit can correct the pursuit bearing after sight is lost.
    // An allied victim location must never displace our confirmed target.
    const visual = this.lastSeen && this.lastSeenTime >= this.threat.combatStartedAt;
    let point = visual ? this.lastSeen : this.threat.combatPoint;
    let time = visual ? this.lastSeenTime : this.threat.combatNotedAt;
    // So can a group mate's newer sighting (ai/group-share.js).
    const kind = this.threat.combatKind;
    const usableTrace = kind !== "forced" || !this.route.area ||
      (this.tracePlayer && this.allowsLiveTrace(this.tracePlayer.position));
    if (!this.canSee && usableTrace && TARGET_CLUES.has(kind) &&
        this.threat.combatNotedAt > time) {
      point = this.threat.combatPoint;
      time = this.threat.combatNotedAt;
    }
    if (!this.canSee && this.combatSound && this.combatSound.time > time)
      point = this.combatSound.point;
    return point;
  },
  allowsLiveTrace(point) {
    // An unreachable live target must not keep a site guard's fight alive.
    return !this.profile.requireVisualContact &&
      (!this.route.area || (this.lastSeen && this.clock - this.lastSeenTime <= TRACE.overTime &&
        this.movementWorld.inMovementArea(point.x, point.z)));
  },
  confirmVisualContact(player, sounds) {
    if (!this.canSee) return;
    const p = this.position, target = player.position;
    const observed = this.seenPoint ||= {};
    observed.x = target.x; observed.y = target.y + SHOT_HEIGHT; observed.z = target.z; observed.rootY = target.y;
    // Store just the shape that melee reach needs. A sentry record also
    // holds its owner and current target, neither part of a sighting.
    const body = player.damageBody;
    observed.body = body ? this.seenBody ||= {} : null;
    if (body) {
      const seen = observed.body;
      seen.x = body.x; seen.z = body.z; seen.w = body.w; seen.d = body.d;
      seen.minY = body.minY; seen.maxY = body.maxY; seen.angle = body.angle ?? body.rotation;
      seen.shape = body.shape; seen.hp = body.hp; seen.disabled = body.disabled;
    }
    this.lastSeen = observed;
    if (this.profile.rangeOnlyAfterContact) this.combatPlayer = player;
    // Only the successful head ray grants head aiming for this observation.
    this.lastSeenHead = this.visualSamples.head ? Object.assign(this.seenHead ||= {}, this.visualSamples.head) : null;
    this.lastSeenTime = this.clock;
    this.combatSound = null;
    this.combatSearching = false;
    this.combatSearchCenter = null;
    this.threat.notice(this.lastSeen, "contact", false);
    const entering = this.state !== "combat";
    if (entering) this.transition("combat", "vision");
    if (!this.profile.rangeOnlyAfterContact && (entering || (this.profile.visualAlarm && !this.visualAlarmGiven))) {
      this.visualAlarmGiven = true;
      // Not twice: a box lift may have called it this frame.
      if (!this.answeredAlarm && !(this.clock < this.shoutingUntil)) this.raiseAlarm(sounds, this.lastSeen, true);
    }
  },
  // The alarm call, only as a fight starts (sight, a hit, a lifted box), never during one
  // and never by an enemy that came to another's call; no cooldown: a fight
  // that ends lets the next one start with a call again (user 2026-11-05).
  // It is called out in full before the enemy fires or moves (decision.js
  // shoutFirst).
  raiseAlarm(sounds, point, visualContact = false) {
    if (this.profile.requireVisualContact && !visualContact) return;
    sounds.emit(this.position, ALARM.heard, "alarm", this, point);
    this.shoutingUntil = this.clock + ALARM.shout;
  },
  recordSourceSound(event) {
    // Already-eligible emission callback only. No threat/FSM interpretation.
    return this.sourceNotice.recordSound(event);
  },
  recordSourceHurt(event) {
    // Per finalized contact, including zero/subthreshold and lethal contacts.
    return this.sourceNotice.recordHurt(event);
  },
  receiveHit(hurt, sight, sounds, damage, source = hurt?.point) {
    if (!this.alive || this.health <= 0 || this.profile.inert) return;
    if (!source || !Number.isFinite(source.x) || !Number.isFinite(source.y) || !Number.isFinite(source.z)) return;
    // No stop on a hit (user, 2026-11-03): Pain's slow is the only effect.
    this.hitAge = 0;
    const p = this.position,
      dx = source.x - p.x,
      dz = source.z - p.z;
    // This authored aggregate reaction consumes the impact-time source notice.
    // It never records a duplicate hurt event or resamples a hidden live actor.
    // The captured point is still separate from confirmed physical sight.
    const clue = Object.assign(this.hitPoint ||= {}, source), fighting = this.state === "combat";
    this.noticeThreat(clue, "hit");
    this.hitFocus = clue;
    this.hitFocusUntil = this.clock + 1.5;
    // Damage is confirmed hostility; only physical sight confirms the shooter.
    // The short recent-hit timer is for recognition/diagnostics, independent of
    // the bounded combat memory and the captured incoming-hit point.
    // Coalesce diagnostics across a sustained hit episode. Further hits neither
    // postpone the report nor rearm it until the recent-hit window has expired.
    if (this.diagnostics && !this.hitPerceptionDiagnostic &&
        this.clock >= (this.hitConfirmedUntil || 0)) {
      this.hitPerceptionDiagnostic = {
        hitAt: this.clock,
        source: { x: source.x, y: source.y, z: source.z },
        damage,
      };
    }
    this.hitConfirmedUntil = this.clock + 4;
    // A hit calls the alarm only when it starts the fight, never mid-fight
    // (user 2026-11-05: it shouted at every hit while fighting).
    if (!fighting && !this.answeredAlarm && !this.profile.visualAlarm) this.raiseAlarm(sounds, clue);
    this.trace("hit-reaction", { damage, bearing: Math.atan2(dx, dz) });
  },
  traceHitPerception(player, sight, detail) {
    const diagnostic = this.hitPerceptionDiagnostic;
    if (!this.diagnostics || !diagnostic) return;
    this.hitPerceptionDiagnostic = null;
    const p = this.position, target = player.position;
    const rejectionReasons = [];
    if (!detail.inRange) rejectionReasons.push("range");
    if (!detail.inView) rejectionReasons.push("fov");
    let blockers;
    if (detail.inside && this.exposure === 0) {
      rejectionReasons.push("occlusion");
      const eye = { x: p.x, y: p.y + (this.bodyProfile?.eyeHeight ?? 1.58), z: p.z };
      // Match SightQuery.exposure's two samples. These extra rays run only for
      // this opt-in report, never during ordinary perception or every hit.
      const sample = (height) => {
        const point = { x: target.x, y: target.y + height, z: target.z };
        const hit = sight.trace(eye, point);
        const record = hit?.record;
        return {
          target: point,
          blocker: record ? {
            kind: record.kind,
            t: hit.t,
            bounds: {
              x: record.x, z: record.z, w: record.w, d: record.d,
              minY: record.minY, maxY: record.maxY,
              rotation: record.angle ?? record.rotation,
              shape: record.shape, doorId: record.doorId,
            },
          } : null,
        };
      };
      blockers = {
        eye,
        head: sample(player.crouched ? 1.48 : 1.7),
        torso: sample(player.crouched ? 0.8 : 1.04),
      };
    }
    this.trace("hit-perception", {
      phase: "after-vision",
      outcome: this.canSee && this.state === "combat" ? "visual-contact" : "rejected",
      rejectionReasons,
      hitAt: diagnostic.hitAt,
      episodeAge: this.clock - diagnostic.hitAt,
      hitAge: this.hitAge,
      damage: diagnostic.damage,
      hitSource: diagnostic.source,
      enemyPosition: { x: p.x, y: p.y, z: p.z },
      targetPosition: { x: target.x, y: target.y, z: target.z },
      distance: detail.distance,
      effectiveRange: detail.range,
      vision: this.profile.vision,
      recognitionMode: this.combatVision ? "combat" : "quiet",
      quietRange: this.quietVisionRange,
      rangedReach: rangedReach(this),
      perceptionReason: this.perceptionReason,
      crouched: !!player.crouched,
      fovDegrees: this.fovDegrees,
      angularErrorDegrees: (detail.angle * 180) / Math.PI,
      yawRadians: this.yaw,
      targetBearingRadians: detail.direction,
      closeContact: detail.closeContact,
      inside: detail.inside,
      exposure: this.exposure,
      canSee: this.canSee,
      state: this.state,
      confirmedHitActive: this.clock < (this.hitConfirmedUntil || 0),
      combatCertain: this.threat.combatCertain,
      combatUntil: this.threat.combatUntil,
      blockers,
    });
  },
  sightGeometry(player) {
    const p = this.position, target = player.position;
    const dx = target.x - p.x, dz = target.z - p.z;
    const distance = groundDistance(p, target);
    const direction = distance ? Math.atan2(dx, dz) : this.yaw;
    // It looks along its turret, if it has one that turns (combat/gun-turn.js).
    const angle = Math.abs(angleDelta(this.viewYaw ?? this.yaw, direction));
    const quietRange = this.profile.vision * (player.crouched ? this.profile.crouchedSight ?? 0.78 : 1);
    const combat = this.threat.combatCertain;
    const range = combat ? (this.profile.combatVision ?? this.profile.vision) : quietRange;
    // At touching distance, facing away alone must not make a player invisible.
    CLOSE_CONTACT.x = p.x; CLOSE_CONTACT.z = p.z;
    CONTACT_POINT.x = target.x; CONTACT_POINT.y = target.y - p.y; CONTACT_POINT.z = target.z;
    // A driven vehicle is represented by its occupants. Ignore unattended
    // equipment for the wider arc. Range, cover and firing checks still apply.
    const near = this.profile.nearVision;
    const closeContact = near != null ? !player.equipmentAim && distance <= near && sphereDistance(p, target) <= near
      : !this.profile.requireVisualContact && shapeOverlaps(CLOSE_CONTACT, CONTACT_POINT);
    // Flat maps: level ground, with a limit on height. `sight3d`: a cone and a
    // distance in space. A calm unit looks level, its head nodding as far as the
    // steepest ground it walks; one in a fight looks up and down at will.
    const rise = target.y - p.y - (this.bodyProfile?.eyeHeight ?? 1.5), { sight3d } = this.profile, up = rise + SHOT_HEIGHT;
    const off = sight3d && !combat ? Math.acos(Math.cos(angle) * Math.cos(Math.max(0, Math.atan2(Math.abs(up), distance) - NOD))) : angle;
    const inView = closeContact || off <= (this.fovDegrees * Math.PI) / 360;
    const level = sight3d || Math.abs(rise) <= 4;
    const inRange = (sight3d ? Math.hypot(distance, up) : distance) <= range;
    const geometry = this.sightInfo ||= {};
    geometry.distance = distance; geometry.direction = direction; geometry.angle = angle;
    geometry.range = range; geometry.quietRange = quietRange; geometry.combat = combat;
    geometry.closeContact = closeContact; geometry.inView = inView; geometry.level = level;
    geometry.inRange = inRange; geometry.inside = level && inRange && inView;
    return geometry;
  },
  sightExposure(player, sight, samples) {
    if (this.profile.overlooks) return 1; // Giant body above the house.
    const { x, y, z } = this.position;
    const eye = this.sightEye ||= {};
    eye.x = x; eye.y = y + (this.bodyProfile?.eyeHeight ?? 1.58); eye.z = z;
    if (player.equipmentAim) {
      const hit = sight.trace(eye, player.equipmentAim);
      return !hit || hit.record === player.damageBody ? 1 : 0;
    }
    return sight.exposure(eye, player, samples);
  },
  hasFiringSight(player, sight) {
    const box = player.box;
    return this.canSee && (!box?.worn || this.boxSpotted === box.id) &&
      this.sightGeometry(player).inside && this.sightExposure(player, sight) > 0;
  },
  observe(player, sight, sounds, dt) {
    this.tracePlayer = player; // TraceTarget follows this actor (decision.js)
    // Every observation replaces eligibility, including range/FOV/sight loss.
    // Between observations the candidate remains a recorded point, not a
    // permission to aim at the unseen player's changing head position.
    this.lastSeenHead = null;
    this.visualSamples.head = this.visualSamples.torso = null;
    if (this.threat.combatCertain && this.state !== "combat")
      this.transition("combat", "remembered-hostility");
    const p = this.position,
      target = player.position;
    const box = player.box;
    // Lifting the box it came to (decision.js liftBox): the player is out in
    // the open in front of it. A box search counts as out of a fight, even
    // inside the combat state, so lifting it calls the alarm (user 2026-11-05).
    if (box?.worn && this.boxLifting === box.id &&
        Math.hypot(target.x - p.x, target.z - p.z) < BOX_LIFT.reach) {
      this.boxLifting = null;
      box.remove();
      this.yaw = Math.atan2(target.x - p.x, target.z - p.z);
      if (!this.answeredAlarm) this.raiseAlarm(sounds, { x: target.x, y: target.y + SHOT_HEIGHT, z: target.z });
    }
    const geometry = this.sightGeometry(player);
    const { distance, range, quietRange, combat, inRange, inView, level, inside } = geometry;
    this.combatVision = combat;
    this.quietVisionRange = quietRange;
    this.exposure = inside ? this.sightExposure(player, sight, this.visualSamples) : 0;
    // Cardboard box (combat/cardboard-box.js): standing still in it the
    // player is unseen, unless this enemy saw them as it went on or sees it
    // move; that sighting lasts until sight is lost for a real reason.
    // this.canSee is still the previous observation here.
    // seesBox: it looks at the box, not the player in it (its "?" cue).
    this.seesBox = false;
    if (!this.exposure) this.boxSpotted = null;
    else if (box?.worn) {
      if (this.canSee || player.moving) this.boxSpotted = box.id;
      if (this.boxSpotted !== box.id) this.exposure = 0, this.seesBox = true;
    }
    this.canSee = this.exposure > 0;
    // Reuse this observation's gates for cues/logs, without additional rays.
    this.perceptionRange = range;
    this.perceptionDistance = distance;
    this.perceptionReason = !level ? "height" : !inRange ? "range" : !inView ? "fov"
      : this.canSee ? null : "occlusion";
    if (this.canSee) {
      // Only this fresh physical observation renews memory. Cached canSee on
      // intervening frames does not, and a glimpse alone grants no combat.
      // Seen inside range and view: found at once (user 2026-11-04; Duckov
      // DoSearch has no gauge). The visual record includes observed root height.
      this.threat.noteEvidence();
      this.confirmVisualContact(player, sounds);
    } else if (this.threat.combatCertain && this.allowsLiveTrace(target) && Math.hypot(distance, target.y - p.y) < (this.profile.trace ?? TRACE).force &&
        !player.dead && !(box?.worn && this.boxSpotted !== box.id)) {
      // Unseen but this close while already after the player (user
      // 2026-11-05: only while tracing): the target is where it really is.
      this.forcing = true;
      this.threat.noteEvidence();
      this.noticeThreat({ x: target.x, y: target.y + SHOT_HEIGHT, z: target.z, rootY: target.y }, "forced", false);
    } else {
      // A box put on unseen while traced: the target stays where it went on
      // and is never updated after (user 2026-11-05).
      if (this.forcing && box?.worn && box.from && this.allowsLiveTrace(box.from)) {
        this.threat.noteEvidence();
        this.noticeThreat({ ...box.from, y: box.from.y + SHOT_HEIGHT, rootY: box.from.y }, "forced", false);
      }
      this.forcing = false;
      if (this.state === "combat" && !this.threat.combatCertain &&
          !(this.profile.rangeOnlyAfterContact && this.combatPlayer === player)) {
        const point = (!this.profile.trace?.lastKnown && this.route.area && this.lastSeen) || this.combatTarget;
        this.suspiciousPoint = point ? { ...point } : null;
        this.combatSound = null;
        this.threat.notice(point, "lostSight", false);
        this.transition(point ? "investigate" : "return", "combat-memory-ended");
      }
    }
    // Give the ordinary turn response time to acquire the incoming bearing;
    // successful visual recognition can report earlier. Reuse this observation's
    // actual gate values, with no extra normal-gameplay sight queries.
    if (this.diagnostics && this.hitPerceptionDiagnostic &&
        ((this.canSee && this.state === "combat") ||
          this.clock - this.hitPerceptionDiagnostic.hitAt >= 1.5)) {
      this.traceHitPerception(player, sight, geometry);
    }
    let heard = sounds.heard(this, this.lastSoundId);
    this.lastSoundId = sounds.nextId - 1;
    // In a squad another player may be the one making noise while our
    // original target is out of sight. The sound is a captured point only.
    const fieldNoise = heard && this.profile.trace?.lastKnown && heard.event.source?.team === TEAM.player;
    const turnToNoise = fieldNoise && !this.canSee && (this.state !== "investigate" || this.lookAtSound);
    if (heard && !this.canSee && this.threat.combatCertain &&
        (fieldNoise || (!this.profile.requireVisualContact && heard.event.source === player))) {
      // Only an actually received event updates this captured pursuit clue. It
      // neither overwrites confirmed lastSeen nor renews combat certainty.
      this.combatSound = {
        time: this.clock,
        point: { ...heard.position },
      };
      this.threat.noteEvidence();
    }
    if (heard?.event.kind === "casualty" && heard.event.source?.id !== undefined) {
      // A body heard falling is the same body later seen: once.
      if (this.seenCasualties.has(heard.event.source.id)) heard = null;
      else this.seenCasualties.add(heard.event.source.id);
    }
    // Only the first finder raises the alarm (user 2026-11-04): one called in
    // by an alarm does not raise its own until it is back on its route.
    if (heard?.event.kind === "alarm" && this.state !== "combat") this.answeredAlarm = true;
    if (heard && ["gunshot", "alarm", "impact", "allyHit", "casualty"].includes(heard.event.kind)) {
      // An alarm sends its listeners to the player point the finder reported
      // (ours: the threat it was raised with), not to the finder.
      const e = heard.event, clue = { ...(e.kind === "alarm" && e.threat || heard.position) };
      // Hearing supplies the exact captured emitter point, not visual
      // confirmation. Keep the established defensive response for direct danger.
      const investigatingSound = this.investigateGunfire && !this.canSee &&
        this.state !== "combat" &&
        ["gunshot", "alarm"].includes(e.kind) &&
        !this.threat.defensive;
      if (investigatingSound) {
        const newlyInvestigating = this.state !== "investigate";
        this.threat.notice(clue, e.kind, newlyInvestigating);
        this.suspiciousPoint = { ...clue };
        this.transition("investigate", "sound:" + e.kind);
        if (newlyInvestigating && !fieldNoise) {
          this.navigator.setGoal(p, clue, true);
          this.lookAtSound = { ...clue };
        }
        if (newlyInvestigating)
          this.trace("heard", { kind:e.kind, remembered:{...clue}, strength:heard.strength });
      } else this.noticeThreat(clue, e.kind, this.state !== "combat");
      heard = null;
    }
    // Out of combat a newer footstep or other sound always moves the clue,
    // also while an older threat is remembered, wherever it came from: no
    // territory limit (user 2026-11-05).
    if (heard && !this.canSee && this.state !== "combat") {
      // A sound reveals its origin, not the player's updated position.
      const e = heard.event;
      this.suspiciousPoint = { ...heard.position };
      this.threat.noteEvidence();
      const newlyInvestigating = this.state !== "investigate";
      if (newlyInvestigating || e.kind === "whistle")
        this.trace("heard", {
          sound: e.kind,
          soundId: e.id,
          origin: e.position,
          remembered: this.suspiciousPoint,
          strength: Number(heard.strength.toFixed(3)),
        });
      this.transition("investigate", "sound:" + e.kind);
      if (newlyInvestigating && !fieldNoise) {
        this.navigator.setGoal(p, this.suspiciousPoint, true);
        this.lookAtSound = { ...this.suspiciousPoint };
      }
    }
    if (turnToNoise && this.state === "investigate") this.lookAtSound = this.suspiciousPoint;
    // No gradual suspicion (user 2026-11-04): an old save's suspicious state
    // moves straight on to its clue.
    if (this.state === "suspicious" && !this.canSee) {
      this.transition(this.suspiciousPoint ? "investigate" : "return");
    }
    // A heard actual casualty can establish certainty after this update's
    // ordinary vision branch. Promote the already-visible player now, so the
    // victim clue can never be used as an interim visual attack target.
    if (this.canSee && this.threat.combatCertain && this.lastSeenTime !== this.clock)
      this.confirmVisualContact(player, sounds);
  },
};
