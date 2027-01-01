import impacts from "../../../assets/hits/contact.mp3";
import body from "../../../assets/hits/body.wav";
import weakPoint from "../../../assets/hits/weak-point.wav";
import slingshot1 from "../../../assets/hits/slingshot-1.mp3";
import slingshot2 from "../../../assets/hits/slingshot-2.mp3";
import slingshot3 from "../../../assets/hits/slingshot-3.mp3";
import { contactLow, candyBreak, incomingHit } from "./field-clips.js";

const contacts = (...starts) => starts.map(offset => ({url:impacts, sampleRate:32000, offset, duration:.18}));
// Recorded hit confirms (user, 2026-10-28), CC0 (LICENSE.txt beside them):
// the body hit made lighter (BenParamoreAudio; its low end and tail cut),
// and the weak point hit the same hit ringing like metal at B6. A weapon with
// rules.hitSound has its own body hit (the slingshot: the bow recording's
// arrow hits, user 2026-11-07); weak point hits keep the ring.
export const HIT_SOUNDS = { torso: contacts(0, .18), crack: contacts(.36, .54),
  body: [{ url: body, under: contactLow }], weakPoint: [weakPoint],
  down: [candyBreak], hurt: incomingHit, slingshot: [slingshot1, slingshot2, slingshot3] };
