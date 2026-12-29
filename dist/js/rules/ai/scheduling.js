export function advancePaths(system, now) {
  const pending = system.enemies.filter(e => e.alive && !e.remoteIdle && e.navigator.request?.status === "searching");
  const start = now();
  const run = (queue, budget, cursorKey = "pathCursor") => {
    system[cursorKey] ??= 0;
    const deadline = now() + budget;
    while (queue.length && now() < deadline) {
      const index = system[cursorKey]++ % queue.length;
      const request = queue[index].navigator.request;
      const workStart = now();
      request.step(Math.min(.45, Math.max(.01, deadline - workStart)));
      request.workMs = (request.workMs || 0) + now() - workStart;
      if (queue[index].navigator.request.status !== "searching") queue.splice(index, 1);
    }
  };
  if (system.decisionPolicy !== "scheduled") run(pending, 3);
  else {
    const urgent = [], background = [];
    for (const enemy of pending)
      (enemy.state === "combat" || enemy.state === "alert" || enemy.threat.active ? urgent : background).push(enemy);
    // Quiet patrol work cannot consume an entire combat frame. Background work
    // still gets a guaranteed slice, and every search resumes its own frontier.
    // Each priority owns its rotation. Sharing a cursor lets background slices
    // repeatedly skip the same urgent actors when queue sizes align.
    run(urgent, 1.5, "urgentPathCursor");
    // Long crossings can begin in view. Use only the part of the combat
    // slice left over once all urgent requests have had first call.
    const spare = system.awakeOnScreen && background.length ? Math.max(0, 1.5 - (now() - start)) : 0;
    run(background, .55 + spare, "backgroundPathCursor");
  }
  system.pathWorkMs = now() - start;
  let pendingPaths = 0;
  for (let i = 0; i < system.enemies.length; i++)
    if (system.enemies[i].navigator.request?.status === "searching") pendingPaths++;
  system.pendingPaths = pendingPaths;
}
