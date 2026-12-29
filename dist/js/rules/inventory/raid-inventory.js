import { emitView } from "../simulation/view-events.js";
import { localCue } from "../simulation/audio-events.js";
import { INTERACT_REACH, INTERACT_FLOOR_GAP, containersInReach } from "./containers.js";

// TPS has two field interactions: collect supplies or recover the actual
// weapon lying on the ground. The host resolves both from a single input.
export class RaidInventory {
  constructor(mode, session, view) {
    this.mode = mode;
    this.session = session;
    this.view = view;
    this.events = mode.events;
    this.eventActor = mode.playerIndex ? `inventory:${mode.playerIndex}` : "inventory";
    this.unsubscribe = session.onChange(() => mode.syncEquipment());
  }

  inReach() {
    const { mode, session } = this, p = mode.position();
    const supplies = mode.supplies?.(p) ?? [];
    if (!session.raid?.dropRevision) return supplies;
    return containersInReach(session.raid.containers, p, {
      reach: INTERACT_REACH, floorGap: INTERACT_FLOOR_GAP,
      floorOf: c => c.y ?? mode.floorAt(c.x, c.z).y,
      skip: c => !c.kitSlot || !c.grid?.entries.length,
    }).map(({ id, container, distance }) => ({ id, ...container, distance }))
      .concat(supplies).sort((a,b) => a.distance-b.distance);
  }

  updateVisuals() { emitView(this, "inventory.visuals"); }
  syncDroppedVisuals() { emitView(this, "inventory.drops"); }
  update(dt) {
    const { mode, session } = this;
    if (!session.raid || (mode.isDead() && !mode.waitingForReinforcement)) return "";
    session.raid.elapsed += dt;
    if (!mode.isDead()) mode.setInventoryState(false, session.weight, session.carryLimit);
    return "";
  }

  interact(near) {
    const { mode, session } = this;
    if (!session.raid || mode.isDead()) return;
    let taken;
    if (near.delivery) taken = mode.takeSupply(near.id, mode.position());
    else {
      const item = session.raid.containers[near.id];
      if (!item?.kitSlot) return;
      taken = session.recover(item);
    }
    if (!taken) return localCue(this, "supply:blocked");
    mode.cancelPath();
    localCue(this, near.delivery ? "supply:take" : "weapon:recover");
    mode.playAction("pickUp", .8, { full:true });
  }
  dispose() { this.unsubscribe(); this.view?.dispose(); }
}
