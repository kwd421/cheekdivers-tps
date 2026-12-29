import { eventCode } from "../../rules/settings/settings.js";
import { GameInput as BrowserInput } from "../../engine/input/input.js";
import { gamepadHaptics } from "./haptics.js";
export const movementCode = (code) => /^(Key[WASD]|Arrow(Up|Down|Left|Right))$/.test(code);
// Support calls (combat/support-calls.js): while Ctrl is held these enter a
// call's arrow code instead of moving.
const CALL_ARROWS = { KeyW: "up", ArrowUp: "up", KeyS: "down", ArrowDown: "down",
  KeyA: "left", ArrowLeft: "left", KeyD: "right", ArrowRight: "right" };
const isControl = (code) => code === "ControlLeft" || code === "ControlRight";
// Ctrl+W closes the tab outside fullscreen (the fullscreen keyboard lock
// takes W, game-menu.js): while Ctrl is held a close asks first.
const guardClose = (e) => { e.preventDefault(); e.returnValue = ""; };
// The pointer is "in the game" over the canvas or over a HUD layer marked
// data-aim-through (slots, health, help): aim and recoil carry on across
// them, unlike over the inventory or a menu.
const overGame = (element, canvas) =>
  element === canvas || Boolean(element?.closest?.("[data-aim-through]"));

export class GameInput extends BrowserInput {
  initializePolicy() {
    this.initializeDiagnostics?.();
    this.haptics = gamepadHaptics();
    this.callHeld = false;
    this.callKeys = [];
  }
  bindKeys() {
    this.down = (e) => {
      // A call key arriving after a fall is not a focus change.
      if (!this.active) return;
      if (this.emotes?.active && !e.repeat) this.emotes.close();
      if (isControl(e.code)) {
        e.preventDefault();
        if (!this.callHeld) this.holdCall(true);
        return;
      }
      if (this.callHeld && e.ctrlKey && CALL_ARROWS[e.code]) {
        e.preventDefault();
        if (!e.repeat) this.callKeys.push(CALL_ARROWS[e.code]);
        return;
      }
      // System shortcuts can consume the matching keyup (notably on macOS).
      if (this.chart && (e.code === "AltLeft" || e.code === "AltRight")) { e.preventDefault(); return; }
      if (e.metaKey || e.ctrlKey || (e.altKey && !this.chart)) {
        this.blur();
        return;
      }
      if (e.target.closest?.("input,textarea,select")) return;
      // Player key bindings: game logic always sees the default code.
      const code = eventCode(e);
      if (code === null) return;
      if (code === "EmoteWheel") {
        e.preventDefault();
        if (!e.repeat && !this.callHeld && !this.buttons.size) this.emotes?.open();
        return;
      }
      // A held key after a menu/focus reset must not start a new action.
      if (e.repeat && !this.keys.has(code)) return;
      if (
        [
          "KeyW",
          "KeyA",
          "KeyS",
          "KeyD",
          "ArrowUp",
          "ArrowDown",
          "ArrowLeft",
          "ArrowRight",
          "Space",
          "KeyC",
          "KeyF",
          "BracketLeft",
          "BracketRight",
          "KeyX",
        ].includes(code)
      )
        e.preventDefault();
      this.keyDown(code);
      if (!e.repeat && movementCode(code)) this.traceMovement("key-down", code);
    };
    this.up = (e) => {
      if (isControl(e.code)) this.holdCall(false);
      const code = eventCode(e);
      if (code === null) return;
      if (code === "EmoteWheel") { this.emotes?.close(true); return; }
      const tracked = this.keyUp(code);
      if (tracked && movementCode(code)) this.traceMovement("key-up", code);
    };
  }
  // The TPS camera owns lock release for simulation resets (including
  // reinforcement). Browser blur still releases immediately.
  resetInput(keepLock = false) {
      this.emotes?.close();
      this.haptics.stop();
      this.holdCall(false);
      if (keepLock !== true) this.releaseLock();
      if (this.diagnostics && [...this.keys].some(movementCode))
        this.traceMovement("reset");
      this.reset();
      // Drop offsets accrued under the loading shield as well as their
      // counts. An offset left on its own would act like recoil on frame one.
      if (keepLock === true && this.locked) this.centreLockedPointer();
  }
  overGame(element, canvas) { return overGame(element, canvas); }
  traceMovement() {}
  movementSample() {}
  // Ctrl down: movement stops and arrows go to callKeys; up: back to moving.
  holdCall(on) {
    if (on === this.callHeld) return;
    this.callHeld = on;
    this.callKeys.length = 0;
    if (on) {
      for (const code of Object.keys(CALL_ARROWS)) this.keyUp(code);
      window.addEventListener("beforeunload", guardClose);
    } else window.removeEventListener("beforeunload", guardClose);
  }
}
