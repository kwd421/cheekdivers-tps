import impacts from "../../../assets/hits/contact.mp3";
import body from "../../../assets/hits/body.wav";
import weakPoint from "../../../assets/hits/weak-point.wav";
import slingshot1 from "../../../assets/hits/slingshot-1.mp3";
import slingshot2 from "../../../assets/hits/slingshot-2.mp3";
import slingshot3 from "../../../assets/hits/slingshot-3.mp3";
import { contactLow, candyBreak, incomingHit } from "./field-clips.js";

// One decoded sheet, one voice per impact, including the settling gear.
const contacts = (duration, ...starts) => starts.map(offset => ({url:impacts, sampleRate:32000, offset, duration}));
// Leave the strike intact. Let the gear settle under it, before the second clatter.
const finish = offset => [{url:impacts, sampleRate:32000, offset, duration:.242, fadeOut:.18}];
// Recorded hit confirms (user, 2026-10-28), CC0 (LICENSE.txt beside them):
// the body hit made lighter (BenParamoreAudio; its low end and tail cut),
// and the weak point hit the same hit ringing like metal at B6. A weapon with
// rules.hitSound has its own body hit (the slingshot: the bow recording's
// arrow hits, user 2026-11-07); weak point hits keep the ring.
export const HIT_SOUNDS = {
  torso: contacts(.165, 0, .165), plate: contacts(.18, .33, .51),
  crack: contacts(.195, .69, .885), chip: contacts(.215, 1.08),
  downSoft: finish(1.295), downPlate: finish(1.69), downCrit: finish(2.085),
  stock: contacts(.295, 2.48), bayonet: contacts(.33, 2.775),
  body: [{ url: body, under: contactLow }], weakPoint: [weakPoint],
  down: [candyBreak], hurt: incomingHit, slingshot: [slingshot1, slingshot2, slingshot3] };
