import * as THREE from "three";

const GUTTER = 8;
const tiles = new WeakMap();
export const atlasTile = texture => texture && tiles.get(texture);

class AtlasPage {
  constructor(size, colorSpace, name) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    this.context = canvas.getContext("2d");
    this.size = size;
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = colorSpace;
    this.texture.name = name;
    this.texture.userData.shared = true;
    this.x = 0;
    this.y = 0;
    this.rowHeight = 0;
  }

  reserve(width, height) {
    const stepX = width + 2 * GUTTER, stepY = height + 2 * GUTTER;
    let { x, y, rowHeight } = this;
    if (x + stepX > this.size) { x = 0; y += rowHeight; rowHeight = 0; }
    if (y + stepY > this.size) return null;
    this.x = x + stepX;
    this.y = y;
    this.rowHeight = Math.max(rowHeight, stepY);
    return new AtlasRegion(this, x + GUTTER, y + GUTTER, width, height);
  }
}

class AtlasRegion {
  constructor(page, x, y, width, height) {
    Object.assign(this, { page, x, y, width, height });
    this.uv = new THREE.Vector4();
    this.crop(width);
  }

  crop(width, view) {
    const { size } = this.page;
    this.uv.set(this.x / size, 1 - (this.y + this.height) / size, width / size, this.height / size);
    if (view) {
      view.offset.set(this.uv.x, this.uv.y);
      view.repeat.set(this.uv.z, this.uv.w);
    }
  }

  // The view shares the Three Source and GL image with the page. It supplies
  // ordinary meshes (and standalone Sprite paths) with a tile transform.
  view() {
    const view = this.page.texture.clone();
    this.crop(this.width, view);
    tiles.set(view, this);
    return view;
  }

  paint(draw, view) {
    const { context: ctx, texture } = this.page;
    ctx.save();
    try {
      ctx.translate(this.x, this.y);
      ctx.beginPath();
      ctx.rect(0, 0, this.width, this.height);
      ctx.clip();
      ctx.clearRect(0, 0, this.width, this.height);
      draw(ctx);
    } finally { ctx.restore(); }
    texture.needsUpdate = true;
    if (view) view.needsUpdate = true;
  }
}

// Stable tiles. Pages can be prepared independently of the meshes that
// sample them, and writing text into a reserved tile never repacks a page.
export class TextureAtlas {
  constructor(name, { size = 1024, colorSpace = THREE.SRGBColorSpace } = {}) {
    Object.assign(this, { name, size, colorSpace });
    this.pages = [];
  }

  reserve(width, height) {
    if (Math.max(width, height) + 2 * GUTTER > this.size) return null;
    const last = this.pages.at(-1), tile = last?.reserve(width, height);
    if (tile) return tile;
    const page = new AtlasPage(this.size, this.colorSpace, this.name);
    this.pages.push(page);
    return page.reserve(width, height);
  }

  dispose() {
    for (const { texture } of this.pages) texture.dispose();
    this.pages.length = 0;
  }
}
