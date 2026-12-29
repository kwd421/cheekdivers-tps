import { WorldQueryRules } from "./world-query-rules.js";
export class WorldQuery extends WorldQueryRules {
  registerMapTags(map) {
    // Tags/names for this map's game objects: collision records by kind,
    // doors, buildings, exits, stations (and enemies, added by the AI).
    for (const b of map.buildings || []) this.tags.add(b, ["building", b.userData.type], b.name);
    for (const e of map.exits || []) this.tags.add(e, ["exit"], e.name);
    for (const s of map.stations || []) this.tags.add(s, ["station"], s.name);
  }
  floorAreas(b, bounds) {
      const areas = b.userData.floorAreas || [
        {
          x: 0,
          z: 0,
          w: bounds.w - 0.2,
          d: bounds.d - 0.2,
          y:
            b.userData.floorOffset ??
            (b.userData.type === "urban-block" || b.userData.type === "clinic"
              ? 0.24
              : 0.36),
        },
      ];
    return areas;
  }
}
