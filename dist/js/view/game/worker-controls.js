
const describe = a => ({ id: a.id, x: a.position.x, y: a.position.y, z: a.position.z, alive: a.alive, health: a.health });
const member = a => ({ ...describe(a), vehicleSeat: a.vehicleSeat ?? -1, vehicleIndex: a.vehicleIndex ?? -1,
  vehicleRole: a.vehicle?.spec.seats?.[a.vehicleSeat]?.role, deployCall: a.vehicle?.deployCall });
export const workerControlMethods = {
  state() {
    const room = this.authority?.room ?? this.room;
    return { player: member(this.mode.player), players: this.mode.players.map(member),
      enemies: this.mode.ai.enemies.map(describe),
      links: room && Array.from(room.peers, ([id, peer]) => ({ id, open: peer.open, error: peer.error,
        pending: peer.reliable?.bufferedAmount, ...peer.count })) };
  },
  hold(key) { this.mode.input.keys.add(key); },
  release(key) { this.mode.input.keys.delete(key); },
  aimAt(x, y, z) {
    const p = this.mode.render.worldUI.point({ x, y, z }), input = this.mode.input;
    Object.assign(input.pointer, { x: p.x, y: p.y, inside: true });
  },
  fire() { this.mode.input.singleFire = true; },
};
