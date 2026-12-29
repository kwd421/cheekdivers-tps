import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { Box3, Vector3 } from "three";
import { WEAPONS } from "../../dist/js/content/weapons.js";
import { MODEL_PROPS } from "../../dist/js/content/world/model-props.js";
import { gltfLoader } from "../../dist/js/engine/render/gltf-loader.js";
import { modelLevels } from "../../dist/js/engine/render/model-lod.js";
import { itemArt, itemIcon } from "../../dist/js/ui/inventory/icons.js";
import { createWeaponModel } from "../../dist/js/view/actors/weapon-models.js";
import { holdPose } from "../../dist/js/view/actors/weapon-hold-poses.js";

test("gun icons match the held models in profile, muzzle right and sights up", async t => {
  // Only the silhouette matters. Skip decoding the GLB material maps.
  globalThis.self = globalThis;
  globalThis.createImageBitmap = async () => createCanvas(1, 1);
  t.after(() => { delete globalThis.self; delete globalThis.createImageBitmap; });
  const guns = ["coltCobra", "tt33", "pm", "smg", "carbine", "shotgun", "marksman", "polanMusket", "theExit", "cannaCannon"];
  let previous = 0;
  for (const kind of guns) {
    const image = await loadImage(readFileSync(new URL(itemArt(kind))));
    const aspect = image.height / image.width;
    assert.ok(Math.abs(Number(itemIcon(kind).match(/--a:([\d.]+)/)[1]) - aspect) < .001, kind);
    const w = 180, h = Math.ceil(w * aspect), ctx = createCanvas(w, h).getContext("2d");
    const bytes = readFileSync(new URL(MODEL_PROPS[WEAPONS[kind].visual.model.id].url));
    const { scene } = await gltfLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), "");
    // Measure held metres before normalising the silhouette for the icon.
    const gun = createWeaponModel(kind);
    gun.modelSlot.add(scene);
    gun.root.updateMatrixWorld(true);
    const bounds = new Box3().setFromObject(scene, true), pos = new Vector3();
    const length = bounds.max.z - bounds.min.z;
    assert.ok(length > previous + (length < .4 ? .02 : .09), kind + " held length " + length);
    previous = length;
    if (gun.sight?.seat) {
      assert.ok(Math.abs(gun.stockPoint.z - bounds.min.z) < .003, kind + " stock");
      assert.ok(Math.abs(gun.sight.seat[2] - gun.stockPoint.z) < .002, kind + " shoulder");
    }
    // The musket's bayonet projects beyond its bore.
    const overhang = bounds.max.z - gun.baseMuzzle.z;
    assert.ok(kind === "polanMusket" ? overhang > .15 && overhang < .18 : Math.abs(overhang) < .003, kind + " muzzle");
    ctx.drawImage(image, 0, 0, w, h);
    const icon = ctx.getImageData(0, 0, w, h).data;
    const levels = modelLevels(scene, false).get("") ?? [scene];
    assert.equal(levels.length, MODEL_PROPS[WEAPONS[kind].visual.model.id].lod?.length ?? 1, kind);
    for (const root of levels) {
      ctx.clearRect(0, 0, w, h);
      // Include authored node rotations such as the Colt's roll correction.
      root.traverse(({ geometry, matrixWorld }) => {
        if (!geometry) return;
        const vertices = (geometry.index ? geometry.toNonIndexed() : geometry).attributes.position;
        for (let i = 0; i < vertices.count; i++) {
          pos.fromBufferAttribute(vertices, i).applyMatrix4(matrixWorld);
          bounds.getParameter(pos, pos);
          if (i % 3 === 0) ctx.beginPath();
          ctx.lineTo(pos.z * w, (1 - pos.y) * h);
          if (i % 3 === 2) ctx.fill();
        }
      });
      const mask = ctx.getImageData(0, 0, w, h).data;
      let shared = 0, flipped = 0, covered = 0;
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const i = 4 * (y * w + x) + 3;
          if (icon[i] > 127 || mask[i] > 127) covered++;
          if (icon[i] > 127 && mask[i] > 127) shared++;
          if (icon[i] > 127 && mask[4 * ((h - 1 - y) * w + x) + 3] > 127) flipped++;
        }
      }
      assert.ok(shared > flipped, `${kind} is upside down`);
      // Leave room for the contour and antialiasing on the thin bayonet.
      assert.ok(shared / covered > .86, `${kind} profile overlap: ${shared / covered}`);
    }
  }
});

test("a suppressor follows the bore on offset rifles and scaled pistols", () => {
  for (const [weapon, kind] of [["theExit", "suppressorRifle"], ["pm", "suppressorLight"]]) {
    const gun = createWeaponModel(weapon, [{ kind }]);
    gun.root.updateMatrixWorld(true);
    const bounds = new Box3().setFromObject(gun.attachmentGroup, true);
    const center = bounds.getCenter(new Vector3());
    assert.ok(Math.hypot(center.x - gun.baseMuzzle.x, center.y - gun.baseMuzzle.y) < .001);
    assert.ok(Math.abs(bounds.min.z - gun.baseMuzzle.z) < .001);
    assert.ok(Math.abs(bounds.max.z - gun.muzzle.position.z) < .001);
    const hold = holdPose(gun, { gunPose: { ads: 0, shot: 9 } }, true);
    const carried = gun.attachmentGroup.children[0].getWorldPosition(new Vector3());
    assert.ok(carried.distanceTo(center.applyMatrix4(hold.matrix)) < .001, weapon + " carried");
  }
});

test("a reflex lens stays on the authored eye line", () => {
  for (const weapon of ["carbine", "smg", "shotgun", "tt33", "pm", "coltCobra"]) {
    const gun = createWeaponModel(weapon, [{ kind: "reflexSight" }]);
    const lens = gun.attachmentGroup.children.find(m => m.geometry?.type === "PlaneGeometry");
    const p = lens.getWorldPosition(new Vector3()), [x, y, z] = gun.sight.aperture;
    assert.ok(Math.hypot(p.x - x, p.y - y) < .001 && p.z > z, weapon);
  }
});
