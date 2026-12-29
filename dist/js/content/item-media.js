import { packed } from "./pack.js";
import marshmallowArt from "../../assets/item-art/marshmallow.png";
import marshmallowMArt from "../../assets/item-art/marshmallow-m.png";
import marshmallowLArt from "../../assets/item-art/marshmallow-l.png";
import budeulClothArt from "../../assets/item-art/budeul-cloth.png";
import cardboardArmorArt from "../../assets/item-art/cardboard-armor.png";
import softWoodArt from "../../assets/item-art/soft-wood.png";
import ironPowderArt from "../../assets/item-art/iron-powder.png";
import coilWireArt from "../../assets/item-art/coil-wire.png";
import circuitPieceArt from "../../assets/item-art/circuit-piece.png";
import batteryPackArt from "../../assets/item-art/battery-pack.png";
import explosiveMuffinArt from "../../assets/item-art/explosive-muffin.png";
import marieBombArt from "../../assets/item-art/marie-dynamite.png";
import toolsArt from "../../assets/item-art/tools.png";
import plateArt from "../../assets/item-art/plate.png";
import fuelArt from "../../assets/item-art/fuel.png";
import medicineArt from "../../assets/item-art/medicine.png";
import filterArt from "../../assets/item-art/filter.png";
import powderArt from "../../assets/item-art/powder.png";
import weaponPartsArt from "../../assets/item-art/weapon-parts.png";
import fistArt from "../../assets/item-art/fist.png";
import theExitArt from "../../assets/item-art/the-exit.png";
import polanMusketArt from "../../assets/item-art/polan-musket.png";
import coltCobraArt from "../../assets/item-art/colt-cobra.png";
import chopiAxeArt from "../../assets/item-art/chopi-axe.png";
import dianaAxeArt from "../../assets/item-art/diana-axe.png";
import cannaCannonArt from "../../assets/item-art/canna-cannon.png";
import gunCarbineArt from "../../assets/item-art/gun-carbine.png";
import gunSmgArt from "../../assets/item-art/gun-smg.png";
import gunShotgunArt from "../../assets/item-art/gun-shotgun.png";
import gunMarksmanArt from "../../assets/item-art/gun-marksman.png";
import gunGlockArt from "../../assets/item-art/gun-glock.png";
import gunM1911Art from "../../assets/item-art/gun-m1911.png";
import gunRagingBullArt from "../../assets/item-art/gun-raging-bull.png";
import ammoMacaronArt from "../../assets/item-art/ammo-macaron.png";
import ammoCandyArt from "../../assets/item-art/ammo-candy.png";
import ammoStarArt from "../../assets/item-art/ammo-star.png";
import ammoRockArt from "../../assets/item-art/ammo-rock.png";
import cardboardBoxArt from "../../assets/item-art/cardboard-box.png";
import quickMagArt from "../../assets/item-art/quick-mag.png";
import blueprintArt from "../../assets/item-art/blueprint.png";
import coordsArt from "../../assets/item-art/coords.png";
import serumArt from "../../assets/item-art/serum.png";
import transmitterArt from "../../assets/item-art/transmitter.png";
import manifestArt from "../../assets/item-art/manifest.png";
import clinicKeyArt from "../../assets/item-art/clinic-key.png";
import compassArt from "../../assets/item-art/compass.png";
import signalBadgeArt from "../../assets/item-art/signal-badge.png";
import foremanTagArt from "../../assets/item-art/foreman-tag.png";
import pebbleArt from "../../assets/item-art/pebble.png";
import holtzmanArt from "../../assets/item-art/holtzman.png";
import bagTravelArt from "../../assets/item-art/bag-travel.png";
import bagSchoolArt from "../../assets/item-art/bag-school.png";
import bagPouchArt from "../../assets/item-art/bag-pouch.png";
import gunSlingshotArt from "../../assets/item-art/gun-slingshot.png";
import vest2Art from "../../assets/item-art/vest-2.png";
import vest3Art from "../../assets/item-art/vest-3.png";
import vest4Art from "../../assets/item-art/vest-4.png";
import helmet1Art from "../../assets/item-art/helmet-1.png";
import helmet2Art from "../../assets/item-art/helmet-2.png";
import helmet3Art from "../../assets/item-art/helmet-3.png";
import helmet4Art from "../../assets/item-art/helmet-4.png";
import autoModuleArt from "../../assets/item-art/auto-module.png";
import extendedMagArt from "../../assets/item-art/extended-mag.png";
import reflexSightArt from "../../assets/item-art/reflex-sight.png";
import suppressorRifleArt from "../../assets/item-art/suppressor-rifle.png";
import suppressorPistolArt from "../../assets/item-art/suppressor-pistol.png";
import randomImage from "../../assets/item-art/random.png";
const BASE_ART = {
  medkit: marshmallowArt, marshmallowBite: marshmallowArt, medkitM: marshmallowMArt, medkitL: marshmallowLArt, bandage: budeulClothArt, vest: cardboardArmorArt,
  wood: softWoodArt, scrap: ironPowderArt, wire: coilWireArt, circuit: circuitPieceArt, battery: batteryPackArt,
  grenade: explosiveMuffinArt, "fire-grenade": marieBombArt,
  tools: toolsArt, plate: plateArt, fuel: fuelArt, medicine: medicineArt, filter: filterArt,
  powder: powderArt, weaponParts: weaponPartsArt, fist: fistArt,
  theExit: theExitArt, polanMusket: polanMusketArt, coltCobra: coltCobraArt, chopiAxe: chopiAxeArt, dianaAxe: dianaAxeArt,
  cannaCannon: cannaCannonArt,
  carbine: gunCarbineArt, smg: gunSmgArt, shotgun: gunShotgunArt, marksman: gunMarksmanArt,
  pistol: gunGlockArt, tt33: gunM1911Art, pm: gunRagingBullArt, slingshot: gunSlingshotArt, pebble: pebbleArt,
  cardboardBox: cardboardBoxArt, holtzman: holtzmanArt, backpack: bagPouchArt, schoolBag: bagSchoolArt, travelBag: bagTravelArt,
  helmet: helmet1Art, heavyHelmet: helmet2Art, swatHelmet: helmet3Art, sightHelmet: helmet4Art,
  heavyVest: vest2Art, tacticalSuit: vest3Art, armorVest4: vest4Art,
  suppressorLight: suppressorPistolArt, suppressorRifle: suppressorRifleArt, reflexSight: reflexSightArt, autoKitMarksman: autoModuleArt,
  extendedMag9: extendedMagArt, extendedMagRifle: extendedMagArt, extendedMagHeavy: extendedMagArt,
  quickMag9: quickMagArt, quickMagRifle: quickMagArt, quickMagHeavy: quickMagArt,
  blueprintSuppressor: blueprintArt, blueprintMagazine: blueprintArt, blueprintOptic: blueprintArt,
  foremanTag: foremanTagArt, signalBadge: signalBadgeArt, relic: compassArt, "clinic-key": clinicKeyArt,
  manifest: manifestArt, transmitter: transmitterArt, serum: serumArt, data: coordsArt,
};
const BASE_AMMO_ART = { Rusted: ammoMacaronArt, AP: ammoStarArt, Elite: ammoRockArt };
export const ART = packed("media", "items", { ...BASE_ART, random: randomImage });
export const randomArt = ART.random;
export const AMMO_ART = packed("media", "ammunition", { ...BASE_AMMO_ART, normal: ammoCandyArt });
export const BITE = packed("media", "bite", {
  wear: "bite", centres: [[80, 4], [32, 6], [56, 0], [86, 22], [26, 24], [70, 14], [42, 16], [84, 40]],
  rim: "#7a6067", radius: 13, tooth: 3.2, angles: [-0.55, 0, 0.55], centre: [55, 41],
});
