# Combat readiness gates

- An intact ranged weapon with an empty magazine and reserve starts reloading after its normal runtime update, before attack intent, firing-lane and ally checks. Existing reload clocks are retained. Broken/exhausted weapons still become melee, and explicit melee actors do not reload. Weapon clocks now advance through brief flinch/reaction/signal interruptions; these still prevent attacks, but do not freeze a reload or recovery. Firing checks and weapon timings are unchanged.
- Melee decision and execution share actor-root reach: horizontal distance ≤1.4m and 3D distance <1.8m. This retains the ordinary flat-map approach distance while preventing a stationary height difference from granting an intent that execution always rejects. The final chest-to-chest physical strike ray remains required.
- Visual `lastSeen.y` is an aim height (root +0.78m crouched / +0.98m standing), so a confirmed sighting records `rootY` separately. The decision uses that observed root height; execution uses current actor roots. No terrain-floor guess or unseen position tracking is added. Old saves acquire `rootY` on the next confirmed observation before melee intent is granted.
- A target moving after an observation can still invalidate a strike. Disconnected/stacked-floor navigation and unreachable targets are outside this narrow correction. Syntax/static checks do not establish live reload or elevated-melee behavior; actual gameplay observation remains separate.

- Brief ranged flinch pauses rather than erases an in-progress aim when combat, visible contact, and attack intent still hold. Melee, dry weapons, lost contact, and invalid intent retain their reset rules. All physical and friendly-fire checks still run before firing. This prevents repeated hits from permanently starving longer aim windups. An interrupted signal is abandoned for its existing 18-second cooldown instead of restarting indefinitely. These are REEDLINE behavior choices, not measured original-game timings.

## Partially exposed ranged targets

The 2026-10-11 source review retains the exposure/aim geometry below as a
REEDLINE adapter. Original receiver-transform placement is not recovered;
`source-perception-geometry.md` explains why the verified source equations
are not activated with a guessed player-root or body-center anchor.

Planning and execution now share one torso-first physical-lane selection. A
blocked current torso lane can use the successful head sample from the latest
confirmed visual observation, provided both the current head safety lane and
that recorded head lane are physically clear. Live head coordinates are used
only for the safety check; the fallback aim point is the recorded sample. A
clear torso lane does not select a head just because an ally occupies it.
Chest-to-muzzle and current/stored physical aim gates remain. The later shared
same-side policy excludes current NPC allies from projectile contacts, so its
ally gates return false without a wait/yield; see `shared-shot-resolution.md`.

The existing exposure query still casts exactly its head (root +1.48m crouched /
+1.7m standing) and torso (+0.8m / +1.04m) vision rays. It now returns the
successful sample points as optional observation output without extra vision
rays. Head eligibility is replaced on every observation, cleared on sight/FOV/
range loss, granted only on confirmed contact and deliberately not persisted.
Restore clears it and defaults to unconfirmed visibility until ordinary physical
observation. `lastSeen.y` remains +0.78m / +0.98m, including its existing `rootY`;
pursuit, certainty clues and melee do not inherit the head aim point.

Scavs still use the latest confirmed observation. Legacy ranged actors freeze
the selected aim point at windup start and retain their final stored-lane and
policy-aware ally rechecks. The existing saved firing target retains that frozen point;
no new snapshot field or saved visibility grants a fresh head fallback.

This intentionally makes head contacts more frequent when only the head is
exposed. Actual NPC head contacts retain the existing 1.55 multiplier and helmet
protection; no damage/spread/timing constants change. This is a bounded REEDLINE
behavior choice, not verified original-game targeting. The low-cover failure
was identified in source, not reproduced in gameplay. Syntax/diff checks and
independent source review do not verify crouch/standing cover, moving targets,
same-side projectile passage, legacy windups or save/resume in live combat.
