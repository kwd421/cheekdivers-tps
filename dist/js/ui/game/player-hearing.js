import * as THREE from "three";
import { soundAudibility, STEP_RADIUS } from "../../rules/ai/sound-perception.js";
import { ALARM } from "../../rules/ai/enemy/perception.js";
import { hostile } from "../../rules/simulation/team.js";
import { setHidden } from "../../engine/ui/core/dom.js";
import { viewportPan } from "../../engine/lib/geometry/viewport.js";

// Gunshot level off screen from an enemy not after the player (user 2026-11-05).
const STRAY_SHOT = 0.5;
const AUDIBLE = { planar: false, inclusive: true };
const VISIBLE_ALARM = { strength: 1 };
// Where her ears are over her feet, m (the shoulder camera's listener).
const LISTENER_HEIGHT = 1.4;
function transmission(sight, point, ear) {
  const t = sight.soundTransmission(point, ear);
  return Number.isFinite(t) ? Math.max(0, Math.min(1, t)) : 0;
}

// The same 90-degree arc as the old top border. Layered strokes keep its
// distance softness and dark backing without blur + drop-shadow filters:
// their first raster stalled Chrome's GPU thread 33-74 ms on Radeon 780M.
// Every sound uses this visual; hearing eligibility and memory stay below.
const ARC = "M43.9 43.9 A143 143 0 0 1 246.1 43.9";
const CUE_ART = `<svg viewBox="0 0 290 290" aria-hidden="true"><g fill="none" stroke-linecap="round">` +
  [[12, .02], [8, .04], [4, .07], [0, .12]].map(([spread, alpha]) =>
    `<path class="hearing-shadow" style="--spread:${spread}px;opacity:${alpha}" d="${ARC}"/>`).join("") +
  [[10, .01], [8, .03], [6, .06], [4, .1], [2, .16], [-2, .22], [-4, .22]].map(([spread, alpha]) =>
    `<path class="hearing-arc" style="--spread:${spread}px;--alpha:${alpha}" d="${ARC}"/>`).join("") +
  `<path class="hearing-arc core" d="${ARC}"/></g></svg>`;

// A direction-only memory of sounds the player can actually hear. These cues
// never expose an actor's current position or alter AI/bullet visibility.
// cues false: the sounds still play, no arc is drawn (rules hearingCues).
export class PlayerHearing {
  // marks: whether a wall hides a source's body from the camera (view/ai/actor-marks.js).
  constructor(player, render, sight, audio, cues = true, marks = null) {
    Object.assign(this, { player, render, sight, audio, marks });
    this.cues = [];
    this.layer = this.anchor = null;
    if (cues) this.mountCues();
    this.foot = new THREE.Vector3();
    this.ear = new THREE.Vector3();
    this.hearingInput = {};
    this.audible = {};
    this.screenPlayer = {};
    this.screenSound = {};
    // Stereo pan: the sound's side of the player as the camera faces
    // (viewportPan; top-down by screen distance, full at 2/3 of the
    // half-screen; from the shoulder by direction, behind included).
    this.panPlayer = { x: 0, y: 0, z: 0 };
    this.listener = new THREE.Vector3();
    // A burst can reuse the same obstruction for a few shots. The AI
    // retains its own exact queries. Never cache a pooled point by identity.
    const paths = new WeakMap();
    audio.transmission = (point, source) => {
      if (!point) return 1;
      const p = player.root.position;
      const ear = audio.ear ?? this.ear.set(p.x, p.y + LISTENER_HEIGHT, p.z);
      if (!source || !audio.context) return transmission(sight, point, ear);
      const now = audio.context.currentTime, revision = sight.world?.staticRevision;
      let path = paths.get(source);
      if (!path) {
        path = { src: new THREE.Vector3(), dst: new THREE.Vector3() };
        paths.set(source, path);
      } else if (now < path.until && path.revision === revision &&
          path.src.distanceToSquared(point) < .04 && path.dst.distanceToSquared(ear) < .04) return path.value;
      path.src.copy(point); path.dst.copy(ear);
      path.until = now + .15;
      path.revision = revision;
      return path.value = transmission(sight, point, ear);
    };
    audio.panOf = (point) => {
      const p = this.player.root.position, ear = this.panPlayer;
      ear.x = p.x; ear.y = p.y + 1; ear.z = p.z;
      return viewportPan(this.render.worldUI.current(), ear, point, 1.5);
    };
  }
  mountCues() {
    this.layer = document.createElement("div");
    this.layer.className = "player-hearing";
    this.layer.setAttribute("aria-hidden", "true");
    document.body.append(this.layer);
    // The ring rides the player's chest; the engine's world UI places it.
    this.anchor = this.render.worldUI.attach(this.layer, this.player.root, { lift: 1 });
    this.cues = Array.from({ length: 6 }, () => {
      const element = document.createElement("span");
      element.innerHTML = CUE_ART;
      element.hidden = true;
      this.layer.append(element);
      return { element, point: new THREE.Vector3(), life: 0, total: 1, source: null };
    });
  }
  onSound(event) {
    if ((event.kind === "gunshot" || event.kind === "alarm") && hostile(this.player.team, event.source?.team))
      this.hear(event.position, event.kind === "alarm" ? ALARM.heard : event.radius, event.source, event.kind, event);
  }
  footstep(enemy, distance) {
    enemy.audioStepTravel = (enemy.audioStepTravel || 0) + distance;
    if (enemy.audioStepTravel < .7) return;
    enemy.audioStepTravel %= .7;
    const p = enemy.root.position;
    return this.hear(this.foot.set(p.x, p.y + 1, p.z), enemy.actualMovementSpeed > 3 ? STEP_RADIUS.run : STEP_RADIUS.walk, enemy, "footstep");
  }
  hear(point, radius, source, kind, event = null) {
    if (this.player.dead || !source?.alive) return;
    const p = this.player.root.position;
    // The inspected original player filter uses 3D distance (inclusive edge),
    // while AI hearing uses planar distance. Neither has a strength cutoff.
    // An alarm call is also heard from any distance while its caller is on
    // screen (user 2026-11-05).
    this.hearingInput.position = point; this.hearingInput.radius = radius;
    const audible = soundAudibility(this.hearingInput, this.player, AUDIBLE, this.audible) ??
      (kind === "alarm" && this.onScreen(point) ? VISIBLE_ALARM : null);
    // Gunshots carry over the whole map (user 2026-11-03); only their
    // direction cue keeps the hearing range, like every other sound.
    if (!audible && kind !== "gunshot") return;
    // Query once per event. Render obstruction without changing either
    // faction's detection radius or dropping a sound outside the camera.
    const transmission = this.audio.transmission(point, kind === "gunshot" ? source : null);
    const gain = kind !== "gunshot" ? Math.sqrt(transmission)
      : source.canSee || source.threat?.combatCertain || this.onScreen(point) ? 1 : STRAY_SHOT;
    const multiplier = event?.volumeMultiplier ?? 1;
    if (kind === "gunshot" && gain > 0 && Number.isFinite(multiplier) && multiplier > 0)
      this.audio.weapon("shot", event?.weaponKind || source.weaponRuntime?.instance.kind,
        .65 * gain * multiplier, point, transmission);
    if (kind === "footstep" && gain > 0) this.audio.footstep(.045 * gain, point, 0, transmission);
    if (kind === "alarm" && gain > 0 && source.profile?.alarmVoice !== false) this.audio.shout(gain, point, transmission);
    const stepStrength = kind === "footstep" ? gain * audible.strength : undefined;
    if (!audible || !this.layer || this.visibleOnScreen(source)) return stepStrength;
    let cue = this.cues.find(c => c.life > 0 && c.source === source);
    // A quieter footstep must not shorten a still-visible gunshot indication.
    if (cue?.kind === "gunshot" && kind === "footstep") return stepStrength;
    cue ||= this.cues.find(c => c.life <= 0) || this.cues.reduce((a,b)=>a.life<b.life?a:b);
    cue.source = source;
    cue.kind = kind;
    cue.point.set(point.x, point.y, point.z);
    cue.total = cue.life = kind === "gunshot" ? 1 : .65;
    cue.strength = audible.strength;
    return stepStrength;
  }
  onScreen(point, lift = 0) {
    const s = this.render.worldUI.point(point, this.screenSound, lift);
    return Math.abs(s.ndcX) < 1 && Math.abs(s.ndcY) < 1 && Math.abs(s.z) < 1;
  }
  visibleOnScreen(source) {
    return Boolean(source?.visibleToPlayer) && this.onScreen(source.root.position, 1) && !this.marks?.covered(source);
  }
  update(dt) {
    for (const cue of this.cues) cue.life = Math.max(0, cue.life-dt);
    // A game that places its sounds in 3D (rules `listening`) hears them at
    // her head, turned as the camera looks (world-audio.js listen).
    if (this.audio.listening && this.render.worldUI.current()?.world) {
      // Follow the drop site during descent. The old body can be 30 m away.
      const shot = this.render.cinematic;
      const p = shot?.weight > 0 && shot.anchor ? shot.anchor : this.player.root.position;
      this.listener.set(p.x, p.y + LISTENER_HEIGHT, p.z);
      this.audio.listen(this.listener, this.render.worldUI.current());
    }
  }
  draw() {
    if (!this.layer) return;
    const ui = this.render.worldUI, at = ui.point(this.player.root, this.screenPlayer, 1);
    this.layer.hidden = this.player.dead;
    for (const cue of this.cues) {
      // Visibility is refreshed after movement, and the camera can reveal the
      // source after the sound was received. Never replay a cue on re-hiding.
      if (cue.life > 0 && this.visibleOnScreen(cue.source)) cue.life = 0;
      setHidden(cue.element, cue.life <= 0);
      if (cue.life <= 0) continue;
      const sound = ui.point(cue.point, this.screenSound);
      const dx = sound.x - at.x, dy = sound.y - at.y;
      cue.element.style.transform = `rotate(${Math.atan2(dx,-dy)}rad)`;
      cue.element.style.opacity = String((cue.life/cue.total)*(.45+.55*cue.strength));
      cue.element.style.setProperty("--far", (1 - cue.strength).toFixed(2));
      cue.element.classList.toggle("gunshot", cue.kind === "gunshot");
    }
  }
  dispose() {
    if (!this.layer) return;
    this.render.worldUI.detach(this.anchor);
    this.layer.remove();
  }
}
