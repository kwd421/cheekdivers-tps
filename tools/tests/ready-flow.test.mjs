import assert from "node:assert/strict";
import test from "node:test";
import { Group, Texture, TextureLoader } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { Room } from "../../server/signal/rooms.mjs";
import { CoopRoom } from "../../dist/js/view/net/coop-room.js";
import { browserStorage } from "../../dist/js/engine/platform/browser-storage.js";
import { SHOULDER_GAME as game } from "../../dist/js/content/games/shoulder.js";
import { defaultLoadout, encodeLoadout } from "../../dist/js/rules/simulation/loadout.js";

const encode = loadout => encodeLoadout(game.kit, loadout);

async function lobbyFor(t, local = 1) {
  // ReadyFlow imports the actor registry. No renderer, media or browser is needed for picks.
  t.mock.method(TextureLoader.prototype, "load", () => new Texture());
  t.mock.method(GLTFLoader.prototype, "loadAsync", async () => ({ scene: new Group(), animations: [], userData: {} }));
  t.mock.method(browserStorage, "setItem", () => {});
  const { ReadyRoom } = await import("../../dist/js/view/game/ready-flow.js");
  const server = new Room();
  async function request(op, member, fields) {
    const body = JSON.stringify({ op, ...member, ...fields });
    const response = await server.fetch(new Request("https://local", { method: "POST", body }));
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    return data;
  }
  const members = [await request("create"), await request("join")];
  const choices = members.map(() => ({ ...defaultLoadout(game.kit), ready: true }));
  const start = () => request("start", members[0], { map: game.map, seed: 18, roster: [0, 1], picks: choices.map(encode) });
  const pick = (i, loadout) => request("pick", members[i], { pick: encode(loadout), ready: loadout.ready });
  await pick(0, { ...choices[0], ready: local !== 0 });
  await pick(1, choices[1]);
  const room = Object.assign(Object.create(CoopRoom.prototype), {
    ...members[local], peers: new Map([[1 - local, { open: true }]]), players: [],
    request: (op, fields) => request(op, members[local], fields),
  });
  const ui = { show(state) { this.state = state; } };
  const lobby = Object.assign(Object.create(ReadyRoom.prototype), { game, room, ui, status: "",
    loadout: { ...choices[local], ready: local !== 0 } });
  const refresh = async () => {
    room.players = (await request("poll", members[local])).players;
    lobby.update(room);
  };
  await refresh();
  return { lobby, ui, room, refresh, choices, start, pick, request, members };
}

test("a lost cancel is repaired by the next room update and rejects the host's stale picks", async t => {
  const { lobby, room, ui, refresh, start, choices } = await lobbyFor(t);
  const send = room.request;
  let attempts = 0;
  room.request = async (...args) => {
    if (++attempts === 1) throw new Error("offline");
    return send(...args);
  };
  lobby.change({ ...lobby.loadout, ready: false });
  assert.equal(await room.sending, false);
  assert.ok(ui.state.status);
  await refresh();
  await room.sending;
  await refresh();
  await refresh();
  assert.equal(attempts, 2);
  assert.equal(ui.state.status, "");
  assert.equal(room.players[1].pick, encode(lobby.loadout));
  await assert.rejects(start(), /start/);
  lobby.change(choices[1]);
  await room.sending;
  await start();
});

test("an acknowledged cancel with a lost response needs no extra pick", async t => {
  const { lobby, ui, room, refresh } = await lobbyFor(t);
  const send = room.request;
  let attempts = 0;
  room.request = async (...args) => { attempts++; await send(...args); throw new Error("timeout"); };
  lobby.change({ ...lobby.loadout, ready: false });
  await room.sending;
  await refresh();
  assert.equal(attempts, 1);
  assert.equal(ui.state.status, "");
});

test("a newer weapon and look queued behind a failed pick are sent together", async t => {
  const { lobby, room, refresh } = await lobbyFor(t);
  const send = room.request, blocked = Promise.withResolvers();
  room.request = () => blocked.promise;
  lobby.change({ ...lobby.loadout, ready: false });
  const pending = room.sending;
  lobby.change({ ...lobby.loadout, primary: "smg", player: "butter" });
  await refresh();
  assert.equal(room.sending, pending);
  room.request = send;
  blocked.reject(new Error("offline"));
  assert.equal(await pending, true);
  await refresh();
  assert.equal(room.players[1].pick, encode(lobby.loadout));
  assert.equal(lobby.loadout.ready, false);
});

test("host controls lock while starting and re-open when the guest cancels during the last send", async t => {
  const { lobby, room, ui, refresh, pick, choices } = await lobbyFor(t, 0);
  const send = room.request, blocked = Promise.withResolvers();
  room.request = async (...args) => { await blocked.promise; return send(...args); };
  lobby.change(choices[0]);
  assert.equal(ui.state.starting, true);
  await pick(1, { ...choices[1], ready: false });
  await refresh();
  blocked.resolve();
  await room.sending;
  assert.equal(ui.state.starting, false);
  assert.equal(ui.state.players[1].loadout.ready, false);
});

test("a late failed cancel cannot overwrite readiness after leaving and joining the same code", async t => {
  const { lobby, room, choices, request, members } = await lobbyFor(t);
  const blocked = Promise.withResolvers();
  room.request = () => blocked.promise;
  lobby.change({ ...lobby.loadout, ready: false });
  const pending = room.sending;
  const old = members[1];
  lobby.drop("");
  await request("leave", old);
  const next = await request("join");
  const replacement = lobby.room = Object.assign(Object.create(CoopRoom.prototype), {
    ...next, peers: room.peers, players: (await request("poll", next)).players,
    request: (op, fields) => request(op, next, fields),
  });
  const fresh = { ...choices[1], primary: "smg", player: "butter" };
  lobby.change(fresh);
  await replacement.sending;
  blocked.reject(new Error("offline"));
  assert.equal(await pending, false);
  lobby.update(room);
  assert.deepEqual(lobby.loadout, fresh);
  const picks = [encode(choices[0]), encode(fresh)];
  await request("start", members[0], { map: game.map, seed: 18, roster: [0, next.id], picks });
  assert.deepEqual((await request("poll", next)).start.players.map(p => p.pick), picks);
});
