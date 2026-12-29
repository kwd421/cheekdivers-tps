import { packed } from "../pack.js";

// wrapper: the colour of the wrapper a gun throws out when it fires the
// round (view/fx/candy-burst.js; user 2026-12-18): its candy's, as its tracer.
export const AMMO_PRESENTATION = Object.fromEntries(Object.entries({
  ammo9Rusted: { label: "권총 마카롱", candy: "macaron", tracer: 0xfa7b1a, wrapper: 0xfa7b1a },
  ammo9: { label: "권총 왕사탕", candy: "candy", tracer: 0xfc3947, wrapper: 0xfc3947 },
  ammo9AP: { label: "권총 별사탕", candy: "star", tracer: 0xb071ea, wrapper: 0xb071ea },
  ammo9Elite: { label: "권총 돌사탕", candy: "stone", tracer: 0xffffff, wrapper: 0xffffff },
  ammoRifleRusted: { label: "소총 마카롱", candy: "macaron", tracer: 0xfa7b1a, wrapper: 0xfa7b1a },
  ammoRifle: { label: "소총 왕사탕", candy: "candy", tracer: 0xfc3947, wrapper: 0xfc3947 },
  ammoRifleAP: { label: "소총 별사탕", candy: "star", tracer: 0xb071ea, wrapper: 0xb071ea },
  ammoRifleElite: { label: "소총 돌사탕", candy: "stone", tracer: 0xffffff, wrapper: 0xffffff },
  ammoHeavyRusted: { label: "정밀 소총 마카롱", candy: "macaron", tracer: 0xfa7b1a, wrapper: 0xfa7b1a },
  ammoHeavy: { label: "정밀 소총 왕사탕", candy: "candy", tracer: 0xfc3947, wrapper: 0xfc3947 },
  ammoHeavyAP: { label: "정밀 소총 별사탕", candy: "star", tracer: 0xb071ea, wrapper: 0xb071ea },
  ammoHeavyElite: { label: "정밀 소총 돌사탕", candy: "stone", tracer: 0xffffff, wrapper: 0xffffff },
  shellRusted: { label: "산탄 마카롱", candy: "macaron", tracer: 0xfa7b1a, wrapper: 0xfa7b1a },
  shell: { label: "산탄 왕사탕", candy: "candy", tracer: 0xfc3947, wrapper: 0xfc3947 },
  shellAP: { label: "산탄 별사탕", candy: "star", tracer: 0xb071ea, wrapper: 0xb071ea },
  shellElite: { label: "산탄 돌사탕", candy: "stone", tracer: 0xffffff, wrapper: 0xffffff },
  pebble: { label: "짱돌", candy: "stone", tracer: 0xffffff, wrapper: 0xffffff },
}).map(([id, def]) => [id, packed("ammunition", id, def)]));
