import { stopHandKick } from "../../engine/render/actors/clip-layer.js";
import { spawnReserves } from "../../rules/ai/patrol-waves.js";
import { EffectPool } from "../../engine/render/effect-batch.js";
import { ARCHETYPES } from "../../content/ai/archetypes.js";
import { encounterRoutes, enemyWeaponKind, mapEnemyProfile } from "../../rules/ai/archetypes.js";
import { rulesOf } from "../../content/games/rules-of.js";

// Resource loading and model pool allocation use exactly the same list.
// No roll here: include the maximum composition of every possible drop,
// plus the reserve for the opposite crossing.
function visitSpawnReserves(map, add) {
  const waves = rulesOf(map).patrolWaves;
  for (const [members,slots] of spawnReserves(waves,1)) {
    for (const { role, weapon, profile } of members)
      add(role, { ...profile, ...(weapon && { weapon }) }, slots);
  }
}

// Preload exactly the placed guards and every possible future squad.
const rosters = new WeakMap();
export function fieldAppearances(map) {
  return fieldRoster(map)?.looks ?? null;
}
export function fieldRoster(map) {
  if (!rulesOf(map).patrolWaves) return null;
  if (rosters.has(map)) return rosters.get(map);
  const looks = new Set(), weapons = new Set(), weaponLooks = new Set();
  const include = (role, profile) => {
    const unit = { ...ARCHETYPES[role], ...mapEnemyProfile(map, role, profile) };
    looks.add(unit.appearance);
    const weapon = enemyWeaponKind(unit, { role });
    if (weapon) weapons.add(weapon);
    if (weapon && unit.weaponLook) weaponLooks.add(unit.weaponLook);
  };
  for (const route of encounterRoutes(map)) include(route.role, route.profile);
  visitSpawnReserves(map, include);
  const roster = { looks, weapons, weaponLooks };
  rosters.set(map, roster);
  return roster;
}

// Raid-owned display objects. Simulation actors, equipment and routes still
// get independent identities every time a wave sends someone out.
export class SpawnModelPool {
  constructor(makeView, decorate, fireView, prepareActor, createCue) {
    Object.assign(this, { makeView, decorate, fireView, prepareActor, createCue });
    this.view = makeView();
    this.variants = new Map();
    this.capacity = 0;
  }

  match(route, profile, index) {
    const choices = this.variants.get(route.role);
    if (!choices) return null;
    const appearance = this.view.appearance(profile), weapon = enemyWeaponKind(profile, route),
      skin = appearance.spawnPoolKey?.(weapon, index);
    for (const variant of choices) {
      const p = variant.profile;
      if (variant.skin === skin && variant.weapon === weapon && p.weaponLook === profile.weaponLook && p.appearance === profile.appearance &&
          p.tactic === profile.tactic && p.name === profile.name && !!p.named === !!profile.named &&
          !!p.bare === !!profile.bare && !!p.dpsReset === !!profile.dpsReset &&
          !!p.inert === !!profile.inert && !!p.wakeOnHit === !!profile.wakeOnHit &&
          (p.vestKind ?? null) === (profile.vestKind ?? null) && (p.helmetKind ?? null) === (profile.helmetKind ?? null))
        return variant;
    }
    return null;
  }

  plan(route, profile, count, index) {
    const appearance = this.view.appearance(profile), skin = appearance.spawnPoolKey?.(enemyWeaponKind(profile, route), index);
    let variant = this.match(route, profile, index);
    if (!variant) {
      const weapon = enemyWeaponKind(profile, route);
      variant = { route, profile, index, skin, weapon, count: 0, pool: null };
      if (!this.variants.has(route.role)) this.variants.set(route.role, []);
      this.variants.get(route.role).push(variant);
    }
    variant.count += count;
    this.capacity += count;
  }

  prepare(ai) {
    const { map } = ai, roots = [];
    const add = (role, profile, count) => {
      const route = { id: `warm-${role}`, role, profile };
      const resolved = { ...ARCHETYPES[role], ...mapEnemyProfile(map, role, profile),
        ...(rulesOf(map).enemyArmor === false && { vestKind: null, helmetKind: null }) };
      // Appearance selection tied to spawn order needs its own finite variants.
      const appearance = this.view.appearance(resolved);
      const seen = new Set(), weapon = enemyWeaponKind(resolved, route);
      for (let index = 0; index < (appearance.spawnPoolVariants ?? 1); index++) {
        const skin = appearance.spawnPoolKey?.(weapon, index);
        if (seen.has(skin)) continue;
        seen.add(skin);
        this.plan(route, resolved, count, index);
      }
    };
    visitSpawnReserves(map, add);

    for (const choices of this.variants.values()) for (const variant of choices) {
      const { route, profile, weapon, index } = variant;
      variant.pool = new EffectPool(() => {
        const enemy = { route, profile, motion: {}, gear: {
          vest: profile.vestKind && { kind: profile.vestKind },
          helmet: profile.helmetKind && { kind: profile.helmetKind },
        } };
        const view = this.makeView();
        view.create(enemy, index, false);
        view.equipment(enemy);
        view.labels(enemy);
        this.decorate(enemy.root);
        const visual = profile.inert && !profile.wakeOnHit
          ? null : this.fireView.create(enemy, weapon, profile.tactic === "charge");
        if (visual && route.role === "marksman") this.fireView.warning({ enemy, visual });
        this.prepareActor(enemy.root);
        roots.push(enemy.root);
        return { variant, view, model: enemy.model, nameLabel: enemy.nameLabel, totalLabel: enemy.totalLabel,
          cue: this.createCue(), visual, magazine: visual?.model?.magazine.position.clone() };
      }, variant.count, { fixed: true });
    }
    return roots;
  }

  available(route, profile, index) {
    return this.match(route, profile, index)?.pool.free.length;
  }

  acquire(enemy, index) {
    const entry = this.match(enemy.route, enemy.profile, index)?.pool.take();
    if (!entry) return null;
    const { nameLabel, totalLabel, visual, magazine } = entry;
    if (nameLabel) nameLabel.visible = true;
    if (totalLabel) {
      totalLabel.visible = true;
      nameLabel.userData.setText("DPS 0.0");
      totalLabel.userData.setText("누적 0.0");
    }
    if (visual) {
      for (const flash of visual.flashes) flash.show(Infinity);
      if (visual.warning) { visual.warning.enemy = enemy; visual.warning.hide(); }
      const weapon = visual.model;
      if (weapon) {
        weapon.slide.position.z = weapon.pump.position.z = 0;
        weapon.magazine.position.copy(magazine);
        weapon.reloadPose.active = false;
        stopHandKick(weapon);
        weapon.root.visible = true;
      }
    }
    enemy.nameLabel = nameLabel;
    enemy.totalLabel = totalLabel;
    return entry;
  }
  release(entry) {
    const { model, variant } = entry;
    model.root.visible = false;
    model.root.removeFromParent();
    model.hitPose = null;
    model.transform = null;
    entry.view.pooled = null;
    entry.visual?.warning?.hide();
    variant.pool.release(entry);
  }
  disposeEntry({ model, nameLabel, totalLabel, visual, cue }) {
    nameLabel?.userData.dispose();
    totalLabel?.userData.dispose();
    cue.remove();
    visual?.warning?.dispose();
    if (visual?.model) for (const flash of visual.flashes) flash.dispose();
    model.dispose();
  }
  dispose() {
    for (const choices of this.variants.values()) for (const variant of choices)
      for (const entry of variant.pool?.free ?? []) this.disposeEntry(entry);
    this.variants.clear();
  }
}
