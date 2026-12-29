import { TextureAtlas } from "../../engine/render/texture-atlas.js";
import { NoColorSpace } from "three";

// Artwork bytes retain their original color-space interpretation.
export const groundArtwork = new TextureAtlas("Generated ground artwork", { size: 256, colorSpace: NoColorSpace });
// Room for every item's card on one page: cards on one page share a batch.
export const cardArtwork = new TextureAtlas("Item cards", { size: 2048 });
export const inkArtwork = new TextureAtlas("Generated ink artwork");
