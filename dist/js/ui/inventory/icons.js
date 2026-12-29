import { INK } from "../combat/hud-ink.js";
import { weaponFamily, WEAPONS, MELEE_WEAPONS } from "../../content/weapons.js";

// Item illustrations: code-drawn paths, except the items that take Trickcal
// art (user, 2026-11-07; icons from namu.wiki, and for the materials Trickcal
// has none for, GPT drawings in its style): ART below, drawn whole.
// 마리의 특제 폭탄: GPT's dynamite in the Trickcal style (user 2026-11-07: not
// the square skill card).
// The random pick (G): GPT's Trickcal-style question mark.
// Bare hands (the melee slot): a Trickcal fist cut out of its splash art.
// Taida's four guns, Polan's musket, The Exit and the Colt Cobra are side
// views of their held GLBs, including the Colt's roll correction. The other
// pistols are side renders too, except the Glock (GPT, user 2026-11-10).
// Rounds are candies by grade: 마카롱, 왕사탕, 별사탕 (AP), 돌사탕 (GPT, user 2026-11-07).
// GPT's Trickcal-style drawings for the gear, attachments and quest items (2026-11-07, fetched 11-11).
import { ART, AMMO_ART, BITE } from "../../content/item-media.js";
export { randomArt } from "../../content/item-media.js";
const ammoArt = (kind) => /^(ammo|shell)/.test(kind) &&
  (AMMO_ART[/(Rusted|AP|Elite)$/.exec(kind)?.[1]] || AMMO_ART.normal);
// Guns and melee weapons: art lying muzzle (axe head) right, top up, trimmed
// to the weapon; ASPECT is its height / width. Slots lay it corner to corner,
// muzzle to the top right (.weapon-icon, user 2026-11-10).
const isWeapon = (kind) => Boolean(WEAPONS[kind] || MELEE_WEAPONS[kind]);
const ASPECT = { carbine: 230 / 600, smg: 153 / 600, shotgun: 139 / 600, marksman: 165 / 600, pistol: 0.692, tt33: 0.633, pm: 0.385,
  slingshot: 0.462, theExit: 188 / 600, polanMusket: 137 / 600, coltCobra: 432 / 600, chopiAxe: 0.461, dianaAxe: 0.637, cannaCannon: 0.35 };
// Long guns fill the wide 150 box; the pistol (x 20-80, y 29-68) gets the
// item box centred on its drawing so it sits like the other icons.
const GUN_VIEW = { pistol: "-5 7 110 82" };
const gun = {
  pistol: "M20 29h60v12H53l-4 27H31l4-26H20z M54 43h15v9H53",
  carbine: "M8 43l23-12h45v-6h12v7h48v6H81l-9 6-4 18H55l-3-16H30L9 54z",
  smg: "M8 43l23-12h45v-6h12v7h48v6H81l-9 6-4 18H55l-3-16H30L9 54z",
  shotgun:
    "M8 42l24-11h42v2h64v5H91v8H60l-4 17H44l2-20H31L8 54z M91 42h41v5H91",
  marksman:
    "M8 38h29v-6h47v-6h22v7h35v6H86l-12 8-6 15H55l3-18H29L9 51z M62 23h43v-9H62z M70 23v8m26-8v8",
};
const paths = {
  actionKit:
    "M28 28h56v29H28z M38 18h12v10m18-10h8v10 M37 38h35m-27 9h18 M32 57v12m14-12v12m14-12v12m14-12v12",
  blueprint:
    "M25 10h60v61H25z M32 21h42m-42 10h42 M37 44h29v18H37z M69 41v24m-38-9h9",
  suppressor: "M19 30h71v25H19z M25 30v25m53-25v25 M90 35h7v15h-7",
  optic: "M27 61V25l12-13h36l12 13v36z M39 25h36v25H39z M19 63h77v8H19",
  extendedMag:
    "M32 12h37l8 53-30 7-11-25z M40 23h23m-21 12h24m-20 12h23m-17 12h20",
  quickMag: "M35 12h38l-3 39H38z M30 52h48v11H30z M39 63v9h28v-9",

  foremanTag: "M34 16h42v49H34z M45 24h20v10H45z M43 45h24m-24 9h24 M55 16V6",
  signalBadge:
    "M55 10l28 12v26L55 72 27 48V22z M42 30h26v20H42z M49 30V16m14 14 7-14",
  wood: "M14 25l77-10 7 18-77 12z M17 49l77-10 5 18-77 12z M26 30l54-7m-50 31 50-7",

  ammo9: "M36 24q7-16 14 0v40H36z M60 24q7-16 14 0v40H60z M33 59h20m4 0h20",
  ammoRifle:
    "M35 27l7-18 7 18v38H35z M60 27l7-18 7 18v38H60z M35 51h14m11 0h14",
  ammoHeavy:
    "M32 31l9-24 9 24v37H32z M61 31l9-24 9 24v37H61z M32 52h18m11 0h18",
  shell: "M29 20h24v45H29z M60 20h24v45H60z M29 55h24m7 0h24",
  medkit:
    "M19 29h73v36H19z M39 28v-8h31v8 M49 35h13v7h10v12H62v8H49v-8H39V42h10z",
  holtzman: "M55 14a30 30 0 1 0 .1 0z M55 28a16 16 0 1 0 .1 0z M55 8v8m0 48v8M27 55h8m36 0h8",
  cardboardBox:
    "M27 29l28-11 28 11v33L55 73 27 62z M27 29l28 11 28-11 M55 40v33 M41 23l28 11v7",
  bandage: "M28 27l38-9 18 37-38 12z M37 32l28-7m-23 18 28-7m-22 17 28-7",
  grenade: "M40 30h30v8H40z M47 30v-9h16v9 M63 22l13-8 6 6 M55 38c-20 0-25 14-25 22 0 9 9 15 25 15s25-6 25-15c0-8-5-22-25-22z M38 52h34m-34 10h34",
  "fire-grenade": "M40 30h30v8H40z M47 30v-9h16v9 M63 22l13-8 6 6 M55 38c-20 0-25 14-25 22 0 9 9 15 25 15s25-6 25-15c0-8-5-22-25-22z M55 70c-8 0-11-6-8-12 2 3 4 3 4 0 0-5 4-8 4-12 5 4 9 10 9 16 0 5-4 8-9 8z",
  // Bare hands (the empty melee slot): a fist, knuckles forward.
  fist: "M30 36q0-9 9-9h3q3-7 10-1q4-6 10 0q4-6 10 0q9 0 9 9v14q0 20-22 22H48q-18-2-18-20z M43 27v11m12-12v12m12-12v12 M30 46q15-4 24 6",
  helmet: "M22 49c0-44 64-44 64 0l8 8H15z M27 58v11h21m32-11v11H62 M52 18v26",
  vest: "M32 15l15 6h15l15-6 9 13-7 18v24H30V46L21 28z M43 25v39m23-39v39 M34 38h41v18H34z",
  backpack:
    "M31 23h46q8 0 8 10v33H23V33q0-10 8-10z M42 23v-9h24v9 M31 46h46v20H31z M20 35h-6v28h9m64-28h7v28h-7 M34 29v12m40-12v12",
  scrap:
    "M21 31l26-15 9 14-19 12 13 13-15 13-21-27z M67 22l17 3-3 36-20-2z M48 53l14-7 17 19-20 6z",
  wire: "M55 19c-39 0-39 46 0 46s39-46 0-46zm0 10c25 0 25 26 0 26s-25-26 0-26z M78 60l13 9m-58-9L19 74",
  circuit:
    "M26 17h58v52H26z M41 31h26v25H41z M20 28h6m-6 13h6m-6 14h6m58-27h7m-7 13h7m-7 14h7 M41 17V9m15 8V9m14 8V9",
  tools: "M20 23h73v44H20z M39 23v-9h34v9 M22 35h69 M50 33h11v9H50z M32 53h47",
  plate: "M19 24l63-9 10 43-62 12z M28 31l43-7m-38 19 43-7m-40 19 43-7",
  battery:
    "M24 24h65v43H24z M32 24V13h15v11m21 0V13h14v11 M36 35v17m-8-9h17m22 0h14",
  fuel: "M34 20h39l13 12v36H25V29z M39 20v-9h21v9 M69 19l7-9 13 8-7 11 M35 34l39 25m0-25L35 59",
  medicine: "M42 9h27v13l9 11v36H33V33l9-11z M45 40h13v-9m-13 9v12m-9-12h24",
  filter:
    "M30 23h52v39H30z M30 23q26-17 52 0m-52 39q26 17 52 0 M41 26v33m10-33v36m10-36v36m10-36v33",
  relic: "M55 16a25 25 0 1 0 0 50 25 25 0 1 0 0-50 M55 12V5 M44 53l7-30 15 22z",
  "clinic-key":
    "M40 22a13 13 0 1 0 0 26 13 13 0 1 0 0-26 M51 43l30 24m-10-17-7 8m16-1-7 8",
  slingshot: "M34 14l16 34 16-34 M50 48v36 M34 14l16 22 16-22",
  pebble: "M36 52c-2-12 9-21 22-20s22 9 20 21-14 16-27 14-14-6-15-15z",
  manifest: "M30 13h44l10 12v44H30z M72 14v14h11 M41 38h30m-30 10h30m-30 10h18",
  transmitter:
    "M35 24h40v42H35z M45 24V10m17 14 8-18 M45 33h20v12H45z M44 54h4m9 0h9",
  serum: "M24 31h64v35H24z M35 31V12h12v19m13 0V12h12v19 M39 40h35m-35 9h35",
  data: "M36 14h43v53H27V24z M41 14v24h26V14 M39 49h28v18H39z",
};
// An empty slot's hint: the drawing of what goes there, outline only.
export function slotHintIcon(kind) {
  const view = GUN_VIEW[kind] || "0 0 110 82";
  return `<svg viewBox="${view}" data-hint="${kind}" aria-hidden="true"><path d="${gun[kind] || paths[kind]}" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"/></svg>`;
}
// Hint paths sit anywhere in their 110x82 box; each slot hint is drawn
// centred on its own outline (measured once per kind while shown).
const hintBoxes = new Map();
export function fitSlotHints(root) {
  for (const svg of root.querySelectorAll("svg[data-hint]")) {
    const kind = svg.dataset.hint;
    if (!hintBoxes.has(kind)) {
      const b = svg.firstElementChild.getBBox();
      if (!b.width) continue;
      hintBoxes.set(kind, `${b.x - 3} ${b.y - 3} ${b.width + 6} ${b.height + 6}`);
    }
    svg.setAttribute("viewBox", hintBoxes.get(kind));
  }
}
// Wear drawn on the picture (item def `wear: "bite"`, the marshmallows): bites
// out of the top, more as the durability runs down. A bite is a big circle with
// three tooth notches facing the middle, rimmed in the art's outline brown
// (only over the solid body, not a soft glow).
const BITES = BITE.centres;
const BITE_RIM = BITE.rim; // sampled from marshmallow.png's outline
export const biteShare = (value, def) =>
  def?.wear === BITE.wear && value?.durability !== undefined ? 1 - value.durability / def.durability : 0;
function biteCircles(n) {
  return BITES.slice(0, n).map(([x, y]) => {
    const a = Math.atan2(BITE.centre[1] - y, BITE.centre[0] - x);
    return `<circle cx="${x}" cy="${y}" r="${BITE.radius}"/>` + BITE.angles.map((d) =>
      `<circle cx="${(x + BITE.radius * Math.cos(a + d)).toFixed(1)}" cy="${(y + BITE.radius * Math.sin(a + d)).toFixed(1)}" r="${BITE.tooth}"/>`).join("");
  }).join("");
}
// Each icon gets its own mask ids: a shared id resolves to the first copy in
// the page, and that one may sit in a hidden HUD (the art then vanishes).
let biteIds = 0;
function bitten(art, share) {
  const n = Math.min(BITES.length, Math.ceil(share * (BITES.length - 1))), c = biteCircles(n), id = "bite" + ++biteIds;
  const image = `<image href="${art}" x="14" y="0" width="82" height="82"/>`;
  return `<svg viewBox="0 0 110 82" aria-hidden="true"><defs><mask id="${id}"><rect width="110" height="82" fill="#fff"/><g fill="#000">${c}</g></mask>` +
    `<filter id="${id}f"><feComponentTransfer><feFuncA type="discrete" tableValues="0 0 1"/></feComponentTransfer></filter>` +
    `<mask id="${id}a" mask-type="alpha"><g filter="url(#${id}f)">${image}</g></mask></defs><g mask="url(#${id})">${image}` +
    `<g mask="url(#${id}a)" fill="none" stroke="${BITE_RIM}" stroke-width="${BITE.tooth}">${c}</g></g></svg>`;
}
// The item's picture file, if it has one; itemIcon draws the others.
export const itemArt = (kind) => ART[kind] || ammoArt(kind) || (isWeapon(kind) && ART[weaponFamily(kind)]) || null;
export function itemIcon(kind, bite = 0) {
  const armed = isWeapon(kind), art = itemArt(kind);
  if (art && bite > 0.001) return bitten(art, bite);
  if (art && armed) {
    const a = ASPECT[kind] ?? ASPECT[weaponFamily(kind)] ?? 0.4;
    return `<svg class="weapon-icon" style="--a:${a}" viewBox="0 0 100 ${100 * a}" aria-hidden="true"><image href="${art}" x="0" y="0" width="100" height="${100 * a}"/></svg>`;
  }
  if (art)
    return `<svg viewBox="0 0 110 82" aria-hidden="true"><image href="${art}" x="14" y="0" width="82" height="82"/></svg>`;
  const alias =
    {
      ammo9AP: "ammo9",
      ammoRifleAP: "ammoRifle",
      ammoHeavyAP: "ammoHeavy",
      shellAP: "shell",
      ammo9Rusted: "ammo9",
      ammo9Elite: "ammo9",
      ammoRifleRusted: "ammoRifle",
      ammoRifleElite: "ammoRifle",
      ammoHeavyRusted: "ammoHeavy",
      ammoHeavyElite: "ammoHeavy",
      shellRusted: "shell",
      shellElite: "shell",
      heavyVest: "vest",
      tacticalSuit: "vest",
      heavyHelmet: "helmet",
      swatHelmet: "helmet",
      armorVest4: "vest",
      sightHelmet: "helmet",
      powder: "medicine",
      autoKitMarksman: "actionKit",
    }[kind] ||
    (kind.startsWith("blueprint")
      ? "blueprint"
      : kind === "weaponParts"
        ? "tools"
        : null) ||
    (kind.startsWith("suppressor")
      ? "suppressor"
      : kind === "reflexSight"
        ? "optic"
        : kind.startsWith("extendedMag")
          ? "extendedMag"
          : kind.startsWith("quickMag")
            ? "quickMag"
            : kind);
  const family = weaponFamily(kind), weapon = gun[family],
    path = weapon || paths[alias] || paths.scrap;
  const view = GUN_VIEW[family] || (weapon ? "0 0 150 82" : "0 0 110 82");
  const color = kind.endsWith("AP")
    ? "#e29864"
    : kind === "fire-grenade"
      ? INK.over // the fire grenade reads red, the HUD's danger red
    : kind === "carbine" || kind === "smg"
      ? "#ba8756"
      : kind === "medkit" || kind === "medicine"
        ? "#d6c8b3"
        : kind === "holtzman"
        ? "#7ee0ea"
      : kind.startsWith("ammo") || kind === "shell" || kind === "cardboardBox"
          ? "#c8ad68"
          : "#a8b8ab";
  return `<svg viewBox="${view}" aria-hidden="true"><path d="${path}" fill="${color}" fill-opacity=".27" stroke="${color}" stroke-width="3" stroke-linejoin="round"/><path d="${path}" fill="none" stroke="#e5e5ce" stroke-opacity=".23" stroke-width="1" transform="translate(0,-1)"/>${kind.endsWith("AP") ? '<text x="88" y="19" font-family="sans-serif" font-size="16" font-weight="bold" text-anchor="end" fill="#ffe6b4">AP</text>' : ""}</svg>`;
}
