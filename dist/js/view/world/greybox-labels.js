import * as THREE from "three";
import { canvasTexture } from "../../engine/world/materials.js";
import { flatMaterial } from "./greybox-ground.js";
import { ribbon } from "./geometry/landscape.js";
import { EXIT_ZONE } from "../../rules/campaign/mission-rules.js";
import { NAME_LABEL_LAYER, MARK_FLAG } from "../../engine/ui/actors/name-label.js";
import { rulesOf } from "../../content/games/rules-of.js";

const SITE_LABELS = {
  camp: "야영", outpost: "전초", ruin: "폐허", tower: "감시", depot: "목표",
  fort: "요새", nest: "둥지", landmark: "거점", objective: "목표", bridge: "교량", extraction: "탈출",
};

function label(root, name, kind, color, x, y, z) {
  const texture = canvasTexture(256, 88, (ctx, width, height) => {
    ctx.fillStyle = "#222c36";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 7, height);
    ctx.textBaseline = "middle";
    ctx.font = "700 32px 'ONE Mobile POP', Pretendard, Malgun Gothic, sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(name, 19, 26, width - 32);
    ctx.font = "600 25px 'ONE Mobile POP', Pretendard, Malgun Gothic, sans-serif";
    ctx.fillStyle = color;
    ctx.fillText(SITE_LABELS[kind] ?? kind, 19, 62, width - 32);
  });
  texture.anisotropy = 1;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, toneMapped: false, fog: false, depthTest: false, depthWrite: false }));
  sprite.position.set(x, y, z);
  sprite.renderOrder = 8;
  sprite.layers.set(NAME_LABEL_LAYER); // a scripted shot leaves the label out
  root.add(sprite);
  return sprite;
}

export function drawGreyboxLabels(root, map, world, colors) {
  const height = world.floorHeightAt.bind(world);
  const labels = [];
  const mark = (x, z, material, radius) => {
    const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 24).rotateX(-Math.PI / 2), material);
    mesh.position.set(x, height(x, z) + .12, z);
    root.add(mesh);
  };
  // userData.lookKey keeps the marks in a batch of their own; the batch's copy of the material keeps the flag.
  const marked = (material) => { if (material) { material.userData[MARK_FLAG] = true; material.userData.lookKey = `${MARK_FLAG}:${material.color.getHexString()}`; } return material; };
  if (map.spawn) mark(map.spawn.x, map.spawn.z, marked(flatMaterial(colors.spawn)), 1.1);
  const sites = (map.landmarks ?? []).filter(site => site.name);
  const siteMaterial = sites.length && marked(flatMaterial(colors.site));
  for (const { x, z, name, siteKind, kind } of sites) {
    mark(x, z, siteMaterial, .65);
    labels.push(label(root, name, siteKind ?? kind ?? "landmark", colors.site, x, height(x, z) + 3.2, z));
  }
  const exits = map.exits ?? [];
  const exitMaterial = exits.length && marked(flatMaterial(colors.exit));
  for (const { x, z, name } of exits) {
    if (rulesOf(map).extraction?.size) {
      const r = rulesOf(map).extraction.size / 2, a = [x - r, z - r], b = [x + r, z - r], c = [x + r, z + r], d = [x - r, z + r];
      for (const edge of [[a, b], [b, c], [c, d], [d, a]])
        ribbon(root, edge, .45, exitMaterial, (x, z) => height(x, z) + .10);
    } else mark(x, z, exitMaterial, EXIT_ZONE);
    if (name) labels.push(label(root, name, "extraction", colors.exit, x, height(x, z) + 2.8, z));
  }
  let previousWidth;
  return viewSize => {
    const width = THREE.MathUtils.clamp(viewSize * .21, 3.6, 24);
    if (width === previousWidth) return;
    previousWidth = width;
    for (const sprite of labels) {
      sprite.scale.set(width, width * 88 / 256, 1);
      sprite.updateMatrixWorld(true);
    }
  };
}
