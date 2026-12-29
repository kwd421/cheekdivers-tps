// Uros's rig files (view/actors/appearances.js UROS), bundled as the GLBs are:
// the rig's small JSON inline, its packed points (tools/rig/pack-rig.mjs) and
// pictures as hashed files in dist/bundle, so the deployed game has them.
import { DataTexture, LinearFilter } from "three";
import rig from "../../../assets/characters/uros/rig_fs.json?rig";
import bin from "../../../assets/characters/uros/rig_fs.bin?rig";
import blush from "../../../assets/characters/uros/blush_t.png";
import furi from "../../../assets/characters/uros/furi_t.png";
import hcol from "../../../assets/characters/uros/hcol_t.png";
import robe from "../../../assets/characters/uros/robe_t.png";
import skirt from "../../../assets/characters/uros/skirt_t.png";
import tassel from "../../../assets/characters/uros/tassel_t.png";
import ubrow from "../../../assets/characters/uros/ubrow_t.png";
import ubt from "../../../assets/characters/uros/ubt_t.png";
import ufill from "../../../assets/characters/uros/ufill_t.png";
import uiris from "../../../assets/characters/uros/uiris_t.png";
import uline2 from "../../../assets/characters/uros/uline2_t.png";
import ushade2 from "../../../assets/characters/uros/ushade2_t.png";
import usocket from "../../../assets/characters/uros/usocket_t.png";

// Lip, inside, tongue, fang, flush, crease, tear edge and reflection.
// The second row fades to transparent for paint on the bridge of the nose.
const ink = [190, 99, 83, 255,   150, 64, 65, 255,   255, 149, 127, 255,   255, 248, 234, 255,
  255, 125, 114, 125,   239, 111, 102, 154,   126, 90, 92, 232,   217, 223, 235, 245];
const facedecal = new DataTexture(new Uint8Array([...ink.map((v, i) => i % 4 === 3 ? 0 : v), ...ink]), 8, 2);
facedecal.magFilter = facedecal.minFilter = LinearFilter;
facedecal.needsUpdate = true;

export const UROS_FILES = Object.freeze({ rig, bin, textures: Object.freeze({
  blush, facedecal, furi, hcol, robe, skirt, tassel, ubrow, ubt, ufill, uiris, uline2, ushade2, usocket,
}) });
