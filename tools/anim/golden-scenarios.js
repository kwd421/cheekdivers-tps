// Fixed input sequences for the animation golden (tools/anim/golden.mjs):
// what the rules hand an actor's pose frame by frame, as the game sends it
// (PlayerController/CombatSystem.posePlayer for Butter, Enemy.poseBody for
// the elves, DodgeRoll for the roll). Each scenario names its actor and
// guns and gives step(k, c) for frame k: it returns the pose
// { name, phase, motion, crouched? (the player's crouch toggle) } and may act through c (fire, reload, trigger,
// roll, fallen). c.s keeps the scenario's own numbers (phase, ads, ...).
//   actor: "butter" | an elf skin ("taida", "allet"); weapon / offhand: kinds; spare: a second gun
//   c.swap() trades with the one in hand.
const FORWARD = { x: 0, z: 1 };
const STEP = 1 / 60;
// Gait phase per frame at a walking pace (PlayerController: moved*2pi/(stride*4)*LEG_CADENCE).
const advance = (c, speed, stride) => (c.s.phase = (c.s.phase ?? 0) + (speed * c.dt * Math.PI * 2) / (stride * 4) * 0.5);
const ease = (k, from, to) => Math.min(1, Math.max(0, (k - from) / (to - from)));
// Butter's ordinary frame (posePlayer): stance, gait, the gun's body layer.
function player(c, { moving = false, stride = 0.22, direction = FORWARD, ads = 0, crouch = false, speed = 3 } = {}) {
  if (moving) advance(c, speed, stride);
  const motion = { walking: moving, stride: crouch ? 0.16 : stride, direction, gunPose: c.gunPose(ads) };
  const reload = c.reloadPose();
  if (reload) Object.assign(motion, reload);
  return { name: crouch ? "crouch" : moving ? "walk" : "ready", phase: c.s.phase ?? 0, motion, crouched: crouch };
}
// An elf's frame (Enemy.poseBody): idle / ready / walk.
function enemy(c, { moving = false, stride = 0.22, direction = FORWARD, combat = true, duck = 0, flinch = 0 } = {}) {
  if (moving) advance(c, stride > 0.25 ? 4.5 : 2.6, stride);
  c.s.weight = (c.s.weight ?? 0) + ((moving ? 1 : 0) - (c.s.weight ?? 0)) * (1 - Math.exp(-c.dt / 0.12));
  const motion = { time: c.t, locomotionWeight: c.s.weight, flinch, duck, walking: moving, alert: combat, stride,
    direction: { x: direction.x, z: direction.z } };
  return { name: duck > 0 ? "ready" : moving ? "walk" : combat ? "ready" : "idle", phase: c.s.phase ?? 0, motion };
}
const turning = (k) => ({ x: Math.sin(k * 0.09), z: Math.cos(k * 0.09) });

export const SCENARIOS = [
  // Butter, bare hands and guns.
  { name: "butter-idle", actor: "butter", frames: 70, step: (k, c) => ({ name: "idle", phase: 0, motion: {} }) },
  { name: "butter-idle-pistol", actor: "butter", weapon: "pistol", frames: 50, step: (k, c) => player(c) },
  { name: "butter-walk-stop-pistol", actor: "butter", weapon: "pistol", frames: 90,
    step: (k, c) => player(c, { moving: k < 55 }) },
  { name: "butter-walk-carbine", actor: "butter", weapon: "carbine", frames: 60, step: (k, c) => player(c, { moving: true }) },
  { name: "butter-run-carbine", actor: "butter", weapon: "carbine", frames: 60,
    step: (k, c) => player(c, { moving: true, stride: 0.28, speed: 5 }) },
  { name: "butter-strafe-carbine", actor: "butter", weapon: "carbine", frames: 80,
    step: (k, c) => player(c, { moving: true, stride: 0.28, speed: 5, direction: turning(k) }) },
  { name: "butter-crouch-walk-shotgun", actor: "butter", weapon: "shotgun", frames: 60,
    step: (k, c) => player(c, { moving: k > 10, crouch: true, speed: 1.5 }) },
  { name: "butter-aim-carbine", actor: "butter", weapon: "carbine", frames: 50, step: (k, c) => player(c, { ads: ease(k, 5, 25) }) },
  { name: "butter-fire-pistol", actor: "butter", weapon: "pistol", frames: 70,
    step: (k, c) => { if (k % 18 === 4) c.fire(); return player(c, { ads: 1 }); } },
  { name: "butter-fire-walk-pistol", actor: "butter", weapon: "pistol", frames: 60,
    step: (k, c) => { if (k % 20 === 3) c.fire(); return player(c, { ads: 0.6, moving: true }); } },
  { name: "butter-fire-carbine", actor: "butter", weapon: "carbine", frames: 60,
    step: (k, c) => { if (k % 8 === 2) c.fire(); return player(c, { ads: 1 }); } },
  { name: "butter-fire-shotgun", actor: "butter", weapon: "shotgun", frames: 70,
    step: (k, c) => { if (k === 5 || k === 50) c.fire(); return player(c, { ads: 1 }); } },
  // A pistol shot, the gun put away while its kick is under way (to the hip; the carbine drawn off the back
  // over 0.2 s), the pistol drawn again: the kick comes off with it, not off the redrawn gun once more.
  { name: "butter-swap-kick-pistol", actor: "butter", weapon: "pistol", spare: "carbine", frames: 60,
    step: (k, c) => { if (k === 4) c.fire(); if (k === 9 || k === 30) c.swap(); return player(c, { ads: 1 }); } },
  // A pistol shot, then a short roll while its kick is on the gun: the hold put back at the roll's end
  // overwrites the kicked gun, so the next frame's undo must take nothing off it.
  { name: "butter-fire-roll-pistol", actor: "butter", weapon: "pistol", frames: 40,
    step: (k, c) => { if (k === 2) c.fire(); return k >= 4 && k < 16 ? c.roll(k - 4, false) : player(c, { ads: 1 }); } },
  { name: "butter-reload-pistol", actor: "butter", weapon: "pistol", frames: 90,
    step: (k, c) => { if (k === 3) c.reload(); return player(c, { moving: k > 40 }); } },
  { name: "butter-reload-carbine", actor: "butter", weapon: "carbine", frames: 120,
    step: (k, c) => { if (k === 3) c.reload(); return player(c); } },
  { name: "butter-reload-shotgun", actor: "butter", weapon: "shotgun", frames: 90,
    step: (k, c) => { if (k === 3) c.reload(); return player(c); } },
  { name: "butter-roll-pistol", actor: "butter", weapon: "pistol", frames: 60,
    step: (k, c) => (k >= 5 && k < 5 + 33 ? c.roll(k - 5, false) : player(c)) },
  { name: "butter-roll-toss-pistol", actor: "butter", weapon: "pistol", frames: 60,
    step: (k, c) => (k >= 5 && k < 5 + 33 ? c.roll(k - 5, true) : player(c)) },
  { name: "butter-roll-carbine", actor: "butter", weapon: "carbine", frames: 60,
    step: (k, c) => (k >= 5 && k < 5 + 33 ? c.roll(k - 5, false) : player(c)) },
  { name: "butter-roll-bare", actor: "butter", frames: 50,
    step: (k, c) => (k >= 5 && k < 5 + 33 ? c.roll(k - 5, false) : { name: "ready", phase: 0, motion: {} }) },
  // Grenade throw (gun put away): upper-body clip over the walking legs (grenades.poseClip).
  { name: "butter-throw-walk", actor: "butter", frames: 80, step: (k, c) => {
    const p = player(c, { moving: true });
    const t = (k - 5) * c.dt, release = 0.5 + Math.max(0, t - 0.25) * 1.6;
    if (k >= 5 && release < 1.36) Object.assign(p.motion, { action: "throw", clipTime: t < 0.25 ? 0.5 * (t / 0.25) ** 2 * (3 - 2 * (t / 0.25)) : release, clipUpper: true });
    return p; } },
  // Akimbo pistols: left trigger, right trigger, the left pistol's mirrored reload.
  { name: "butter-akimbo", actor: "butter", weapon: "pistol", offhand: "pistol", frames: 140, step: (k, c) => {
    if (k === 4 || k === 40) c.fire(); if (k === 22 || k === 58) c.fire("offhand"); if (k === 75) c.reload("offhand");
    return player(c, { ads: 1, moving: k > 100 }); } },
  // Fists: the punch (unarmedStrike: playAction punch 0.4 s, from 0 until 0.6, snap).
  { name: "butter-melee-punch", actor: "butter", frames: 60, step: (k, c) => {
    const p = { name: "ready", phase: 0, motion: { walking: false, stride: 0.22, direction: FORWARD } };
    const u = Math.min(1, (k - 5) * c.dt / 0.4);
    if (k >= 5 && u < 1) Object.assign(p.motion, { action: "punch", clipTime: (1 - (1 - u) ** 3) * 0.6 * c.clip("punch"), clipUpper: true, holdInHand: true });
    return p; } },
  // Her fall (player-death poseDeath: the fall clip by its age), then still.
  { name: "butter-fallen", actor: "butter", weapon: "pistol", frames: 200,
    step: (k, c) => (k < 5 ? player(c) : { name: "idle", phase: 0, motion: { action: "fall", clipTime: Math.min(c.clip("fall"), (k - 5) * c.dt) } }) },
  // Canna's cannon: stand, aim (crouched at the shoulder), move, fire from the stand pose.
  { name: "canna-stand", actor: "butter", weapon: "cannaCannon", frames: 50, step: (k, c) => player(c) },
  { name: "canna-aim", actor: "butter", weapon: "cannaCannon", frames: 60, step: (k, c) => player(c, { ads: k > 10 ? 1 : 0 }) },
  { name: "canna-move", actor: "butter", weapon: "cannaCannon", frames: 70, step: (k, c) => player(c, { moving: k > 5 }) },
  { name: "canna-fire", actor: "butter", weapon: "cannaCannon", frames: 60,
    step: (k, c) => { if (k === 20) c.fire(); return player(c); } },
  // An elf (Taida, shotgun: the pump hand) and Allet (pistol: the kick, the visor).
  { name: "taida-idle", actor: "taida", weapon: "shotgun", frames: 60, step: (k, c) => enemy(c, { combat: false }) },
  { name: "taida-walk-stop", actor: "taida", weapon: "shotgun", frames: 90, step: (k, c) => enemy(c, { moving: k < 55 }) },
  { name: "taida-run", actor: "taida", weapon: "shotgun", frames: 60, step: (k, c) => enemy(c, { moving: true, stride: 0.28 }) },
  { name: "taida-strafe", actor: "taida", weapon: "shotgun", frames: 80,
    step: (k, c) => enemy(c, { moving: true, stride: 0.28, direction: turning(k + 20) }) },
  { name: "taida-fire-flinch", actor: "taida", weapon: "shotgun", frames: 70, step: (k, c) => {
    if (k === 5 || k === 45) c.fire();
    return enemy(c, { flinch: k >= 25 && k < 40 ? 1 - (k - 25) / 15 : 0, duck: k >= 50 && k < 64 ? Math.sin(Math.PI * (k - 50) / 14) : 0 }); } },
  { name: "taida-reload", actor: "taida", weapon: "shotgun", frames: 60,
    step: (k, c) => { if (k === 3) c.reload(); return enemy(c); } },
  { name: "taida-melee", actor: "taida", weapon: "shotgun", frames: 60,
    step: (k, c) => { if (k === 5) c.trigger("melee", 0.1); return enemy(c); } },
  { name: "taida-fallen", actor: "taida", weapon: "shotgun", frames: 90,
    step: (k, c) => { if (k === 5) c.trigger("fall"); return k < 5 ? enemy(c) : c.fallen(); } },
  { name: "allet-patrol-alert-fire", actor: "allet", weapon: "pistol", frames: 90, step: (k, c) => {
    if (k === 40 || k === 60) c.fire();
    return enemy(c, { moving: k < 30, combat: k >= 25 }); } },
];

// Review extras (A4a): paths the shipped golden does not drive.
const remote = (c, { moving = false, stride = 0.22, direction = FORWARD } = {}) => {
  if (moving) advance(c, 3, stride);
  return { name: moving ? "walk" : "ready", phase: c.s.phase ?? 0, motion: { walking: moving, stride, duck: 0, flinch: 0, locomotionWeight: moving ? 1 : 0, direction } };
};
SCENARIOS.push(
  { name: "x-remote-pistol", actor: "butter", weapon: "pistol", frames: 80, step: (k, c) => { if (k === 6 || k === 40) c.fireCue(); return remote(c, { moving: k > 30 && k < 60 }); } },
  { name: "x-remote-carbine-run", actor: "butter", weapon: "carbine", frames: 60, step: (k, c) => remote(c, { moving: true, stride: 0.28, direction: turning(k) }) },
  { name: "x-taida-respawn", actor: "taida", weapon: "shotgun", frames: 90, step: (k, c) => {
    if (k === 5) c.trigger("fall"); if (k === 50) c.respawn(); if (k === 70) c.fire();
    return k >= 5 && k < 50 ? c.fallen() : enemy(c, { moving: k > 55 && k < 66 }); } },
  { name: "x-allet-fire-respawn", actor: "allet", weapon: "pistol", frames: 70, step: (k, c) => {
    if (k === 10) c.fire(); if (k === 14) c.respawn(); if (k === 40) c.fire(); return enemy(c, { moving: k > 50 }); } },
  { name: "x-taida-offscreen", actor: "taida", weapon: "shotgun", frames: 80, step: (k, c) => {
    if (k === 20) c.visible(false); if (k === 45) c.visible(true); if (k === 30) c.fire(); return enemy(c, { moving: k < 60, stride: 0.28 }); } },
  { name: "x-layze-walk-fire", actor: "layze", weapon: "carbine", frames: 80, step: (k, c) => {
    if (k % 15 === 7) c.fire(); return enemy(c, { moving: k < 50, direction: turning(k) }); } },
  { name: "x-akimbo-roll", actor: "butter", weapon: "pistol", offhand: "pistol", frames: 70, step: (k, c) => {
    if (k === 3) c.fire(); if (k === 5) c.fire("offhand");
    return k >= 8 && k < 8 + 33 ? c.roll(k - 8, false) : player(c, { ads: 1, moving: k > 50 }); } },
  { name: "x-fire-roll-shotgun", actor: "butter", weapon: "shotgun", frames: 60, step: (k, c) => {
    if (k === 2) c.fire(); return k >= 6 && k < 6 + 33 ? c.roll(k - 6, false) : player(c, { ads: k > 45 ? 1 : 0 }); } },
  { name: "x-crouch-stand-carbine", actor: "butter", weapon: "carbine", frames: 70, step: (k, c) => player(c, { crouch: k > 10 && k < 40, moving: k > 25 && k < 55, ads: k > 50 ? 1 : 0 }) },
  { name: "x-canna-edit", actor: "butter", weapon: "cannaCannon", frames: 70, step: (k, c) => {
    if (k === 20) c.editPoses((poses) => { for (const p of Object.values(poses)) { if (p.at) p.at[1] += 0.06; if (p.bodyTurn !== undefined) p.bodyTurn += 0.2; } });
    if (k === 45) c.editPoses((poses) => { for (const p of Object.values(poses)) if (p.turn) p.turn[0] += 0.3; });
    return player(c, { moving: k > 50, ads: k > 30 && k < 40 ? 1 : 0 }); } },
  { name: "x-throw-walk-carbine", actor: "butter", weapon: "carbine", frames: 70, step: (k, c) => {
    const p = player(c, { moving: true });
    const t = (k - 5) * c.dt, release = 0.5 + Math.max(0, t - 0.25) * 1.6;
    if (k >= 5 && release < 1.36) Object.assign(p.motion, { action: "throw", clipTime: t < 0.25 ? 0.5 * (t / 0.25) ** 2 * (3 - 2 * (t / 0.25)) : release, clipUpper: true });
    return p; } },
);
// Review extras (A4a r2): the roll state entered and left from each other state
// (on ceo, the procedural roll: the roll state itself).
const R0 = 10, R1 = R0 + 33;
const rolling = (k) => k >= R0 && k < R1;
SCENARIOS.push(
  { name: "y-run-roll-run-carbine", actor: "butter", weapon: "carbine", frames: 70, step: (k, c) => {
    if (k === R1 || k === R1 + 1) c.fire();
    return rolling(k) ? c.roll(k - R0, false) : player(c, { moving: true, stride: 0.28, speed: 5, ads: k >= R1 ? 1 : 0 }); } },
  { name: "y-crouch-roll-crouch-shotgun", actor: "butter", weapon: "shotgun", frames: 70, step: (k, c) =>
    rolling(k) ? c.roll(k - R0, false) : player(c, { crouch: true, moving: k > R1 + 5, speed: 1.5 }) },
  { name: "y-walk-roll-walk-bare", actor: "butter", frames: 70, step: (k, c) =>
    rolling(k) ? c.roll(k - R0, false) : player(c, { moving: true }) },
  { name: "y-idle-roll-idle-bare", actor: "butter", frames: 60, step: (k, c) =>
    rolling(k) ? c.roll(k - R0, false) : { name: "idle", phase: 0, motion: {} } },
  { name: "y-reload-roll-pistol", actor: "butter", weapon: "pistol", frames: 80, step: (k, c) => {
    if (k === 4) c.reload(); return rolling(k) ? c.roll(k - R0, false) : player(c, { moving: k > R1 + 8 }); } },
  { name: "y-roll-toss-walk-carbine", actor: "butter", weapon: "carbine", frames: 70, step: (k, c) =>
    rolling(k) ? c.roll(k - R0, true) : player(c, { moving: k >= R1, ads: k > R1 + 10 ? 1 : 0 }) },
);
// Review extras (A4b): the hand carry, the draw fade, a held fall across a new life.
const RZ = (k, a) => k >= a && k < a + 33;
SCENARIOS.push(
  { name: "z-akimbo-roll-toss", actor: "butter", weapon: "pistol", offhand: "pistol", frames: 70, step: (k, c) => {
    if (k === 3) c.fire("offhand"); return RZ(k, 8) ? c.roll(k - 8, true) : player(c, { ads: 1, moving: k > 50 }); } },
  { name: "z-toss-respawn-toss", actor: "butter", weapon: "pistol", frames: 100, step: (k, c) => {
    if (k === 20) c.respawn(); return RZ(k, 5) ? c.roll(k - 5, true) : RZ(k, 50) ? c.roll(k - 50, true) : player(c, { moving: k > 85 }); } },
  { name: "z-roll-roll-toss-carbine", actor: "butter", weapon: "carbine", frames: 90, step: (k, c) =>
    RZ(k, 5) ? c.roll(k - 5, true) : RZ(k, 38) ? c.roll(k - 38, true) : player(c, { ads: k > 75 ? 1 : 0 }) },
  { name: "z-roll-roll-hug-carbine", actor: "butter", weapon: "carbine", frames: 90, step: (k, c) =>
    RZ(k, 5) ? c.roll(k - 5, false) : RZ(k, 38) ? c.roll(k - 38, true) : RZ(k, 71) ? c.roll(k - 71, false) : player(c) },
  { name: "z-swap-respawn", actor: "butter", weapon: "pistol", spare: "carbine", frames: 60, step: (k, c) => {
    if (k === 5 || k === 30) c.swap(); if (k === 8) c.respawn(); if (k === 40) c.fire(); return player(c, { ads: 1 }); } },
  { name: "z-swap-roll-toss", actor: "butter", weapon: "pistol", spare: "carbine", frames: 60, step: (k, c) => {
    if (k === 5) c.swap(); return RZ(k, 7) ? c.roll(k - 7, true) : player(c, { ads: 1 }); } },
  { name: "z-butter-fall-respawn-fall", actor: "butter", weapon: "carbine", frames: 300, step: (k, c) => {
    if (k === 130) c.respawn();
    if (k >= 5 && k < 130) return { name: "idle", phase: 0, motion: { action: "fall", clipTime: Math.min(c.clip("fall"), (k - 5) * c.dt) } };
    if (k >= 160) return { name: "idle", phase: 0, motion: { action: "fall", clipTime: Math.min(c.clip("fall"), (k - 160) * c.dt) } };
    return player(c, { moving: k > 135 }); } },
  { name: "z-taida-fall-respawn-fall", actor: "taida", weapon: "shotgun", frames: 200, step: (k, c) => {
    if (k === 5 || k === 90) c.trigger("fall"); if (k === 60) c.respawn(); if (k === 120) c.visible(false); if (k === 140) c.visible(true);
    if (k === 70) c.fire();
    return (k >= 5 && k < 60) || k >= 90 ? c.fallen() : enemy(c, { moving: k > 62 && k < 85 }); } },
  { name: "z-taida-melee-respawn", actor: "taida", weapon: "shotgun", frames: 60, step: (k, c) => {
    if (k === 5) c.trigger("melee", 0.1); if (k === 12) c.respawn(); if (k === 30) c.fire(); return enemy(c, { moving: k > 40 }); } },
  { name: "z-allet-melee-fall", actor: "allet", weapon: "pistol", frames: 120, step: (k, c) => {
    if (k === 5) c.trigger("melee", 0.1); if (k === 10) c.trigger("fall");
    return k >= 10 ? c.fallen() : enemy(c); } },
);
export const FRAME_STEP = STEP;
