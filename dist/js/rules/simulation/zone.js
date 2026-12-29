export function simulationZone(mode, state) {
  const { index, player, input, combat, areas, visibility, session, runtime } = state;
  return {
      events: mode.events,
      players: mode.players, playerIndex: index,
      map: mode.map,
      get breakables() { return combat.cover.breakables; },
      get stockMask() { return mode.deliveries?.stockMask ?? 0; },
      supplies: position => mode.deliveries?.nearby(position) ?? [],
      takeSupply: (id, position) => mode.deliveries?.collect(id, position, session),
      areas,
      areaBody: () => mode.areaBody(player),
      isDead: () => player.dead,
      get waitingForReinforcement() { return Boolean(combat.reinforcing); },
      cancelPath: () => player.cancelPath(),
      setInputActive: active => { input.active = active; },
      blurInput: () => input.blur(),
      consume: code => input.consume(code),
      isDown: (...codes) => input.isDown(...codes),
      isHeld: code => input.active && input.keys.has(code),
      clicked: button => input.clicks.some(c => c.button === button),
      buttonDown: button => input.buttons.has(button),
      get workCursor() { return input.active && input.uiBlocked ? input.pointer : null; },
      setInventoryState: (opened, weight, limit) => {
        player.inventoryOpen = opened;
        if (weight !== undefined) player.loadWeight = weight;
        if (limit !== undefined) player.carryLimit = limit;
      },
      cancelReload: () => combat.cancelActiveReload(),
      cancelTreatment: () => combat.cancelTreatment(),
      treat: (...args) => player.useItem(...args),
      syncEquipment: () => combat.syncEquipment(),
      playAction: (...args) => combat.playAction(...args),
      heldAction: name => combat.action?.name === name && combat.action.hold,
      lastDamage: () => combat.vitals.lastDamage,
      floorAt: (...args) => mode.query.floorAt(...args),
      vehicles: mode.query.vehicles,
      dynamic: mode.query.dynamic,
      poseVehicle: v => mode.query.poseVehicle(v),
      addCollider: record => mode.query.addCollider(record),
      enableSurfaces: id => mode.query.enableSurfaces(id),
      crates: () => mode.query.tags.findByTag("crate"),
      updateRooms: point => visibility.updateRooms(point),
      enemies: () => mode.ai.enemies,
      enemyWeapon: enemy => mode.combat.enemyFire.records.find(v => v.enemy === enemy)?.runtime?.instance,
      cue: (name, at, radius) => {
        mode.ai.audio.cue(name, { at });
        if (radius) mode.ai.sounds.emit(at, radius, "machinery", null, null, { heightOffset: 0 });
      },
      alarm: (point, radius) => mode.ai.sounds.emit(point, radius, "alarm", player),
      syncVitals: () => {
        combat.vitals.health = session.health;
        combat.vitals.bleeding = session.bleeding;
      },
      position: () => ({ ...player.motion.transform.position }),
      enemyPosition: enemy => ({ ...enemy.motion.transform.position }),
      toast: message => runtime.toast(message),
      get mission() { return state.mission; },
      get paused() { return mode.paused; },
      get clickMovement() { return mode.clickMovement; },
      get callHeld() { return input.callHeld; },
    };
}
