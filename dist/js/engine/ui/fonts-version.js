// How many times a web font has finished loading: text painted into a cached
// canvas before then used a fallback face, so a cache that keeps painted text
// (SpriteStamps, the aim rig's gauges, damage numbers) repaints when this moves.
let loaded = 0;
globalThis.document?.fonts?.addEventListener?.("loadingdone", () => { loaded++; });
export function fontsVersion() { return loaded; }
