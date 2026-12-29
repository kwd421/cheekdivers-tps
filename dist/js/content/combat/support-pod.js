// When a landed support pod (rules/combat/support-deliveries.js, its look
// view/combat/support-deliveries-view.js) opens and hands out its packs,
// seconds after landing. A pack can be taken once it has come out and landed:
// pack i flies at opensAt + packsOut + i * packStep for packFlight seconds
// (user 2026-12-07: the items come out of it, not appear).
// reach: the pod's half width (m), added to the hand's reach: its packs are
// taken from anywhere around it.
export const SUPPORT_POD = { dropSeconds: .35, emptyHold: .72, opensAt: .5, packsOut: .2, packStep: .12, packFlight: .5, reach: .8 };
export const packOutAt = (i) => SUPPORT_POD.opensAt + SUPPORT_POD.packsOut + i * SUPPORT_POD.packStep;
export const packReadyAt = (i) => packOutAt(i) + SUPPORT_POD.packFlight;

// The reinforcement pod (content/calls.js `reinforce`, rules/combat/reinforcement.js;
// the look content/fx/reinforce-pod.js; user 2026-12-07: a downed player comes
// back out of a fridge pod). Automatic drops centre on a clear point
// autoDistance metres from the last fall. After descentSeconds in flight,
// the doors open at opensAt, the rider (standing hidden inside since landing) steps out at emergeAt (walking `walk`
// m forward over walkSeconds, no control for holdSeconds in all, protected
// through that walk and for guardSeconds after regaining control), back at
// `health` of the bar. threshold: metres from centre to her first visible step
// through the open front. The squad shares all tickets.
// At zero, one ticket returns after two minutes (https://helldivers.wiki.gg/wiki/Reinforce).
export const REINFORCE_POD = {
  perPlayer: 5, refill: 120, autoDistance: 30, clearance: 8, descentSeconds: 5, opensAt: 1.3, emergeAt: 1.6,
  threshold: .43, walk: 1.12, walkSeconds: .9, holdSeconds: 1.1, guardSeconds: 2, health: 1,
};
// Unassisted drop. Keep the pod's two seconds of protection after control
// returns. The time spent pulling free is separate from the descent.
export const APOSTLE_DIVE = {
  dive: true, clearance: 24, descentSeconds: 3, emergeAt: 2.08, walk: .67, walkSeconds: .52, holdSeconds: .62,
};
// Metres above the ordinary arc and seconds before impact. The camera
// changes pace on the same beats as the air, rumble and ground dust.
export const REINFORCE_DROP = { extraHeight: 68, rumble: 1.45, rush: .42, gust: .12 };
