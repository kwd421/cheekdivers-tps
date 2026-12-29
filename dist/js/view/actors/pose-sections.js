import { profiler } from "../../engine/profiler/frame-profiler.js";
import { refreshWorld } from "../../engine/core/scene-matrices.js";

// Where an actor pose ("뷰: actor.pose") spends its time, as frame profiler
// sections (engine/profiler/frame-profiler.js): the courier's steps and, in
// a chibi skin (butter-appearance.js), clip sampling, the 4-way gait, the
// held gun's hold, the procedural turns, arm IK and kick, the crossfade, the
// rest reset and the world-matrix refreshes the pose asks for. Nested
// sections keep their own time (children excluded), so the parts add up to
// the event's total. They are detail sections (profiler.enterDetail): timed
// only with the full profiler on; off and in the always-on light mode (the
// hitch record, view events counted, not timed) each is one branch.
export const POSE_SECTIONS = Object.freeze({
  skin: "뷰: actor.pose › 스킨 자세",
  rest: "뷰: actor.pose › rest 리셋·출력 저장·뼈 쓰기",
  clip: "뷰: actor.pose › 클립 샘플",
  gait: "뷰: actor.pose › 걸음 4방향",
  hold: "뷰: actor.pose › 무기 hold",
  procedural: "뷰: actor.pose › 절차 회전",
  ik: "뷰: actor.pose › 팔 IK·반동",
  fade: "뷰: actor.pose › 크로스페이드",
  refresh: "뷰: actor.pose › 행렬 갱신 (refreshWorld)",
  hand: "뷰: actor.pose › 손 따라가기",
  stow: "뷰: actor.pose › 멘 무기",
  matrices: "뷰: actor.pose › 행렬 갱신 (courier)",
});

// refreshWorld (engine/core/scene-matrices.js) timed as the pose's matrix work.
export function poseRefresh(object, parents = false, children = false) {
  profiler.enterDetail(POSE_SECTIONS.refresh);
  refreshWorld(object, parents, children);
  profiler.exitDetail();
}
