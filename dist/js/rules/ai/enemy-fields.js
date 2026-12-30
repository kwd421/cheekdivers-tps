import { emptyFields, numberFields, settleNumbers } from "../../engine/lib/object-shape.js";

// Every field an Enemy gets after its constructor, declared up front so all
// enemies share one hidden class (engine/lib/object-shape.js). A field first
// written anywhere else (AI, combat, snapshot, view, hearing) belongs here.
const EMPTY = [
  // attached by the view / UI
  "view", "model", "root", "cue", "cueAnchor", "cueCombat", "nameLabel", "totalLabel", "grave", "viewFrame",
  // snapshot
  "snapshot", "snapshotRow", "snapshotVisible", "snapshotPose",
  // AI system and state
  "decisionPolicy", "worldVisibility", "investigateGunfire", "remoteIdle", "disclosureOffscreen", "mob", "lookAtSound",
  "signaling", "waitingForAlly", "corpseSearch", "afterFight", "tracing", "tracingLive", "turningToTarget", "unrestrictedPatrol",
  "focusPlayer", "tracePlayer", "combatPlayer", "alarmPlayer", "answeredAlarm", "forcing", "forced",
  "yieldedThisFrame", "routeFinished", "friendlyFireCasualty", "graveEmitted", "facesWalk", "faceWhy", "aimFocus", "facingWay",
  // perception
  "combatVision", "quietVisionRange", "seesBox", "boxSpotted", "perceptionRange", "perceptionDistance",
  "perceptionReason", "hitPoint", "hitFocus",
  // combat
  "fireLine", "rangeMovement", "rangeAttack", "firePhase", "firingStance", "meleeWinding", "meleeWindup", "viewYaw",
  // pose (read with ?? / ??=, so they start empty)
  "hitAge", "sinceHurt", "posedAt", "poseInput", "actualMovementSpeed",
  // the throw of the last hit (rules/simulation/fall-push.js)
  "fallPush", "watch", "deckFall",
  // what is left of its parts' own health (rules/simulation/part-health.js)
  "partHealth",
];
const NUMBERS = [
  "remoteClock", "remoteDelay", "approachRetryAt", "casualtyCheck", "painTime", "audioStepTravel",
  "hitFocusUntil", "hitConfirmedUntil", "cueAlertUntil", "aimTell", "signalWindup", "wayHeading", "nextSoundWake",
];
// Set by the constructor and initialize(), some to an integer first.
const SETTLED = [
  "poseLead", "stateTime", "clock", "locomotionWeight", "perceptionElapsed", "lastSeenTime", "pause",
  "searchTime", "phase", "traceTargetChance", "nextReturnReport", "thinkDelay", "exposure", "doorWait",
  "yieldRetryAt",
];

export function declareEnemyFields(enemy) {
  emptyFields(enemy, EMPTY);
  numberFields(enemy, NUMBERS);
}
export function settleEnemyNumbers(enemy) { settleNumbers(enemy, SETTLED); }
