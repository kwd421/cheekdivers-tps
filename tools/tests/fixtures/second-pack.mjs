// Test-only pack. Adapter defaults are installed before their normal packed()
// lookup by the isolated verification build, never by product code.
export const IMAGE = 'assets/testpack-image.png';
export const AUDIO = 'assets/testpack-audio.mp3';
export const VIDEO = 'assets/testpack-video.mp4';
const words = new Set(['name', 'description', 'brief', 'title', 'route', 'exits',
  'debrief', 'tag', 'label', 'prompt']);
export const evidence = { text: [], assets: [], supplied: [] };
const remember = (list, value) => { if (!list.includes(value)) list.push(value); };
export function replacePresentation(value, key = '', path = '') {
  if (Array.isArray(value)) return value.map(v => replacePresentation(v, key, path));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value)
    .map(([k, v]) => [k, replacePresentation(v, k, `${path}.${k}`)]));
  if (typeof value !== 'string') return value;
  // Pictures and sounds only, embedded or by file: models (.glb, embedded as
  // data:application/... in the test build) are base models the pack reuses.
  if (/^(?:data:(?:image|audio|video)\/|.*\.(?:png|jpe?g|webp|mp3|wav|mp4)(?:\?|$))/.test(value)) {
    if (![IMAGE, AUDIO, VIDEO].includes(value)) remember(evidence.assets, value);
    return /(?:audio|mp3|wav)/.test(value.slice(0, 80)) ? AUDIO : IMAGE;
  }
  if (words.has(key) || path.includes('.signs.') || path.includes('messages.')) {
    remember(evidence.text, value);
    // Replace the literal completely so the detector cannot match its own override.
    return `TESTPACK-${path.replace(/[^\w.-]/g, '-')}` +
      [...value.matchAll(/\{\w+\}/g)].map(m => ` ${m[0]}`).join('');
  }
  return value;
}
export function createTestPack(base, recipes) {
  const pack = replacePresentation(base);
  pack.bunkerName = 'TESTPACK-SHELTER';
  pack.recipes = replacePresentation(recipes, '', 'recipes');
  pack.media = {};
  pack.appearances = {};
  // Filled by base-factories once its existing module has initialized.
  pack.mapFactories = null;
  pack.shelter = null;
  return pack;
}
export function supply(pack, table, key, def) {
  remember(evidence.supplied, `${table}.${key}`);
  const defaults = table === 'appearances' || table === 'modelProps'
    ? { ...def, testpackMarker: `TESTPACK-${table}-${key}` }
    : replacePresentation(def, '', `${table}.${key}`);
  if (!pack[table]) pack[table] = {};
  pack[table][key] = { ...defaults, ...pack[table][key] };
  if (table === 'media' && key === 'loading') pack.media.loading = { load: async () => VIDEO };
  if (table === 'media' && key === 'title') Object.assign(pack.media.title,
    { art: IMAGE, logo: IMAGE, favicon: IMAGE, start: 'plain', title: 'TESTPACK-TITLE', prompt: 'TESTPACK-START' });
}
