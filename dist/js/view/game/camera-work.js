import { actorFrame } from "./actor-snapshot.js";
import { CAST } from "../../content/anim/fishing.js";
import { angleDelta, smoothDamp, smooth } from "../../engine/lib/math/scalar.js";
import { settings } from "../../rules/settings/settings.js";

const DEG = Math.PI / 180;

// Move the lens around the same shoulder pivot, retaining the actual aim.
// Tools take mouse input. Fishing only locks the view, leaving E free.
export function frameWork(camera, player, tool, render, input, dt) {
  const { work } = camera;
  const fish = !player.dead && player.fishing;
  if (fish) {
    const reel = fish.caught ? fish.cast-fish.pull : -1;
    const close = smooth(CAST.breach,1.32,reel)*(1-smooth(2.2,CAST.recast,reel));
    const aspect = render.camera?.aspect || 16/9;
    const fall = Math.max(0,actorFrame(player).position.y-fish.level);
    const frame = Math.max(1.513+.665*fall,(fish.d*.5+1.18)/aspect);
    work.back = (frame*(1-close)+close*1.036)/Math.tan((settings.general.tpsFov ?? camera.n.fov)*DEG/2)-camera.n.distance;
    work.yaw = angleDelta(camera.yaw,fish.yaw+1.46-.535*close);
    work.pitch = .165+.041*fall*(1-close)-camera.pitch+.037*close;
    work.shore = fish;
    work.center = .49*fish.d*(1-close)+.405*close;
    work.rise = .768-(.082+.603*fall)*(1-close);
  } else if (tool) {
    work.shore = null;
    tool.move(input,dt);
    work.rise = tool.rise; work.back = tool.back;
    work.yaw = angleDelta(camera.yaw, (tool.point.angle ?? 0) + (tool.side || camera.side)*tool.angle);
    work.pitch = tool.pitch * DEG - camera.pitch;
  }
  if (dt > 0) smoothDamp(work, tool || fish ? 1 : 0, fish ? .29 : .135, dt);
  return !!fish;
}

export function placeWork(camera, focus) {
  const { work } = camera;
  if (work.shore && focus) {
    const dir = work.shore.yaw, center = work.center;
    camera.hand.x += (camera.anchor.x+Math.sin(dir)*center-camera.hand.x)*focus;
    camera.hand.z += (camera.anchor.z+Math.cos(dir)*center-camera.hand.z)*focus;
    camera.hand.y += (camera.anchor.y-camera.n.pivot+work.rise-camera.hand.y)*focus;
  } else camera.hand.y += work.rise * focus;
}
