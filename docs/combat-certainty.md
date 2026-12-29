# Event-driven combat certainty

Actual hostile incoming damage, a nearby audible/witnessed allied hit or death,
and recognized physical visual contact establish combat certainty. Unknown
gunshots, footsteps, alarms, generic impacts, near misses and known friendly
fire remain danger/investigation evidence. Known friendly-fire deaths retain
their cause through save/resume and later corpse discovery.

Certainty and visibility are separate. ThreatResponse retains a bounded
combatUntil and an event-derived combatPoint. The existing threat-memory
durations are reused: visual contact 9 seconds, hostile hit/ally hit 18 seconds,
allied death 24 seconds. Those are REEDLINE tuning, not measured original-game
timings. Only those confirming events renew certainty; ordinary sounds do not.

- lastSeen/lastSeenTime contain physical visual observations. Aim height and
  observed rootY remain separate for the existing elevated-melee readiness gate.
  A separately retained successful head sample can supply the bounded low-cover
  ranged fallback described in `combat-readiness.md`; it never changes pursuit
  or certainty clues. Every observation replaces its eligibility; absent or
  unconfirmed head exposure and restore clear it. The ordinary exposure rays,
  recognition gates and cadence are reused.
- Incoming damage supplies the existing approximate 9m reverse-bearing clue.
  An allied event supplies the victim location, with ordinary acoustic
  uncertainty when only heard. Neither supplies a hidden shooter's coordinates.
- During sight loss, combat continues toward the last confirmed visual point or
  a newer actual incoming-hit/heard-player clue. An allied victim does not
  overwrite an active encounter's confirmed target. combatStartedAt prevents
  a previous encounter's old visual/sound memory from overriding a new event.
- At the remembered point, or after an approach failure, the actor searches the
  existing 2.5/4.5m local pattern while remaining in combat. A materially shifted
  clue exits that local search and resumes pursuit. Certainty expiry starts the
  ordinary bounded investigation/search/return flow, not a 0.8s sight-loss drop.
- Attacks still require current physical exposure, combat attack intent, range,
  facing and the existing muzzle/target/ally gates. This adds no blind fire,
  suppression, omniscient tracking, concealment or cover-position planning.
  Ranged planning and execution prefer the physical torso lane; only a blocked
  torso permits a recorded confirmed head sample with clear current/stored head
  lanes. Ally obstruction never triggers this fallback.

Explicit allyHit/casualty audio events outrank uncertain gunshots in the existing
single-event hearing selection. Scheduled listeners still use the ordinary
attenuated hearing query; immediate visual witnesses still require distance,
FOV and physical sight. Player-caused damage and known NPC friendly fire use the
same event interface with explicit hostile provenance. Event ordering between
receiveHit and notifyDamage does not grant sight or leak shooter coordinates.
New certainty established by hearing in a perception update promotes an already
physically visible target within that update, so the victim clue is never used
as an interim attack target.

Save/resume retains certainty timestamps and points, encounter start, uncertain
sound clue, local-search center and known friendly-fire casualty cause. Legacy
saves recover only remaining visual contact/lost-sight memory or already-visual
combat, without restarting its timer. Older hit/casualty evidence did not record
friendly-fire provenance, so it remains danger rather than newly inferred
hostility. Existing health, equipment, ammo, reload and diagnostic state are not
refilled or reset by this migration.

Campaign cues and the read-only lab distinguish combat pursuit/local search,
combat certainty and direct visibility. Existing hit-perception diagnostics add
certainty fields without additional rays or changing their reporting deadline.

## Confirmed combat recognition and weapon reach

Quiet detection retains the existing archetype/map vision distance, crouch
multiplier and FOV (narrowed at night). Once combat certainty is established, visual
recognition uses max(unscaled base vision, equipped weapon effective range);
no cap from the player's view range (removed 2026-10-24). Night/crouch initial-concealment multipliers
do not shorten that active-combat observation. Actual FOV/turning, terrain,
walls, doors, trunks and roof exposure checks are unchanged. An incoming hit
still supplies only its approximate bearing until physical sight succeeds.

Decision and execution share rangedReach from the equipped WeaponRuntime rules:
currently pistol 28m, carbine 50m, shotgun 19m and marksman 30.7 before mods.
The M-7 value is now the qualified M14 reference in REEDLINE world units;
the original-world-unit-to-meter conversion remains unverified. See
`m14-core-spread-contract.md` for the later marksman-only migration.
Without a runtime, the prior profile.range * 1.05 is the compatibility fallback.
The 320m projectile trace bound is never a perception or engagement distance.
This deliberately changes NPC engagement balance: the authored 14/17/21m
profile distances no longer veto a visible, armed shot inside weapon reach.
These are REEDLINE choices, not verified original-game distances. The campaign
environment/player vision cap still bounds recognition (20–32m by daylight).

Ordinary observation stores its actual recognition mode, distance, effective
range and first rejecting gate (range, FOV or physical occlusion). Campaign
pursuit cues show that gate; hit-perception logs include recognition mode,
quiet range and equipped reach. No extra ordinary perception raycasts are added.
Live manual observation is still needed to identify a particular encounter's
blocker and verify return fire, walls and quiet detection after this correction.

Syntax checks, build and static event/save/navigation review are allowed checks;
live combat feel, sight interruption, pursuit and save/resume still require
ordinary manual gameplay observation. No automated tests, harnesses, state
injection or scripted gameplay were added or run.
