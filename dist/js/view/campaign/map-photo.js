import * as THREE from "three";
import { captureViewport, viewportPoint } from "../../engine/lib/geometry/viewport.js";
import { groundDistance } from "../../engine/areas.js";

// A souvenir from this player's own view. Use the frame already on the GPU,
// before the drawing buffer clears. Never turn the camera to get a photo.
export function missionPhoto(work, query, paper = document.createElement("canvas")) {
  const { cargo, machine, finishSeconds } = work;
  const { x, z } = cargo?.warp ?? (cargo?.finishAtDock ? cargo.dock : machine);
  const subject = { x, y:query.floorAt(x,z).y + 2, z };
  const viewport = {}, point = {};
  paper.width = 480;
  paper.height = 336;
  const ctx = paper.getContext("2d", { alpha:false });
  return {
    image:null,
    ready(p, frame) {
      return ctx && !this.image && !p.done && p.finish >= finishSeconds*.56 &&
        !frame.mapOpen && groundDistance(subject, frame) <= 24;
    },
    take(camera, canvas) {
      const { width, height } = canvas;
      viewportPoint(captureViewport(camera, width, height, viewport), subject, point);
      if (!point.visible || Math.abs(point.ndcX) > .78 || Math.abs(point.ndcY) > .85) return;
      const w = Math.min(width, height*paper.width/paper.height), h = w*paper.height/paper.width;
      if (!w || !h) return;
      const left = THREE.MathUtils.clamp(point.x - w*.5, 0, width-w);
      const top = THREE.MathUtils.clamp(point.y - h*.5, 0, height-h);
      ctx.drawImage(canvas, left, top, w, h, 0, 0, paper.width, paper.height);
      this.image = paper;
    },
  };
}
