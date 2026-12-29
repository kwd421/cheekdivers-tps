import { READY_MEDIA } from "../../content/ready-media.js";
import { actionKey } from "../../rules/settings/settings.js";
import { uiScale } from "../../ui/game/ui-scale.js";
import { setHidden, setStyle, setText } from "../../engine/ui/core/dom.js";
import { rulesOf } from "../../content/games/rules-of.js";
import { groundDistance } from "../../engine/areas.js";
// Tab uses the same world projection and radar in both layouts. The
// expedition chart bakes its relief and site footprints once, at load.
const SIZE = 440, GRID = 220;
const badgeBelow = pin => pin.v < 28 - SIZE/2;
const SEA = [89, 165, 184], BEACH = [249, 229, 173];
const LAND = [38, 30, 33], WATER = [13, 18, 16], SHORE = [112, 106, 110];
const BLIPS = 96, SWEEP = 0.25; // s a pulse takes to its range
const BLIP = [{ opacity: 1, offset: 0 }, { opacity: 1, offset: 0.5 }, { opacity: 0, offset: 1 }];
const ARROW = "M0-7 7 1H3V7H-3V1H-7Z", STAR = "M0-7 2-2 7-2 3 2 4 7 0 4-4 7-3 2-7-2-2-2Z";
const POWER = "M0-10 -7 2H-1L-2 10 7-3H1L4-10Z";
const CHECK = "M-9 0 -6-3 -2 1 6-7 9-4 -2 7Z";
// Bearings in the corner use the same stationary glyphs as the map.
export const ROUTE_SIGNS = { station: STAR, pad: ARROW, branch: POWER,
  lock: "M-7-1H-5V-4A5 5 0 0 1 5-4V-1H7V7H-7ZM-2-1H2V-4A2 2 0 0 0-2-4ZM-1 2V5H1V2Z" };
const PORTAL = "M0-10A7 10 0 1 1 0 10 7 10 0 1 1 0-10M0-7A4 7 0 1 0 0 7 4 7 0 1 0 0-7";
const RIM = 47; // % of the disc from its middle: what lies further sits there
// Held, the mouse drags it and the wheel zooms it (user 2026-12-19): up to
// ZOOM_MAX times, ZOOM_STEP a notch, about the disc's middle; never past the
// field's edge. The marks keep their size.
const ZOOM_MAX = 4, ZOOM_STEP = 1.25;
const seatOf = actor => Number(actor.eventActor.split(":")[1] ?? 0);
const DIRECTIONS = ["북", "북동", "동", "남동", "남", "남서", "서", "북서"];
const LABEL_OFFSETS = [[0,0],[0,25],[25,0],[0,-25],[-25,0],[25,25],[-25,25],[25,-25],[-25,-25]];
// Fixed north pin. The blue point is the tail, the second needle at the
// player's feet on the sheet turns with the camera.
const COMPASS = `<svg class="chart-compass" viewBox="-26 -29 52 55" aria-hidden="true">
  <circle cy="-22" r="5"/><circle r="22"/><circle class="compass-face" r="18"/>
  <path d="M-20 0H20M-12-12 12 12M-12 12 12-12" stroke-width="1"/>
  <path d="M0-21 6 0 0 21-6 0Z"/><path class="north" d="M0-21 6 0-6 0Z"/>
  <circle r="3"/></svg>`;
const POINTER = `<svg class="chart-sight" viewBox="-50 -50 100 50" aria-hidden="true">
  <path d="M-35-35A50 50 0 0 1 35-35L0 0Z"/></svg>
  <svg class="chart-direction" viewBox="-18 -18 36 36" aria-hidden="true">
    <path d="M0-16 13 13 0 8-13 13Z"/><path d="M0-7 6 7 0 5-6 7Z"/></svg>`;

export class RoundMap {
  constructor(mode, exits, objective) {
    const { map } = mode;
    Object.assign(this, { mode, map });
    this.el = document.createElement("section");
    this.el.className = "field-map round-map";
    this.el.hidden = true;
    this.ground = document.createElement("canvas");
    this.area = rulesOf(map).missionArea;
    this.ground.width = this.ground.height = this.area ? SIZE : GRID;
    this.layer = this.el;
    this.span = rulesOf(map).minimap.span;
    if (this.area) {
      this.el.classList.add("round-map-field");
      this.el.innerHTML = `<header><strong>작전 지도</strong>
        <span class="chart-scale"></span><span class="chart-heading"></span>${COMPASS}<b>북</b></header>
        <div class="chart-paper"></div>
        <footer><span><i class="chart-echo"></i>적</span><span><i class="chart-post"></i>적 거점</span><span><i class="chart-supply"></i>탄약</span>
          <span><i class="chart-gate"></i>귀환</span>
          </footer><div class="chart-input"><span><kbd>Alt</kbd> + 클릭 &nbsp;위치 표시 · 해제</span>
          <span>휠 &nbsp;확대 / 축소</span><span><kbd>${actionKey("inventory")}</kbd> 닫기</span></div>`;
      this.layer = this.el.querySelector(".chart-paper");
      this.scale = this.el.querySelector(".chart-scale");
      this.heading = this.el.querySelector(".chart-heading");
      this.el.setAttribute("aria-label", "작전 지도");
    }
    this.zoom = 1;
    this.middle = { x: 0, z: 0 }; // m: what the disc's middle shows
    this.edge = []; // screen positions already occupied by off-chart objectives
    this.marks = []; // [el, x, z] that stay put: placed again as the view moves
    this.drawGround();
    this.layer.append(this.ground);
    if (!this.area) for (const [text, side] of [["북", "n"], ["동", "e"], ["남", "s"], ["서", "w"]]) this.add("b", side).textContent = text;
    for (const { x, z } of rulesOf(map).patrolWaves?.posts ?? []) {
      const site = this.add("i", "site");
      if (this.area) site.dataset.site = map.landmarks?.find(p => p.x === x && p.z === z)?.siteKind ?? "";
      this.mark(site, x, z);
    }
    this.supplies = (rulesOf(map).supplySites ?? []).map(site =>
      this.symbol(site, "supply", "M-8-5H8V6H-8ZM-6-8H6V-6H-6ZM-2-3H2V4H-2Z"));
    this.destinations = [objective, map.mission?.second?.objective].filter(Boolean);
    this.goals = this.destinations.map((point, index) => {
      if (!this.area) return this.symbol(point, "goal", STAR);
      const pin = this.add("span", "goal");
      pin.innerHTML = `<i class="flight-id" data-route="${index}">${index ? "B" : "A"}</i>`;
      this.mark(pin, point.x, point.z);
      return pin;
    });
    const branch = map.mission?.branch ?? map.mission?.second?.branch;
    if (branch) {
      this.branch = this.symbol(branch, "branch", POWER);
      this.branch.dataset.route = map.mission.branch ? 0 : 1;
      const warp=map.mission.warp ?? map.mission.second?.warp;
      if (warp) {
        this.warp=this.symbol(warp,"branch",PORTAL);
        this.warp.dataset.route=this.branch.dataset.route;
        setHidden(this.warp,true);
      }
    }
    this.exits = exits.map(exit => this.symbol(exit, "exit", this.area ? PORTAL : ARROW));
    if (this.area) {
      // Player order can be local-first. Numbers and colours are room seats.
      this.ownSeat = seatOf(mode.player);
      this.ownPin = {};
      this.pins = mode.players.map(actor => {
        const el = this.add("i","pin"), seat = seatOf(actor);
        el.innerHTML = `<b>${seat + 1}</b>`;
        el.style.setProperty("--seat",READY_MEDIA.colors[seat]);
        el.hidden = true;
        return { actor, el };
      });
      this.cursor = this.add("i","cursor");
      this.claim = (button,e) => {
        if (button === 0 && e?.altKey && !mode.paused) this.pin();
        return true;
      };
      this.party = mode.players.filter(actor => actor !== mode.player).map(actor => {
        const seat = seatOf(actor);
        const badge = this.add("i", "squad");
        const label = document.createElement("b");
        label.textContent = String(seat + 1);
        label.style.background = READY_MEDIA.colors[seat];
        badge.append(label);
        return { actor, seat, badge, label };
      }).sort((a,b) => a.seat - b.seat);
      this.radar = this.add("i", "radar");
      this.radar.innerHTML = "<i></i>";
      this.scan = this.radar.firstChild.animate([{ transform:"scale(0)", opacity:1 }, { transform:"scale(1)", opacity:0 }],
        { duration:SWEEP * 1000, easing:"linear" });
      this.scan.cancel();
    }
    // Let a sampled echo fade into the next sweep. Opening the sheet late
    // in a cycle used to show a completely empty chart for almost a second.
    const life = this.area ? rulesOf(map).minimap.radar.seconds * 1000 : 800;
    this.blips = Array.from({ length: BLIPS }, () => {
      const el = this.add("i", "blip"), animation = el.animate(BLIP, life);
      animation.cancel();
      return { el, animation };
    });
    this.near = [];
    this.contacts = 0;
    this.me = this.add("i", "me");
    if (this.area) {
      this.me.style.setProperty("--seat", READY_MEDIA.colors[this.ownSeat]);
      this.me.innerHTML = POINTER;
      this.look(0, 0);
    }
    document.body.append(this.el);
  }
  add(tag, name) {
    const el = document.createElement(tag);
    el.className = `round-map-${name}`;
    this.layer.append(el);
    return el;
  }
  symbol(point, name, path) {
    const el = this.add("span", name);
    const edge = this.area ? "" : '<path d="M0-16 14-8V8L0 16-14 8V-8Z"/>';
    el.innerHTML = `<svg viewBox="-12 -12 24 24" aria-hidden="true">${edge}<path class="sign" d="${path}"/></svg>`;
    if (!this.area) el.firstElementChild.setAttribute("viewBox", "-16 -18 32 36");
    this.mark(el, point.x, point.z);
    return el;
  }
  setComplete(done, locked) {
    this.el.classList.toggle("locked", locked);
    if (this.area) for (const exit of this.exits) exit.querySelector(".sign").setAttribute("d", locked ? ROUTE_SIGNS.lock : PORTAL);
    if (done || this.goals.length === 1) for (const goal of this.goals) this.setGoal(goal, done);
  }
  setGoal(goal, done, failed) {
    if (!goal || (failed === undefined && goal.classList.contains("failed"))) return;
    if (goal.classList.contains("complete") === done && goal.classList.contains("failed") === !!failed) return;
    goal.classList.toggle("failed", !!failed);
    goal.classList.toggle("complete", done);
    const sign = goal.querySelector(".sign");
    if (sign) sign.setAttribute("d", failed ? "M-8-5 -5-8 0-3 5-8 8-5 3 0 8 5 5 8 0 3 -5 8 -8 5 -3 0Z" :
      done ? CHECK : goal === this.branch ? POWER : STAR);
  }
  mark(el, x, z) {
    this.marks.push([el, x, z]);
    this.place(el, x, z);
  }
  // Where a point lies on the disc (% of its width), what is past it on its rim.
  place(el, x, z, turn = 0, pin) {
    const k = this.zoom / this.span * 100;
    let u = (x - this.middle.x) * k, v = (z - this.middle.z) * k;
    const far = this.area ? Math.max(Math.abs(u), Math.abs(v)) / 45 : Math.hypot(u, v) / RIM;
    if (this.area) el.classList.toggle("offsheet", far > 1);
    if (far > 1) {
      u /= far; v /= far;
      if (this.area && (el === this.me || el.tagName === "SPAN" && !el.classList.contains("round-map-supply"))) {
        // Keep the bearing even when two destinations meet the same edge.
        if (el === this.me) turn = Math.atan2(u,-v);
        else el.style.setProperty("--edge", Math.atan2(v, u) + "rad");
        const vertical = Math.abs(u) > Math.abs(v);
        const step = (vertical ? v : u) > 0 ? -9 : 9;
        for (let i = 0; i < this.edge.length; i += 2) {
          if (Math.abs(u - this.edge[i]) >= 8 || Math.abs(v - this.edge[i + 1]) >= 8) continue;
          if (vertical) v += step; else u += step;
          i = -2; // recheck this position against the preceding icons
        }
        if (el !== this.me) this.edge.push(u, v);
      }
    }
    u = u * SIZE / 100; v = v * SIZE / 100;
    if (pin) { pin.u = u; pin.v = v; }
    setStyle(el, "transform", `translate(${u}px,${v}px) translate(-50%,-50%) rotate(${turn}rad)`);
  }
  // Four riders can share a point, even far from the local player. The
  // dots stay at the sampled positions. Only their numbers fan out.
  placeParty() {
    for (let i = 0; i < this.party.length; i++) {
      const member = this.party[i], { actor, badge, label } = member;
      setHidden(badge, actor.dead || !!actor.extracted);
      if (badge.hidden) continue;
      const { x, z } = actor.root.position;
      this.place(badge, x, z, 0, member);
      for (const [dx, dz] of LABEL_OFFSETS) {
        const u = member.u + dx, v = member.v + dz;
        if (Math.max(Math.abs(u), Math.abs(v)) > SIZE / 2 - 12) continue;
        if (Math.abs(u - this.ownPin.u) < 23 && Math.abs(v - this.ownPin.v) < 23) continue;
        let blocked = false;
        for (let k = 0; k < i; k++) {
          const other = this.party[k];
          if (!other.badge.hidden && Math.abs(u - other.left) < 22 && Math.abs(v - other.top) < 22) blocked = true;
        }
        if (blocked) continue;
        member.left = u; member.top = v;
        if (member.dx !== dx || member.dz !== dz) {
          member.dx = dx; member.dz = dz;
          setStyle(label, "transform", `translate(${dx}px,${dz}px)`);
        }
        break;
      }
    }
  }
  drawGround() {
    const { map, span } = this;
    // Sample the relief once. Draw the chart ink at twice that resolution
    // for close zooms without more terrain queries.
    const n = this.ground.width, metres = span / n;
    const area = this.area;
    const relief = area ? document.createElement("canvas") : this.ground;
    if (area) relief.width = relief.height = n;
    let ctx = relief.getContext("2d");
    const image = ctx.createImageData(n, n), land = new Uint8Array(n * n);
    const height = area && new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = (i + .5 - n / 2) * metres, z = (j + .5 - n / 2) * metres, k = j * n + i;
      if (Math.abs(x) > map.width / 2 || Math.abs(z) > map.depth / 2 || map.waterAt?.(x, z)) continue;
      if (area) height[k] = map.height(x, z);
      land[k] = 1;
    }
    for (let k = 0; k < land.length; k++) {
      const shore = land[k] && !(land[k - 1] && land[k + 1] && land[k - n] && land[k + n]);
      if (height && land[k] && !shore) {
        const dx = (height[k + 1] - height[k - 1]) / (2 * metres);
        const dz = (height[k + n] - height[k - n]) / (2 * metres);
        const band = Math.floor(height[k] / 4);
        const contour = Math.floor(height[k - 1] / 4) !== band || Math.floor(height[k - n] / 4) !== band;
        const slope = dx * dx + dz * dz, steep = slope > .78;
        const light = Math.max(-47, Math.min(42, (dx * 30 + dz * 28) / Math.sqrt(1 + slope)));
        const tone = Math.max(-5, Math.min(6, band));
        const shade = light - (contour ? 18 : 0);
        image.data[k * 4] = (steep ? 149 : 179 + tone * 12) + shade;
        image.data[k * 4 + 1] = (steep ? 148 : 207 + tone * 4) + shade;
        image.data[k * 4 + 2] = (steep ? 128 : 151 - tone * 3) + shade;
      } else if (area) image.data.set(shore ? BEACH : SEA, k * 4);
      else image.data.set(shore ? SHORE : land[k] ? LAND : WATER, k * 4);
      image.data[k * 4 + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    if (!area) return;
    this.ground.width = this.ground.height = n * 2;
    ctx = this.ground.getContext("2d");
    ctx.save();
    ctx.scale(2, 2);
    ctx.drawImage(relief, 0, 0);
    ctx.translate(n / 2, n / 2);
    ctx.scale(1 / metres, 1 / metres);
    // Tree groups, rocks and the actual defences, not generated decoration.
    for (const p of map.colliders) {
      const { x, z, w, d, kind } = p;
      if (kind === "tree") {
        const r = 3 + Math.min(2, w);
        ctx.fillStyle = "#275c5380";
        ctx.beginPath(); ctx.arc(x + .7, z + 1.4, r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#538c61";
        ctx.beginPath(); ctx.arc(x, z, r, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = "#89b26c";
        ctx.beginPath(); ctx.arc(x - .9, z - 1.1, r * .69, 0, Math.PI * 2); ctx.fill();
      } else if (kind === "wall" || kind === "fence" || kind === "rock") {
        ctx.save();
        ctx.translate(x, z);
        ctx.rotate(-p.angle || 0);
        ctx.fillStyle = kind === "rock" ? "#82756392" : kind === "wall" ? "#505765" : "#6f6a53";
        ctx.fillRect(-w / 2, -d / 2, Math.max(w, 1.6), Math.max(d, 1.6));
        ctx.restore();
      }
    }
    ctx.strokeStyle = "#25355026";
    ctx.lineWidth = metres;
    ctx.beginPath();
    for (let u = 0; u < span / 2; u += 100) for (const t of u ? [-u, u] : [0]) {
      ctx.moveTo(t, -span / 2); ctx.lineTo(t, span / 2);
      ctx.moveTo(-span / 2, t); ctx.lineTo(span / 2, t);
    }
    ctx.stroke();
    const { mission } = map;
    const site = mission?.branch ? mission : mission?.second;
    if (site?.branch) {
      ctx.strokeStyle = "#253550b3"; ctx.setLineDash([5, 4]); ctx.lineWidth = 1.7 * metres;
      ctx.beginPath();
      ctx.moveTo(site.objective.x, site.objective.z);
      ctx.lineTo(site.branch.x, site.branch.z);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.rect(-span / 2, -span / 2, span, span);
    ctx.moveTo(area.x + area.radius, area.z);
    ctx.arc(area.x, area.z, area.radius, 0, Math.PI * 2);
    ctx.fillStyle = "#25355085"; ctx.fill("evenodd");
    ctx.clip("evenodd");
    ctx.beginPath();
    for (let u = -span; u < span; u += metres * 9) {
      ctx.moveTo(u - span / 2, -span / 2); ctx.lineTo(u + span / 2, span / 2);
    }
    ctx.lineWidth = metres; ctx.strokeStyle = "#fdf8e94d"; ctx.setLineDash([]); ctx.stroke();
    ctx.beginPath();
    ctx.arc(area.x, area.z, area.radius, 0, Math.PI * 2);
    ctx.lineWidth = 4 * metres; ctx.setLineDash([7, 5]); ctx.strokeStyle = "#ffde87"; ctx.stroke();
    ctx.restore();
  }
  update(clock, p) {
    if (this.area) {
      this.position = p;
      for (const pin of this.pins) {
        const { actor, el } = pin;
        setHidden(el, actor.pinX == null || !!actor.extracted || !!actor.disconnected);
        if (!el.hidden) {
          this.place(el, actor.pinX, actor.pinZ, 0, pin);
          el.classList.toggle("below", badgeBelow(pin));
        }
      }
      const input = this.mode.input, mouse = input.pointer;
      if (!input.locked && mouse?.inWindow && !this.mode.paused) {
        const rect = this.layer.getBoundingClientRect();
        this.move((mouse.x-rect.left)*SIZE/rect.width-SIZE/2, (mouse.y-rect.top)*SIZE/rect.height-SIZE/2);
      }
    }
    if (this.stockMask !== p.stockMask) {
      this.stockMask = p.stockMask;
      this.supplies.forEach((mark, index) => { mark.hidden = !(p.stockMask & (1 << index)); });
    }
    // The TPS camera looks north at zero. A body's zero faces south.
    const look = this.area && this.mode.aimFollowCamera;
    const heading = look ? -look.yaw : Math.PI - this.mode.player.root.rotation.y;
    this.place(this.me, p.x, p.z, heading, this.ownPin);
    if (this.area) {
      this.placeParty();
      // Keep both A/B and the player legible right on top of a worksite.
      // Flip the label to the far side, keeping its tip on the coordinate.
      const k = SIZE * this.zoom / this.span;
      for (let i = 0; i < this.destinations.length; i++) {
        const goal = this.destinations[i];
        const v = (goal.z - this.middle.z) * k;
        const below = v < -SIZE / 2 + 50 || v < SIZE / 2 - 50 && p.z < goal.z && groundDistance(p, goal) * k < 62;
        this.goals[i].classList.toggle("below", below);
      }
      const degrees = (Math.round(heading * 180 / Math.PI) % 360 + 360) % 360;
      if (this.degrees !== degrees) {
        this.degrees = degrees;
        setText(this.heading, `시선  ${DIRECTIONS[Math.round(degrees / 45) % 8]} ${degrees}°`);
      }
      const camera = this.mode.render.camera;
      if (camera?.isPerspectiveCamera)
        setStyle(this.me.firstChild, "transform", `scaleX(${Math.tan(camera.fov * Math.PI / 360) * camera.aspect / camera.zoom})`);
      this.place(this.radar, p.x, p.z);
    }
    const { seconds } = rulesOf(this.map).minimap.radar, pulse = Math.floor(clock / seconds);
    if (pulse === this.pulse) return;
    this.pulse = pulse;
    this.sweep(p, clock - pulse * seconds);
  }
  // age: s since the pulse went out (the map opened between two).
  sweep(p, age) {
    const { range } = rulesOf(this.map).minimap.radar, { near, blips } = this;
    if (this.scan && age < SWEEP) {
      this.scan.cancel();
      this.scan.play();
      this.scan.currentTime = age * 1000;
    }
    near.length = 0;
    for (const enemy of this.mode.ai.enemies) {
      const at = enemy.root.position, distance = groundDistance(p, at);
      if (enemy.alive && distance <= range) near.push({ at, distance });
    }
    near.sort((a, b) => a.distance - b.distance);
    if (this.area) for (let i = near.length; i < this.contacts; i++) blips[i].animation.cancel();
    this.contacts = Math.min(near.length, blips.length);
    for (let i = 0; i < this.contacts; i++) {
      const blip = blips[i], { el, animation } = blip, { at, distance } = near[i];
      blip.at ||= { x: 0, z: 0 };
      blip.at.x = at.x; blip.at.z = at.z;
      this.place(el, at.x, at.z);
      animation.cancel();
      animation.effect.updateTiming({ delay: distance / range * SWEEP * 1000 });
      animation.play();
      animation.currentTime = age * 1000;
    }
  }
  // x, y: the mouse's counts (a count about a screen pixel), the map following it.
  move(x, y) {
    const edge = v => Math.min(SIZE/2-7, Math.max(7-SIZE/2,v));
    this.u = edge(x); this.v = edge(y);
    setStyle(this.cursor,"transform",`translate(${this.u}px,${this.v}px) translate(-50%,-50%)`);
  }
  pin() {
    const m = this.span / (SIZE * this.zoom), actor = this.mode.player;
    const x = this.middle.x + this.u * m, z = this.middle.z + this.v * m;
    // Edge labels move inwards. Both the original map point and the
    // displayed flag must still toggle the sender's pin.
    const pin = this.pins.find(mark => mark.actor === actor);
    const dx = this.u - pin.u, dy = (this.v - pin.v) * (badgeBelow(pin) ? -1 : 1);
    const clear = actor.pinX != null && (Math.hypot(actor.pinX-x, actor.pinZ-z) <= 16*m ||
      Math.hypot(dx, dy) <= 16 || (Math.abs(dx) <= 12 && dy >= -28 && dy <= -4));
    this.mode.sendRuleCommand("player.ping",clear ? null : x,clear ? null : z);
  }
  drag(x, y) {
    if (!this.area || this.el.hidden) return;
    const u = this.u + x / this.factor, v = this.v + y / this.factor;
    this.move(u,v);
    if (this.zoom > 1 && (u !== this.u || v !== this.v)) {
      const m = this.span / SIZE / this.zoom;
      this.look(this.middle.x + (u-this.u)*m, this.middle.z + (v-this.v)*m);
    }
  }
  zoomBy(delta) {
    if (this.el.hidden || !delta) return;
    const prev = this.zoom;
    this.zoom = Math.min(ZOOM_MAX, Math.max(1, prev * ZOOM_STEP ** (delta > 0 ? -1 : 1)));
    const change = this.span / SIZE * (1/prev - 1/this.zoom);
    this.look(this.middle.x + (this.u || 0)*change, this.middle.z + (this.v || 0)*change);
  }
  look(x, z) {
    const half = this.span / 2 * (1 - 1 / this.zoom);
    this.middle.x = Math.min(half, Math.max(-half, x));
    this.middle.z = Math.min(half, Math.max(-half, z));
    const k = SIZE / this.span * this.zoom;
    if (this.scale) {
      const units = this.zoom >= 3 ? 25 : this.zoom >= 1.6 ? 50 : 100;
      setText(this.scale, units + " m");
      setStyle(this.scale, "width", units * k + "px");
      setStyle(this.radar, "width", 2 * rulesOf(this.map).minimap.radar.range * k + "px");
    }
    this.ground.style.transform = `translate(${-this.middle.x * k}px,${-this.middle.z * k}px) scale(${this.zoom})`;
    this.edge.length = 0;
    for (const [el, x, z] of this.marks) this.place(el, x, z);
    for (const blip of this.blips) if (blip.at) this.place(blip.el, blip.at.x, blip.at.z);
  }
  // Keep the drag conversion and the chart at the same scale on resize.
  fit(top = this.top ?? 0) {
    if (!this.area) return;
    this.top = top;
    this.factor = Math.min(uiScale(), innerHeight / 610, innerWidth / 1020, (innerHeight - top) / 590);
    this.el.style.zoom = String(this.factor);
  }
  show(open) {
    if (open === !this.el.hidden) return;
    const input = this.mode.input;
    if (this.area) {
      if (open) this.oldClaim = input.claim;
      input.chart = open;
      input.claim = open ? this.claim : this.oldClaim;
    }
    if (open) {
      this.pulse = null;
      if (this.area) {
        this.move(0,0);
        this.fit();
        if (this.zoom !== 1) {
          const at = this.mode.player.root.position;
          this.look(at.x, at.z);
        }
      }
    }
    else {
      for (const { animation } of this.blips) animation.cancel();
      this.scan?.cancel();
    }
    this.el.hidden = !open;
  }
  dispose() { this.show(false); this.el.remove(); }
}
