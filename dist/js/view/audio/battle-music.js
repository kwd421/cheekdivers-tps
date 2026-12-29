import { smooth } from "../../engine/lib/math/scalar.js";
import { settings } from "../../rules/settings/settings.js";

const HOST = "https://www.youtube-nocookie.com";
const RISE = 1.5, HOLD = 5, FALL = 2.5;
let loading;
function youtube() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  return loading ||= new Promise((resolve, reject) => {
    const script = document.createElement("script"), previous = window.onYouTubeIframeAPIReady;
    const timeout = setTimeout(() => script.onerror(), 15000);
    window.onYouTubeIframeAPIReady = () => {
      clearTimeout(timeout);
      window.onYouTubeIframeAPIReady = previous;
      resolve(window.YT);
      previous?.();
    };
    script.onerror = () => {
      clearTimeout(timeout);
      window.onYouTubeIframeAPIReady = previous;
      script.remove();
      loading = null;
      reject();
    };
    script.async = true;
    script.src = "https://www.youtube.com/iframe_api";
    document.head.append(script);
  });
}

// A visible player local to this screen. Loading the API never blocks a raid.
export class BattleMusic {
  constructor(mode, music) {
    this.mode = mode;
    this.music = music;
    this.panel = document.createElement("aside");
    this.panel.className = "battle-music";
    this.panel.hidden = true;
    this.note = document.createElement("small");
    this.panel.append(this.note);
    this.sync = this.sync.bind(this);
    document.addEventListener("visibilitychange", this.sync);
    window.addEventListener("resize", this.sync);
    // Alt already releases the pointer in GameInput. Keep the camera from
    // recapturing it before the next click on the game.
    this.unlock = e => {
      if (this.player && !this.panel.hidden && e.key === "Alt") mode.input.relockAt = Infinity;
    };
    this.relock = () => { if (mode.input.relockAt === Infinity) mode.input.relockAt = 0; };
    window.addEventListener("keydown", this.unlock);
    window.addEventListener("pointerdown", this.relock);
    this.prepare();
  }
  pick() {
    const { tracks } = this.music;
    const [title, videoId] = tracks[Math.floor(this.mode.ai.audioView.noiseRandom() * tracks.length)];
    this.panel.setAttribute("aria-label", title);
    return { videoId };
  }
  // Build the first paused player during setup, so mounting
  // the cross-origin frame doesn't compete with the first combat frame.
  prepare() {
    if (!this.requested && !this.track && !document.hidden && settings.sound.music && settings.sound.master) {
      this.next = this.pick();
      this.connect();
    }
  }
  update(dt) {
    const m = this.mode;
    if (this.done || m.preparing) return;
    if (!m.zoneActive || m.coop?.waiting || m.player.dead && !m.combat.reinforcing) return this.onDestroy();
    if (m.paused || document.hidden) return;
    if (m.player.inBattle) {
      this.lost = 0;
      if (!this.track) {
        if (!settings.sound.music || !settings.sound.master) return;
        this.track = this.next ?? this.pick();
        this.next = null;
        this.gain = 0;
        this.sync();
      }
    } else if (!this.track) return;
    else this.lost += dt;
    if (m.helpElement.open !== this.help || m.mission?.mapOpen !== this.mapOpen) this.sync();
    // A blocked embed can stay UNSTARTED forever without raising onError.
    // A normal autoplay refusal keeps the visible controls for a direct click.
    if (this.frame && !this.panel.hidden && !this.playing && !this.manual && (this.wait += dt) >= 6) {
      this.wait = 0;
      if (!this.ready || this.ready.getPlayerState() === -1) this.fail();
    }
    if (this.lost > HOLD) this.gain = Math.max(0, this.gain - Math.min(dt, this.lost - HOLD) / FALL);
    else if (this.playing) this.gain = Math.min(1, this.gain + dt / RISE);
    if (this.lost > HOLD && !this.gain) {
      this.track = null;
      this.sync();
    } else if (this.playing) this.volume();
  }
  sync() {
    if (this.done) {
      if (document.hidden) this.remove();
      return;
    }
    if (this.mode.paused) this.prepare();
    this.help = this.mode.helpElement.open;
    this.mapOpen = this.mode.mission?.mapOpen;
    // The iframe keeps its 200×200 layout viewport. Compensate for the
    // monitor scale on the enclosing HUD, independent of 3D resolution.
    const ratio = window.devicePixelRatio || 1;
    if (this.ratio !== ratio) {
      this.ratio = ratio;
      this.panel.style.transform = `scale(${1 / ratio})`;
    }
    // Reserve room for the player and its two-line notice only on changes.
    const hide = !this.track || document.hidden || this.mode.paused || this.help || !settings.sound.music ||
      !settings.sound.master || innerWidth < 16 + 200 / ratio || innerHeight < (this.mapOpen ? 530 : 68) + 200 / ratio;
    this.mode.mission?.view?.roundMap?.fit(hide ? 0 : 44 + 244 / ratio);
    if (hide === this.panel.hidden) {
      if (!hide && this.playing) this.volume();
      return;
    }
    if (hide) {
      this.relock();
      this.playing = false;
      this.ready?.setVolume(0);
      if (this.track) this.ready?.pauseVideo();
      else this.ready?.stopVideo();
      this.panel.hidden = true;
      return;
    }
    this.panel.hidden = false;
    if (this.ready) this.startTrack();
    else if (!this.requested) this.connect();
  }
  async connect() {
    this.requested = true;
    try {
      const YT = await youtube();
      if (this.done || !(this.track || this.next) || !settings.sound.music || !settings.sound.master) {
        this.requested = false;
        return;
      }
      const frame = this.frame = document.createElement("iframe");
      frame.title = "YouTube · 전투 음악";
      frame.allow = "autoplay; encrypted-media; fullscreen";
      frame.referrerPolicy = "strict-origin-when-cross-origin";
      // The first track is already cued by the URL. Loading it again at
      // onReady can cancel that first request before playback ever starts.
      this.loaded = this.track ?? this.next;
      this.manual = false;
      this.wait = 0;
      this.note.textContent = "";
      frame.src = HOST + "/embed/" + this.loaded.videoId + "?enablejsapi=1&playsinline=1&origin=" +
        encodeURIComponent(location.origin);
      this.panel.prepend(frame);
      document.body.append(this.panel);
      this.player = new YT.Player(frame, { host: HOST, events: {
        onReady: e => {
          if (this.done || this.player !== e.target) return;
          this.ready = e.target;
          if (!this.panel.hidden) this.startTrack();
        },
        onStateChange: e => this.state(e.data),
        onAutoplayBlocked: () => {
          this.manual = true;
          this.note.textContent = "영상에서 직접 재생 · Alt로 마우스 해제";
        },
        onError: () => this.fail(),
      } });
    } catch {
      this.fail();
    }
  }
  fail() {
    if (this.done) return;
    this.ready = null;
    this.player?.destroy();
    this.frame?.remove();
    this.player = this.frame = null;
    this.playing = this.requested = false;
    this.note.textContent = "YouTube를 재생할 수 없습니다.";
    document.body.append(this.panel);
  }
  startTrack() {
    if (this.loaded === this.track && this.manual) return;
    this.wait = 0;
    this.level = 0;
    this.ready.setVolume(0);
    if (this.loaded === this.track) this.ready.playVideo();
    else {
      this.note.textContent = "";
      this.manual = false;
      this.loaded = this.track;
      this.ready.loadVideoById(this.track);
    }
  }
  state(state) {
    if (this.done || !this.ready) return;
    this.playing = state === 1;
    if (this.panel.hidden) {
      if (this.playing) { this.ready.setVolume(0); this.ready.pauseVideo(); this.playing = false; }
    } else if (state === 0) {
      this.loaded = null;
      this.startTrack();
    } else if (this.playing) {
      this.manual = false;
      this.note.textContent = "";
    } else if (state === 2) this.manual = true;
  }
  volume() {
    const level = Math.round(100 * settings.sound.master * settings.sound.music * smooth(0, 1, this.gain));
    if (this.level !== level) this.ready.setVolume(this.level = level);
  }
  onDestroy() {
    if (this.done) return;
    this.done = true;
    this.relock();
    window.removeEventListener("keydown", this.unlock);
    window.removeEventListener("pointerdown", this.relock);
    window.removeEventListener("resize", this.sync);
    if (!this.playing || !this.level || document.hidden) return this.remove();
    // The raid's frame loop is over. Keep the player visible through the tail.
    let left = 5;
    this.tail = setInterval(() => {
      this.ready.setVolume(Math.round(this.level * --left / 5));
      if (!left) this.remove();
    }, 50);
  }
  remove() {
    clearInterval(this.tail);
    document.removeEventListener("visibilitychange", this.sync);
    this.player?.destroy();
    this.panel.remove();
  }
}
