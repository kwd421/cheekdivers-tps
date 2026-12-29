import { MapLessons as LessonRules } from "../../rules/game/map-lessons.js";
const worldPoint = target => target();
export class MapLessons extends LessonRules {
  constructor(mode) {
    super(mode, (target, text, seconds = 3) => {
      mode.bubbles.say(target, text, seconds, worldPoint);
    });
  }
}
