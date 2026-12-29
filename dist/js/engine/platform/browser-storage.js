/** @type {import("../engine/contracts/storage.js").SyncStorage} */
export const browserStorage = {
  /** @param {string} k */
  getItem: (k) => globalThis.localStorage.getItem(k),
  /** @param {string} k @param {string} v */
  setItem: (k, v) => globalThis.localStorage.setItem(k, v),
};
