import { prepareUiSound, uiSound } from "../../ui/audio/ui-audio.js";
import { browserStorage } from "../../engine/platform/browser-storage.js";
import { decodeLoadout, defaultLoadout, encodeLoadout, withCall } from "../../rules/simulation/loadout.js";
import { sortieScreen } from "../../ui/game/sortie-report.js";
import { readyRoom } from "../../ui/game/ready-room.js";
import { CoopRoom, coopConfig } from "../net/coop-room.js";
import { leaveField } from "./homecoming.js";
import { ReadyStage } from "./ready-stage.js";
import { playerAppearance } from "../actors/appearances.js";

// ScreenFlow methods. The ready room of a game with its own kit: one's loadout
// (kept between sorties), a co-op room when friends are asked in or joined,
// and the start once everyone is ready. The characters are drawn on the game's
// canvas (ready-stage.js), which has no map then.
const SAVED = "reedline-loadout-";

export class ReadyRoom {
  constructor(flow, game, album) {
    Object.assign(this, { flow, game, room: null, status: "" });
    const { kit } = game;
    if (kit.deck) {
      prepareUiSound(true);
      this.stopAir = uiSound("deckAir", .081);
    }
    this.loadout = { ...defaultLoadout(kit), ...decodeLoadout(kit, browserStorage.getItem(SAVED + game.id)), ready: false };
    this.stage = new ReadyStage(flow.render, id => playerAppearance(game, id), kit.deck && kit, album);
    this.ui = readyRoom({ game, stage: this.stage, act: {
      station: tab => {
        const sound = tab === "gear" ? "openRack" : tab === "launch" ? "lockSeat" : tab === "briefing" ? "folio" : "release";
        uiSound(sound, tab === "walk" ? .072 : .144);
      },
      pick: (slot, kind) => this.change(slot.startsWith("call") ? withCall(this.loadout, Number(slot.slice(4)), kind) : { ...this.loadout, [slot]: kind }),
      faction: faction => this.change({ ...this.loadout, faction }),
      ready: () => this.change({ ...this.loadout, ready: !this.loadout.ready }),
      invite: () => this.open(""), join: code => this.open(code), match: () => this.open("", true), leave: () => this.leave(),
    } });
    this.show();
  }
  change(loadout) {
    if (this.starting || (this.loadout.ready && loadout.ready)) return;
    if (this.stage?.deck) {
      const previous = this.loadout;
      if (loadout.ready !== previous.ready) {
        if (this.room) uiSound("readyLatch", loadout.ready ? .173 : .09);
      } else if (loadout.job !== previous.job || loadout.faction !== previous.faction)
        uiSound("chart", .127);
      else if (encodeLoadout(this.game.kit, loadout) !== encodeLoadout(this.game.kit, previous))
        uiSound("fitGear", .135);
    }
    this.loadout = loadout;
    browserStorage.setItem(SAVED + this.game.id, encodeLoadout(this.game.kit, { ...loadout, ready: false }));
    this.send();
    this.show();
    this.start();
  }
  // One pick under way at a time, the latest sent after it: resolves true once
  // the room holds what is shown here.
  send() {
    const { room } = this;
    if (!room?.token) return Promise.resolve(false);
    return room.sending ??= this.sendPicks(room).finally(() => { room.sending = null; });
  }
  async sendPicks(room) {
    for (let sent; this.room === room && !this.closed;) {
      const pick = encodeLoadout(this.game.kit, this.loadout);
      if (pick === sent) {
        if (room.pickPending) { room.pickPending = false; this.show(); }
        return true;
      }
      try {
        await room.request("pick", { pick, ready: this.loadout.ready });
        sent = pick;
      } catch {
        if (this.room !== room || this.closed) return false;
        // A newer choice may be queued behind a lost request. Even an
        // apparent return to the old pick needs sending if the reply was lost.
        if (pick !== encodeLoadout(this.game.kit, this.loadout)) { sent = undefined; continue; }
        this.loadout = { ...this.loadout, ready: false };
        room.pickPending = true;
        this.show();
        return false;
      }
    }
    return false;
  }
  update(room) {
    if (this.room !== room || this.closed) return;
    // A lost cancellation leaves the host seeing "ready". Check the server
    // echo before players() substitutes the local preview. No retry timer.
    const own = room.players.find(p => p.id === room.id);
    if (own && !room.sending && !this.starting) {
      if (own.pick !== encodeLoadout(this.game.kit, this.loadout)) this.send();
      else room.pickPending = false;
    }
    this.show();
    this.start();
  }
  players() {
    const { room } = this, own = { id: room?.id ?? 0, name: "나", loadout: this.loadout, connected: true };
    if (!room?.players?.length) return { players: [own], me: 0 };
    const me = Math.max(0, room.players.findIndex(p => p.id === room.id));
    const players = room.players.map((p, i) => i === me ? own : {
      id: p.id, name: p.id === 0 ? "호스트" : `참가자 ${i + 1}`, loadout: decodeLoadout(this.game.kit, p.pick),
      // The host knows every guest's link; a guest knows the host's.
      connected: room.id === 0 ? Boolean(room.peers.get(p.id)?.open) : p.id !== 0 || Boolean(room.peers.get(0)?.open),
      failed: room.id === 0 && room.peers.get(p.id)?.closed,
    });
    return { players, me };
  }
  show() {
    if (this.closed) return;
    const { room } = this;
    this.ui.show({ ...this.players(), host: !room || room.id === 0, code: !room?.matching && room?.players.length ? room.code : null,
      canInvite: !room && !this.starting, matching: room?.matching, starting: this.starting,
      status: room && [...room.peers.values()].some(p => p.staleBuild) ? "버전이 다른 대원이 있어요. 새로고침 후 다시 참가해 주세요."
        : room?.pickPending ? "장비와 준비 상태를 확인하는 중" : this.status });
  }
  // Without a room: at once. In one: the host starts when all are ready and linked.
  async start() {
    if (this.starting || this.closed || !this.loadout.ready) return;
    if (!this.room) {
      this.starting = true;
      const { flow, game, loadout } = this;
      this.launch(() => flow.beginRaid(game.map, null, loadout));
      return;
    }
    const { room } = this;
    const all = () => this.players().players.every(p => p.loadout?.ready && p.connected);
    if (room.id !== 0 || !room.canStart() || !all()) return;
    this.starting = true;
    this.show();
    const sent = await this.send();
    if (this.room !== room || this.closed) return;
    if (!sent || !room.canStart() || !all()) { this.starting = false; this.show(); return; }
    const seed = 1 + crypto.getRandomValues(new Uint32Array(1))[0] % 999999998;
    const picks = room.players.map(p => p.id ? p.pick : encodeLoadout(this.game.kit, this.loadout));
    room.request("start", { map: this.game.map, seed, roster: room.players.map(p => p.id), picks })
      .catch(error => {
        if (this.room !== room) return;
        this.starting = false;
        this.status = error.message === "start" ? "" : "연결을 확인하고 다시 준비해 주세요.";
        this.show();
      });
  }
  // The network start, not a local ready button, releases a co-op ring.
  // A hidden tab may not draw another frame. Don't leave the team waiting.
  launch(start) {
    const finish=()=>{
      if (this.closed) return;
      this.room=null;
      this.close();
      start();
    };
    if (!this.stage?.launch || document.hidden) return finish();
    this.stage.departing=true;
    this.ui.depart();
    this.release=finish;
    this.releaseTimer=setTimeout(finish,5500);
  }
  async open(code, matching = false) {
    if (this.room || this.starting) return;
    this.status = matching ? "대원을 찾는 중" : "연결 중입니다.";
    const room = this.room = new CoopRoom(coopConfig(this.flow.startupQuery), {
      update: () => this.update(room),
      start: raid => {
        if (this.room !== room || this.closed) return;
        this.starting=true;
        this.launch(() => this.flow.startCoopRaid(room, raid));
      },
      close: reason => {
        if (this.flow.coopRaid?.room === room) this.flow.coopLost(reason);
        else if (this.room === room) {
          this.drop(reason === "version" ? "호스트와 버전이 달라요. 모두 새로고침 후 다시 참가해 주세요."
            : reason === "link" ? "호스트와 연결하지 못했습니다. 다시 참가해 주십시오."
            : reason === "host" ? "호스트가 나갔습니다." : reason ? "협동 연결이 끊겼습니다." : "");
          if ((reason === "link" || reason === "version") && !matching) this.ui.retryJoin();
        }
      },
    });
    room.matching = matching;
    this.show();
    try {
      await room.open(code || undefined, matching ? this.game.map : null);
      if (this.room !== room || this.closed) { room.close(true); return; }
      this.status = "";
      this.send();
    } catch (error) {
      if (this.room !== room || this.closed) { room.close(true); return; }
      this.room = null;
      room.close(true);
      this.drop(matching ? (error.message === "relay" ? "중계 서버에 연결하지 못했습니다." : "매칭에 실패했습니다. 다시 시도해 주세요.")
        : code ? "참가할 수 없습니다. 방 코드를 확인해 주십시오." : "방을 만들 수 없습니다.");
    }
    this.show();
  }
  // Back to being alone in the room.
  drop(status) {
    if (this.release) {
      clearTimeout(this.releaseTimer);
      this.release=null;
      this.stage.departing=false;
      this.stage.launch.reset();
      this.ui.depart(false);
    }
    this.room = null;
    this.status = status;
    this.loadout = { ...this.loadout, ready: false };
    this.starting = false;
    this.show();
  }
  leave() {
    if (this.starting) return;
    if (this.room) {
      const { room } = this;
      this.drop("");
      room.close();
      return;
    }
    this.close();
    this.flow.openTitle();
  }
  frame(now) {
    const dt = Math.min(0.05, (now - (this.last ?? now)) / 1000);
    this.last = now;
    // A failed asset load on the way back must not strand the final tally.
    try {
      this.stage.frame(dt, this.ui.windows(this.stage.seats), this.ui, this.room);
      if (this.stage.returning && !this.stage.seats[0]?.shown) {
        this.loadingSince ??= now;
        if (now-this.loadingSince>15000) throw new Error("갑판을 불러오는 시간이 초과되었습니다.");
      }
    } catch (error) {
      if (!this.flow.report) throw error;
      console.warn("갑판 복귀",error);
      this.close();
      this.flow.report.unavailable();
      return;
    }
    if (this.release && this.stage.launch.done) return this.release();
    if (this.flow.report && !this.stage.returning) {
      this.flow.report.close();
      this.flow.report = null;
    }
  }
  close() {
    if (this.closed) return;
    clearTimeout(this.releaseTimer);
    this.closed = true;
    this.stopAir?.();
    this.flow.ready = null;
    this.room?.close();
    this.ui.close();
    this.stage.dispose();
  }
}

export const readyFlowMethods = {
  // Seated players stay on the pad until the last field result arrives.
  // The simulation reports again on each later extraction, fall or disconnect.
  async showReport(data, coop, player) {
    const { game, traversal } = this;
    await null; // the same-thread simulation can be inside its final step
    if (this.lift || !traversal || traversal !== this.traversal || coop && coop !== this.coopRaid) return;
    if (!this.report) {
      traversal.input.blur();
      traversal.input.active = false;
      traversal.input.releaseLock();
      const looks = coop?.raid.players.map(p => decodeLoadout(game.kit,p.pick)?.player) ?? [player];
      const names = looks.map(id => (game.kit.players.find(p => p.id === id) ?? game.kit.players[0]).name);
      const photos = Object.fromEntries((traversal.mission?.view?.works ?? []).map(w => [w.id,w.photo?.image]));
      this.report = sortieScreen(game.kit, names, coop?.index ?? 0, pending => {
        if (!pending && this.ready) return this.ready.stage.returning.board();
        this.report.close();
        this.report = null;
        if (!pending) return this.openTitle();
        if (this.traversal === traversal) this.releaseSortie(coop);
        this.openReady(game);
      }, photos);
    }
    if (this.report.show(data, () => leaveField(this.render, traversal, this.report, data.members, true))) return;
    // Retain only the last field view. The lift must never delay a peer's
    // final packet, wait for the tally button or step the world again.
    this.releaseSortie(coop, true);
    this.lift = leaveField(this.render, traversal, this.report, data.members);
  },
  releaseSortie(coop, lifting = false) {
    if (coop) {
      this.coopRaid = null;
      const { authority, room } = coop;
      authority?.dispose();
      if (authority && authority.guests.some(g => !g.dropped)) {
        // A final reliable message may still be queued when the host sees
        // the report. Guests close on receipt, not on leaving the report.
        authority.worker = null;
        const timer = setTimeout(() => room.close(), 5000);
        authority.onEmpty = () => { clearTimeout(timer); room.close(); };
      } else room.close();
    }
    if (!lifting) this.leaveWorld();
  },
  openReady(game, album) {
    this.title?.close();
    this.title = null;
    this.game = game;
    this.ready?.close();
    if (this.map) this.clearWorld();
    // The loading shield may finish lifting after an immediate return.
    if (globalThis.__REEDLINE_DEV_API__) this.shaderGuard.disarm();
    this.ready = new ReadyRoom(this, game, album);
  },
};
