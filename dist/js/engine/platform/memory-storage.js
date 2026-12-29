/**
 * @param {Object<string, string>} [entries]
 * @returns {import("../engine/contracts/storage.js").SyncStorage}
 */
export function createMemoryStorage(entries = {}) {
  const values = new Map(Object.entries(entries).map(([k, v]) => [k, String(v)]));
  return {
    getItem: (k) => values.get(k) ?? null,
    setItem: (k, v) => { values.set(k, String(v)); },
  };
}
