import { creationSeal } from "../render/creation-seal.js";

// An alternate world view is mounted once. Only the color draw swaps views;
// scene queries and presentation captures always see the original world.
// alternate may be a builder: the view is then built the first time it is
// asked for (enabled, or `alternate` read), not at load (a field's greybox is
// ~1.3M triangles and most raids never show it). `built` is the view if made.
export class WorldLook {
  constructor(scene, art, alternate, { background, update, onBuilt }) {
    Object.assign(this, { scene, art, background, update, onBuilt });
    this.build = typeof alternate === "function" ? alternate : null;
    this.built = null;
    if (!this.build) this.mount(alternate);
  }
  mount(alternate) {
    this.built = alternate;
    alternate.visible = false;
    this.scene.add(alternate);
  }
  get alternate() {
    if (!this.built && this.build) {
      // An option the player turned on: a deliberate build (creation-seal.js allow).
      creationSeal.allow(() => {
        this.mount(this.build());
        this.onBuilt?.(this.built);
      });
    }
    return this.built;
  }
  get enabled() { return this.shown ?? false; }
  set enabled(value) {
    this.shown = value;
    if (value) void this.alternate;
  }
  begin() {
    const alternate = this.alternate;
    this.update();
    this.drawing = true;
    this.artVisible = this.art.visible;
    this.previousBackground = this.scene.background;
    this.scene.background = this.background;
    this.art.visible = false;
    alternate.visible = true;
  }
  end() {
    if (!this.drawing) return;
    this.built.visible = false;
    this.art.visible = this.artVisible;
    this.scene.background = this.previousBackground;
    this.drawing = false;
  }
  dispose() {
    const alternate = this.built;
    this.build = null;
    if (!alternate) return;
    alternate.removeFromParent();
    const geometries = new Set(), materials = new Set();
    alternate.traverse(object => {
      if (object.geometry) geometries.add(object.geometry);
      if (object.material) materials.add(object.material);
      if (object.isInstancedMesh) object.dispose();
    });
    for (const material of alternate.userData.groundOverlayMaterials?.keys() ?? []) materials.add(material);
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) {
      material.map?.dispose();
      material.dispose();
    }
  }
}
