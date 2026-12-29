// The scenario table, shared by the headless runner (scenarios.mjs) and the
// step() equivalence tool (step-equivalence.mjs). A scenario runs in the page
// and returns { pass, ...details }. Functions reach the page as source, so
// they must not close over Node-side values (window.reedline only).
// Third person: the call list stands on the status panel (the vitals alone, or
// the loadout card), 8 px clear of it and flush with its side, however wide or
// tall either becomes, and slides away under it.
async function callDock() {
  const r = window.reedline, settle = () => new Promise(done => setTimeout(done, 350)); // the slide, .18 s
  r.enemy.parkAll();
  r.clock.manual(true);
  const menu = document.querySelector(".call-dock>.call-menu"), status = menu?.parentElement.parentElement;
  if (!menu) return { pass: false, error: "the call list is not docked" };
  const card = status.classList.contains("loadout-hud"), px = v => Math.round(v * 10) / 10, seen = {};
  const look = async name => {
    await r.step(2);
    await settle();
    const m = menu.getBoundingClientRect(), s = status.getBoundingClientRect(), scale = s.width / status.offsetWidth;
    seen[name] = { gap: px((s.top + status.clientTop * scale - m.bottom) / scale), side: px((card ? m.left - s.left - status.clientLeft * scale : m.right - s.right) / scale),
      menu: [px(m.width / scale), px(m.height / scale)], status: [px(s.width / scale), px(s.height / scale)],
      onScreen: m.left >= 0 && m.top >= 0 && m.right <= innerWidth };
    return seen[name];
  };
  const hidden = () => menu.hidden && getComputedStyle(menu).visibility === "hidden";
  const ctrl = type => document.body.dispatchEvent(new KeyboardEvent(type, { code: "ControlLeft", key: "Control", bubbles: true, cancelable: true }));
  r.hold("KeyW"); // The game takes keys only while it is played.
  r.release("KeyW");
  if (card) {
    // The first playable tick starts the dive. Its rider has full health,
    // but combat.dead keeps Ctrl locked until the loadout is back.
    await r.step(1);
    for (let i = 0; i < 20 && status.classList.contains("down"); i++) await r.step(30);
    if (status.classList.contains("down")) return { pass: false, error: "No touchdown within 10 seconds" };
  }
  const closed = hidden();
  ctrl("keydown");
  const base = await look("open"), opened = !menu.hidden && getComputedStyle(menu).visibility === "visible" && base.menu.every(v => v > 0);
  if (!opened) return { pass: false, error: "Ctrl does not open the call list", closed, seen };
  // Grow the list with actual call rows. The field's heading is not a call.
  const rows = [...menu.querySelectorAll(":scope > .call-row")], first = rows.find(row => !row.hidden);
  if (!first) return { pass: false, error: "The call list has no visible calls", closed, seen };
  const extra = rows.filter(row => row.hidden).slice(0, 2).map(() => first.cloneNode(true));
  const wide = document.createElement("div");
  wide.style.cssText = `width:${base.menu[0] + 40}px;height:20px`;
  menu.append(...extra, wide);
  const longer = await look("longer list");
  // The panel under it: taller and wider, then smaller than it was.
  Object.assign(status.style, { boxSizing: "border-box", height: `${base.status[1] + 70}px`, width: `${base.status[0] + 80}px` });
  const bigger = await look("bigger panel");
  Object.assign(status.style, { height: `${base.status[1] * 0.7}px`, width: `${base.status[0] * 0.8}px` });
  const smaller = await look("smaller panel");
  status.removeAttribute("style");
  for (const row of [...extra, wide]) row.remove();
  const back = await look("as it was");
  ctrl("keyup");
  await r.step(2);
  await settle();
  const grew = longer.menu[0] > base.menu[0] + 30 && longer.menu[1] > base.menu[1] + 30 &&
    bigger.status[1] > base.status[1] + 60 && bigger.status[0] > base.status[0] + 70 && smaller.status[1] < base.status[1];
  const stands = Object.values(seen).every(at => Math.abs(at.gap - 8) <= 0.6 && Math.abs(at.side) <= 0.6 && at.onScreen);
  const same = JSON.stringify(back) === JSON.stringify(base);
  const closedAgain = hidden();
  return { pass: closed && opened && closedAgain && grew && stands && same, on: card ? "loadout card" : "vitals", closed, opened, closedAgain, grew, stands, same, seen };
}

export const scenarios = {
  // Frag: an enemy in the open next to the blast dies; one behind static cover
  // on terrain at the same altitude is untouched.
  async "grenade-static-cover"() {
    const r = window.reedline, p = r.state().player;
    const floor = (x, z) => window.__reedlineRaid.query.floorHeightAt(x, z);
    const [a, b] = r.state().enemies.filter(e => e.alive && e.rounds > 0).sort((a,b) => a.health - b.health).map(e => e.id);
    r.enemy.parkAll([a, b]);
    r.clock.manual(true);
    // Standable spots on a 2 m grid around the spawn, then a pair A/B with a
    // blast point that sees A (1.2 m away) but has static cover before B.
    const chest = (s) => ({ x: s.x, y: s.y + 1, z: s.z });
    const spots = [];
    for (let x = p.x - 40; x <= p.x + 40; x += 2)
      for (let z = p.z - 40; z <= p.z + 40; z += 2)
        if (r.canStand(x, z)) spots.push({ x, z, y: floor(x,z) });
    let setup = null;
    for (const A of spots) {
      for (const B of spots) {
        const d = Math.hypot(B.x - A.x, B.z - A.z);
        if (d < 2.5 || d > 4.5) continue;
        const blast = { x: A.x + (B.x - A.x) / d * 1.2, z: A.z + (B.z - A.z) / d * 1.2 };
        const from = { ...blast, y: floor(blast.x, blast.z) + .2 };
        const cover = r.blocked(from, chest(B));
        if (r.blocked(from, chest(A)) || !cover || cover.kind === "door") continue;
        setup = { blast, A, B, cover: cover.kind, distanceToB: +(d - 1.2).toFixed(2) };
        break;
      }
      if (setup) break;
    }
    if (!setup) return { pass: false, error: "no cover setup found" };
    r.enemy.teleport(a, setup.A.x, setup.A.z);
    r.enemy.teleport(b, setup.B.x, setup.B.z);
    r.player.teleport(setup.blast.x + 30, setup.blast.z);
    const hpB = r.enemy.get(b).health;
    r.explodeAt(setup.blast.x, setup.blast.z);
    await r.step(2);
    const A = r.enemy.get(a), B = r.enemy.get(b);
    return { pass: !A.alive && B.alive && B.health === hpB, cover: setup.cover, distanceToB: setup.distanceToB,
      openEnemy: A, coveredEnemy: B };
  },

  // Hearing: a pistol shot makes an unaware enemy 15 m away react.
  async "gunshot-heard"() {
    const r = window.reedline, p = r.state().player;
    const id = r.state().enemies.find(e => e.alive && e.rounds > 0).id;
    r.enemy.parkAll([id]);
    r.clock.manual(true);
    r.enemy.teleport(id, p.x - 15, p.z);
    r.enemy.face(id, p.x - 40, p.z);
    r.press("Digit2");
    await r.step(90);
    const before = r.enemy.get(id).state;
    const mode = window.__reedlineRaid, actor = mode.ai.enemies.find(e => e.id === id);
    r.turnCamera(-90, -20);
    await r.step(2);
    const initial = r.state().player, listener = r.enemy.get(id);
    mode.input.active = true;
    mode.input.pointer.inside = true;
    mode.input.buttons.add(0);
    mode.input.clicks.push({ button: 0 });
    await r.step(6);
    mode.input.buttons.delete(0);
    const shot = r.state().player.rounds < initial.rounds;
    const heard = actor.sourceNotice?.kind;
    await r.step(114);
    const after = r.enemy.get(id).state;
    return { pass: shot && heard === "sound" && initial.weapon === "pistol" && before === "patrol" && after !== "patrol", shot, before, after, heard,
      weapon: initial.weapon, initial: initial.rounds, rounds: r.state().player.rounds, distance: Math.hypot(initial.x - listener.x, initial.z - listener.z) };
  },

  // Smart behaviour: a player who just walks away keeps getting shot at
  // (the enemy must not only follow and stop).
  async "fires-at-retreating-player"() {
    const r = window.reedline, p = r.state().player;
    const id = r.state().enemies.find(e => e.alive && e.rounds > 0).id;
    r.enemy.parkAll([id]);
    r.clock.manual(true);
    r.enemy.teleport(id, p.x, p.z - 7);
    r.enemy.face(id, p.x, p.z);
    for (let i = 0; i < 80; i++) { r.player.setHealth(100); await r.step(1); }
    r.events(true);
    r.turnCamera(0, 0);
    r.hold("KeyS");
    // An authored burst launches real projectiles without consuming the
    // inventory magazine. Count launches by this shooter, including misses.
    const shots = window.__reedlineRaid.combat.shotResolution, prepare = shots.prepareShot;
    let frame = 0, late = 0, early = 0, hits = 0;
    shots.prepareShot = function (input) {
      const shot = prepare.call(this, input);
      if (shot.sourceId === id) { if (frame < 200) early++; else late++; }
      return shot;
    };
    try {
      for (; frame < 480; frame++) {
        r.player.setHealth(100);
        await r.step(1);
        for (const ev of r.events(true)) if (ev.kind === "hit" && ev.shooter === id) hits++;
      }
    } finally {
      shots.prepareShot = prepare;
      r.release("KeyS");
    }
    const last = r.state().player, retreat = Math.hypot(last.x - p.x, last.z - p.z);
    return { pass: late >= 1 && retreat > 5, early, late, hits, retreat };
  },

  "call-dock-loadout": callDock,
};

export const scenarioMap = () => "shoulder-random";

// A scenario method (`async "name"() {}`) becomes an async function
// expression the page can evaluate, e.g. `(${name}())`.
export function scenarioExpression(fn) {
  return `(${fn.toString().replace(/^async\s*"[^"]+"\s*\(/, "async function (")})()`;
}
