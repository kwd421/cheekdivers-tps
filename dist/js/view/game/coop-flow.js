import { CoopAuthority } from "../net/coop-authority.js";
import { createCoopSession } from "../../rules/simulation/coop-loadout.js";
import { decodeLoadout } from "../../rules/simulation/loadout.js";
import { gameFor } from "../../content/games/index.js";
import { DEPLOYABLE } from "../../content/campaign/definitions.js";

const HOST_LEFT = "호스트와 연결이 끊겼습니다. 출격을 종료했습니다.";
const NETWORK = "협동 연결이 끊겼습니다.";

export const coopFlowMethods = {
  async startCoopRaid(room, raid) {
    const index = raid.players.findIndex(p => p.id === room.id);
    if (index < 0 || !DEPLOYABLE.includes(raid.map) || !this.mapFactories[raid.map]) {
      room.close(); this.coopHome("출격 지역을 열 수 없습니다."); return;
    }
    try {
      const session = createCoopSession(raid.map, raid.players[index].pick);
      const authority = index === 0 ? new CoopAuthority(room, raid.players) : null;
      const players = authority ? raid.players.map((p, i) => i
        ? { session: createCoopSession(raid.map, p.pick).snapshot() } : {}) : null;
      const { kit } = gameFor(raid.map);
      const host = kit && decodeLoadout(kit, raid.players[0].pick);
      this.coopRaid = { room, raid, index, session, authority, players, faction: host?.faction, job: host?.job };
      await this.beginRaid(raid.map, this.coopRaid);
      if (!this.coopRaid || this.coopRaid.room !== room) return;
      if (!this.traversal?.worker || this.traversal.session !== session) {
        this.finishCoopRaid("출격을 준비하지 못했습니다.");
        return;
      }
    } catch {
      if (this.coopRaid?.room === room) this.finishCoopRaid("출격을 준비하지 못했습니다.");
      else { room.close(); this.coopHome("출격을 준비하지 못했습니다."); }
    }
  },
  // The room went while its raid ran (reason: "host", "network").
  coopLost(reason) { return this.finishCoopRaid(reason === "host" ? HOST_LEFT : NETWORK); },
  async finishCoopRaid(message, personalResult = false) {
    const coop = this.coopRaid;
    if (!coop) return;
    if (this.report) {
      this.report.close();
      this.report = null;
    }
    // The host's result can precede a teammate's boarding or fall. Keep the
    // simulation running until the guests receive their own results and leave.
    if (personalResult && coop.authority?.guests.some(g => !g.dropped)) {
      this.traversal.input.active = false;
      this.traversal.input.releaseLock();
      const notice = coop.waiting = this.coopNotice(message + " 남은 대원을 기다립니다. 방을 닫으면 모두의 작전이 끝납니다.");
      notice.oncancel = e => e.preventDefault();
      const button = notice.querySelector("button");
      button.textContent = "방 닫기";
      button.onclick = coop.authority.onEmpty = () => this.finishCoopRaid(message);
      return;
    }
    this.coopRaid = null;
    coop.waiting?.close();
    coop.authority?.dispose();
    coop.room.close();
    await this.returnTitle();
    if (message) this.coopNotice(message);
  },
  // A raid that never began: the notice where the lobby was opened.
  coopHome(message) {
    if (this.traversal) this.coopNotice(message); else this.openTitle(message);
  },
  coopNotice(message) {
    const notice = document.createElement("dialog");
    notice.className = "coop-lobby ui-kit ui-panel ui-roomy";
    notice.innerHTML = '<p role="status"></p><button type="button">확인</button>';
    notice.querySelector("p").textContent = message;
    notice.querySelector("button").onclick = () => notice.close();
    notice.onclose = () => notice.remove();
    document.body.append(notice);
    notice.showModal();
    return notice;
  },
};
