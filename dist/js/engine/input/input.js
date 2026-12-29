import { InputState } from "../game/input-state.js";

/** Locks the mouse to canvas while the page still has the user's gesture
 * (a click or key moments ago); a lock still being released (another mode's
 * input let go of it) is taken again once released. */
export function lockDuringGesture(canvas, raw = false) {
  if (!navigator.userActivation?.isActive) return;
  const lock = () => requestLock(canvas, raw);
  if (document.pointerLockElement) document.addEventListener("pointerlockchange", lock, { once: true });
  else lock();
}

// raw: the mouse's own counts, without the system's pointer acceleration (a
// camera turned by the mouse); a browser that refuses it gets the plain lock.
function requestLock(canvas, raw) {
  const plain = () => { try { canvas.requestPointerLock()?.catch?.(() => {}); } catch {} };
  if (!raw) return plain();
  // Only retry an unsupported input mode. A missing gesture/focus also
  // rejects plain lock, and doubling requests trips Chrome's rate limit.
  const fallback = error => {
    if (error?.name === "NotSupportedError" || error instanceof TypeError) plain();
  };
  try { canvas.requestPointerLock({ unadjustedMovement: true })?.catch?.(fallback); } catch (error) { fallback(error); }
}

const RELOCK_MS = 250;
// Fields that take typed text keep their own Tab.
const TEXT_FIELDS = "input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=button]),textarea,select,[contenteditable=true]";

export class GameInput extends InputState {
  constructor(canvas) {
    super(innerWidth / 2, innerHeight / 2);
    this.canvas = canvas;
    this.initializePolicy();
    this.bindKeys();
    // Pointer lock: a press on the game locks the mouse to the canvas. The
    // pointer then moves by mouse deltas inside the window, and recoil moves
    // that same pointer (AimRig folds its kick in), as Duckov moves its
    // cursor: no hidden cursor drifts away from the crosshair. Any UI taking
    // over (blur) releases it; losing it otherwise (Esc, alt-tab) calls
    // onLockLost.
    // A lock taken before this input existed (a raid's sortie click locks the
    // mouse under the loading screen) is kept.
    this.locked = document.pointerLockElement === canvas;
    if (this.locked) this.pointer.inside = this.pointer.inWindow = true;
    this.claim = null;
    // centredPointer: the camera keeps the drawn pointer at the screen centre
    // (view/game/tps-camera.js). freshLock: the next locked move is dropped.
    this.centredPointer = false;
    // The sortie can have acquired the lock before this input existed.
    this.freshLock = this.locked;
    this.lockBlocked = false;
    this.lockChange = (event) => {
      const locked = document.pointerLockElement === canvas;
      // A pending request can finish after a menu opens or while its
      // closing key is still down. Never adopt that short-lived lock.
      if (locked && this.lockBlocked) {
        this.holdLock(false, this.rawLook);
        return;
      }
      const lost = this.locked && !locked && !this.releasing && this.active;
      this.releasing = false;
      // A lock taken while this input is not in play is the next mode's
      // (lockDuringGesture): not this one's to release when it is disposed.
      if (locked && !this.locked && !this.active) return;
      if (locked !== this.locked) this.clearLockedMotion();
      if (locked && !this.locked) {
        this.freshLock = true;
        this.centreLockedPointer();
      }
      this.locked = locked;
      if (locked) this.pointer.inside = this.pointer.inWindow = true;
      if (lost) {
        this.lockLostAt = event?.timeStamp ?? performance.now();
        this.onLockLost?.();
      }
    };
    document.addEventListener("pointerlockchange", this.lockChange);
    this.blur = () => this.resetInput();
    this.leave = (e) => {
      if (!e.relatedTarget && !this.locked) this.pointer.inside = this.pointer.inWindow = false;
    };
    this.cancelPointer = () => this.cancelButtons();
    this.visibility = () => {
      if (document.hidden) this.blur();
    };
    this.focusInput = (e) => {
      if (e.target.closest?.("input,textarea,select,[contenteditable=true]"))
        this.blur();
    };
    this.move = (e) => {
      if (this.locked) {
        if (this.freshLock) {
          this.freshLock = false;
          // Drop only the warp. Chrome can pack real reports behind it
          // in the very same pointermove. The parent already sums them.
          const reports = e.getCoalescedEvents?.();
          if (reports?.length > 1) {
            for (let j = 1; j < reports.length; j++)
              this.moveLocked(reports[j].movementX, reports[j].movementY, innerWidth, innerHeight);
          }
        } else this.moveLocked(e.movementX, e.movementY, innerWidth, innerHeight);
      } else {
        this.movePointer(e.clientX, e.clientY, this.overGame(e.target, canvas));
      }
      if (e.pointerType === "mouse") this.releaseButtons(e.buttons);
    };
    this.pointerDown = (e) => {
      // Locked, every press lands on the canvas: a HUD control under the
      // drawn pointer takes a left press instead of the game. With
      // centredPointer the drawn pointer is the crosshair at the centre (the
      // hidden pointer drifts by the mouse between frames: over the HUD's
      // edge a shot became a click on a control).
      const px = this.centredPointer ? innerWidth / 2 : this.pointer.x, py = this.centredPointer ? innerHeight / 2 : this.pointer.y;
      const control = this.locked && this.active &&
        document.elementFromPoint(px, py)?.closest?.("button,summary");
      if (control && this.overGame(control, canvas)) {
        if (e.button === 0) control.click();
        return;
      }
      // A press over the game fires, except on a HUD control itself.
      if (this.active && this.overGame(e.target, canvas) &&
          !e.target.closest?.("button,summary,a,input,select")) {
        if (!this.locked) {
          this.pressPointer(e.clientX, e.clientY);
          // The press is a user gesture: take the mouse.
          if (!this.lockBlocked) requestLock(canvas, this.rawLook);
        }
        // claim(button, event): a tool placing something with the pointer takes
        // the press (true) and the game never sees it.
        if (this.claim?.(e.button, e)) return;
        this.buttonDown(e.button);
        this.click(e.button);
      }
    };
    this.pointerUp = (e) => this.buttonUp(e.button);
    this.contextMenu = (e) => {
      if (this.active && this.overGame(e.target, canvas)) e.preventDefault();
    };
    // Tab is the game's in play (whatever it binds to Tab reads it through
    // this.down): the browser's focus walk never runs then, whatever control
    // a click left focused, a held key's repeats, a door passage or a fall
    // that has the keys off, or a rebinding. The walk would focus a HUD
    // control and scroll its layer, jumping the view. A menu over the game
    // (keys off, focus inside it) and a text field keep their own Tab.
    this.tabKey = (e) => {
      if (e.code !== "Tab" && e.key !== "Tab") return;
      const target = e.target;
      if (target?.closest?.(TEXT_FIELDS)) return;
      if (this.active || target === document.body || target === document.documentElement || this.overGame(target, canvas))
        e.preventDefault();
    };
    window.addEventListener("keydown", this.tabKey, true);
    window.addEventListener("contextmenu", this.contextMenu);
    window.addEventListener("keydown", this.down);
    window.addEventListener("keyup", this.up, true);
    window.addEventListener("blur", this.blur);
    window.addEventListener("pagehide", this.blur);
    document.addEventListener("visibilitychange", this.visibility);
    document.addEventListener("focusin", this.focusInput);
    window.addEventListener("pointermove", this.move);
    document.addEventListener("mouseout", this.leave);
    // Mouse down/up report EACH button, unlike pointerdown/up which only
    // report the first press and final release of a multi-button chord.
    window.addEventListener("mousedown", this.pointerDown);
    window.addEventListener("mouseup", this.pointerUp);
    window.addEventListener("pointercancel", this.cancelPointer);
  }
  // Restoring the crosshair after loading must not discard a second report
  // if we already received the browser's first movement while loading.
  centreLockedPointer() {
    if (this.centredPointer) this.pressPointer(innerWidth / 2, innerHeight / 2);
  }
  // A camera that turns with the mouse (the third-person rig) calls this
  // every frame: `want` (no menu up) holds the lock, taken back while the
  // page has a recent gesture (a panel closed with Esc lets the browser drop
  // it; Chrome refuses a new lock for about a second after, so a try every
  // RELOCK_MS); not `want` lets go of a lock that came in late.
  holdLock(want, raw = false) {
    this.rawLook = raw;
    const held = document.pointerLockElement === this.canvas, now = performance.now();
    // A lock that arrived after a panel took the input (a key both asked
    // for it and opened the panel) is let go as well.
    if (!want || !this.active || this.lockBlocked) {
      if (held) { this.releasing = true; document.exitPointerLock(); }
      return;
    }
    if (held) {
      // A grant while inactive was left for the next owner. Once active,
      // adopt it just as we do on a fresh pointerlockchange.
      if (!this.locked && !this.releasing) this.lockChange();
      return;
    }
    if (now < (this.relockAt ?? 0)) return;
    this.relockAt = now + RELOCK_MS;
    lockDuringGesture(this.canvas, raw);
  }
  releaseLock() {
    if (!this.locked) return;
    this.releasing = true;
    document.exitPointerLock();
  }
  endFrame(dt = 0) {
    this.finishDiagnostics?.();
    // A UI layer closing under a still mouse sends no pointermove: look again
    // at what the pointer is over, so aim returns to the cursor at once.
    if (!this.pointer.inside && this.pointer.inWindow && !this.locked)
      this.pointer.inside = this.overGame(document.elementFromPoint(this.pointer.x, this.pointer.y), this.canvas);
    super.endFrame(dt);
  }
  dispose() {
    this.holdCall(false);
    document.removeEventListener("pointerlockchange", this.lockChange);
    window.removeEventListener("contextmenu", this.contextMenu);
    window.removeEventListener("keydown", this.tabKey, true);
    window.removeEventListener("keydown", this.down);
    window.removeEventListener("keyup", this.up, true);
    window.removeEventListener("blur", this.blur);
    window.removeEventListener("pagehide", this.blur);
    document.removeEventListener("visibilitychange", this.visibility);
    document.removeEventListener("focusin", this.focusInput);
    window.removeEventListener("pointermove", this.move);
    document.removeEventListener("mouseout", this.leave);
    window.removeEventListener("mousedown", this.pointerDown);
    window.removeEventListener("mouseup", this.pointerUp);
    window.removeEventListener("pointercancel", this.cancelPointer);
    this.blur();
  }
}
