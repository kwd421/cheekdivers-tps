import { trim } from '../../engine/lib/object-shape.js';
import { copyViewValues } from './view-events.js';
const INPUT_SETS = ['keys', 'pressed', 'buttons'];
// Browser-independent packet ownership. Only buffers, never actor objects,
// leave the simulation. Membership changes are the only allocation point.
export class SnapshotExchange {
  constructor() { this.available = []; this.bytes = -1; }
  release(buffer) {
    if (buffer.byteLength === this.bytes) this.available.push(buffer);
  }
  capture(snapshot) {
    const bytes = snapshot.data.byteLength;
    if (bytes !== this.bytes) {
      this.bytes = bytes;
      this.available = [new ArrayBuffer(bytes), new ArrayBuffer(bytes)];
    }
    const buffer = this.available.pop();
    if (!buffer) throw new Error('Snapshot backpressure: return a buffer before stepping');
    new Float64Array(buffer).set(snapshot.data);
    return buffer;
  }
}

export function restorePlayerInput(target, source) {
  for (const key of INPUT_SETS) {
    if (source[key] === undefined || source[key] === target[key]) continue;
    target[key].clear();
    for (const value of source[key]) target[key].add(value);
  }
  for (const key in source) if (key !== 'player' && !INPUT_SETS.includes(key)) {
    const value = source[key];
    if (value && typeof value === 'object') {
      const out = target[key] ||= Array.isArray(value) ? [] : {};
      if (Array.isArray(value)) trim(out, value.length);
      copyViewValues(out, value);
    } else target[key] = value;
  }
}

export function simulationMap(map) {
  const result = {};
  for (const key of ['id', 'width', 'depth', 'spawn', 'patrols', 'loot', 'slowZones', 'aiPolicy',
    'interiors', 'investigateGunfire', 'exits', 'mission',
    'startHealth', 'notes', 'hazards', 'openingLine', 'retrySpawns', 'indoor', 'interior',
    'indoorLight', 'fullSight', 'wholeView', 'soundRooms', 'cameraFrames', 'observerCamera', 'switches',
    'maxHealth', 'enemyArmor', 'armorRules', 'enemyRules', 'grenadeRules', 'weaponRules', 'supportCalls', 'supplySites', 'unlimitedSupport', 'patrolWaves', 'extraction', 'missionArea',
    'fixedHour', 'bleedingEnabled', 'lootEnabled', 'minimap', 'loadout', 'enemyWalkOnly'])
    if (map[key] !== undefined) result[key] = map[key];
  return result;
}
