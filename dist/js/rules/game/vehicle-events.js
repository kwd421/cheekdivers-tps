// A vehicle's events: what happened to it this frame, by name, in order, on
// its record (v.events). The rules push them where they happen; whoever
// listens (view/audio/vehicle-sound.js VEHICLE_SOUNDS) is told each one by
// name and does not guess from the record's state.
//   start    the engine is started (she sits in it, the door shut)
//   stop     the engine is switched off (she gets out)
//   shut     one or more doors finished closing after a rider passed
//   gear     first or reverse goes in from a stop
//   shift    an up- or downshift
//   crash    the body hit something hard (detail.impact 0..1)
//   ram      the body ran into a character (detail.impact 0..1)
//   broken   it reached 0 HP: the engine and the horn die with it
//   hornOn / hornOff   T pressed / let go
export const VEHICLE_EVENTS = ["start", "stop", "shut", "gear", "shift", "crash", "ram", "broken", "hornOn", "hornOff"];

// Once a frame, after everything that drives, hits or breaks vehicles: every
// vehicle's events to listener.vehicle(name, detail), then cleared. Engine
// readings follow each running vehicle, regardless of who is driving it.
export function publishVehicleEvents(listener, vehicles) {
  for (const v of vehicles) {
    if (!v.events.length && !v.engineOn) continue;
    const at = { x: v.x, y: v.y, z: v.z };
    if (v.events.length) {
      const detail = { vehicle: v, impact: v.impact, at };
      for (const name of v.events) listener?.vehicle?.(name, detail);
      v.events.length = 0;
    }
    if (v.engineOn)
      listener?.vehicleEngine?.({ vehicle: v, speed: v.speed, top: v.spec.speed, gear: v.gear, at });
  }
}
