const DEVELOPMENT_QUERY_KEYS = ["dev", "ai-log", "perf-route", "raid", "map", "edit", "sound-lab", "ai-lab", "mainthread"];

export function stripDevelopmentQuery(query) {
  let changed = false;
  for (const key of DEVELOPMENT_QUERY_KEYS) {
    if (!query.has(key)) continue;
    query.delete(key);
    changed = true;
  }
  if (!changed) return;
  const productionURL = new URL(location.href);
  productionURL.search = query.toString();
  history.replaceState(history.state, "", productionURL);
}
