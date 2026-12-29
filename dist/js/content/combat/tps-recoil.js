// The third-person game's gun kick in angles (game rules angleRecoil, read by
// rules/combat/aim-rig.js through rules/combat/angle-recoil.js), by weapon
// family (content/weapons.js). Our own values, mild (user 2026-12-17: the
// shoulder game is built the TPS way, not with the top-down cursor's kick).
// pattern: each shot's [up, right] degrees in order; past its end it repeats
//   its last `loop` shots.
// jitter: degrees either way on each axis, on top.
// ads, crouch: shares of the kick aiming down sights / crouched.
// follow: s the camera takes to catch most of the gun's climb (it eases after it).
// reset: s without a shot that starts the pattern over.
// recoveryDelay, recovery: after the last shot, s before what is still owed
//   eases back to where the player held, and degrees a second it does.
const row = (pattern, values = {}) => Object.freeze({
  pattern: Object.freeze(pattern.map(shot => Object.freeze(shot))), loop: pattern.length,
  jitter: .06, ads: .6, crouch: .8, follow: .09, reset: .3, recoveryDelay: .12, recovery: 9, ...values,
});

export const TPS_RECOIL = Object.freeze({
  pistol: row([[.9, .08], [1, -.12], [1, .14], [1.05, -.1]], { jitter: .12, loop: 2 }),
  slingshot: row([[.3, 0]], { jitter: .05 }),
  // Full auto: a slow climb that leans one way and back.
  smg: row([[.22, .02], [.26, .06], [.28, -.04], [.27, .1], [.26, .12], [.24, -.08], [.23, -.12], [.22, .08], [.22, .12], [.2, -.1]], { loop: 4 }),
  carbine: row([[.3, .03], [.36, .08], [.4, .1], [.38, -.04], [.36, -.12], [.34, -.1], [.32, .08], [.3, .14], [.3, .1], [.28, -.1], [.28, -.14], [.28, .06]], { loop: 4 }),
  // The pintle takes up a share of the kick even during a sustained burst.
  mounted: row([[.64,.08],[.52,-.12],[.59,.15],[.56,.05],[.51,-.16],[.54,-.04]],
    { jitter: .055, loop: 4, follow: .027, settle: .29, recovery: 11 }),
  shotgun: row([[2.2, .25], [2.2, -.3]], { jitter: .25, follow: .11, recovery: 12, loop: 2 }),
  marksman: row([[1.6, .15], [1.7, -.18]], { jitter: .15, follow: .1, recovery: 10, loop: 2 }),
});
