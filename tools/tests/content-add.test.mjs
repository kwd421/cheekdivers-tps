import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const test = process.argv[2];
// Weapon tables evaluate in import order, so ammunition's inheritance check sees bad weapons first.
const EXPECTED = {
  "item-collision": "Content add collision: items.scrap",
  "enemy-collision": "Content add collision: enemies.scav",
  "weapon-collision": "Invalid inherited weapon: pistol",
  "missing-rules": "Missing weapon rules: newGun",
  "missing-item": "Invalid weapon base/item: newGun",
  "invalid-base": "Invalid inherited weapon: newGun",
};
const names = ["valid", "item-collision", "enemy-collision", "weapon-collision",
  "missing-rules", "missing-item", "invalid-base", "reserved-base"];
if (!test) {
  for (const name of names) {
    const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), name], { encoding: "utf8" });
    assert.equal(child.status, 0, name + ": " + child.stderr);
  }
  console.log(`content-add ok: ${names.length} isolated cases`);
} else {
  const { selectPack } = await import("../../dist/js/content/pack-selection.js");
  if (test.startsWith("reserved-")) {
    assert.throws(() => selectPack("proof", { [test.slice(9)]: {} }), /Reserved/);
  } else {
    const { item } = await import("../../dist/js/content/inventory/item-def.js");
    const def = item("example", [1, 1], 1, 1, "weapon", "example");
    const add = { items: { newGun: def }, weapons: { newGun: { base: "pistol", damage: 19, cycle: .3 } },
      enemies: { newRole: { health: 51, weapon: "newGun" } } };
    if (test === "item-collision") add.items.scrap = { ...def, category: "material" };
    if (test === "enemy-collision") add.enemies.scav = {};
    if (test === "weapon-collision") add.weapons.pistol = { base: "pistol" };
    if (test === "missing-rules") delete add.weapons.newGun;
    if (test === "missing-item") delete add.items.newGun;
    if (test === "invalid-base") add.weapons.newGun.base = "absent";
    selectPack("proof", { proof: { add, items: { newGun: { name: "override" } }, weapons: { pistol: { cycle: .4 } } } });
    // Failure cases check only table evaluation, never the valid-case assertions.
    const tables = async () => ({
      ...await import("../../dist/js/content/inventory/items.js"),
      ...await import("../../dist/js/rules/inventory/items.js"),
      ...await import("../../dist/js/content/ai/archetypes.js"),
      ...await import("../../dist/js/rules/simulation/weapon-rules.js"),
      ...await import("../../dist/js/rules/combat/ammunition.js"),
    });
    const load = async () => {
      const { ITEMS, ARCHETYPES, WEAPON_RULES, effectiveWeaponRules, BASE_AMMO, createItem } = await tables();
      assert.equal(Object.keys(ITEMS).at(-1), "newGun");
      assert.equal(Object.keys(ARCHETYPES).at(-1), "newRole");
      assert.equal(Object.keys(WEAPON_RULES).at(-1), "newGun");
      assert.equal(ITEMS.newGun.name, "override");
      assert.ok(Object.isFrozen(ITEMS) && Object.isFrozen(ITEMS.newGun));
      assert.ok(!Object.isFrozen(WEAPON_RULES) && !Object.isFrozen(ARCHETYPES));
      assert.equal(BASE_AMMO.newGun, BASE_AMMO.pistol);
      const rules = effectiveWeaponRules(createItem("newGun"));
      assert.equal(rules.damage, 19);
      assert.equal(rules.handling.basis, effectiveWeaponRules(createItem("pistol")).handling.basis);
      const reference = { fireRate: "reference" };
      assert.equal(effectiveWeaponRules(createItem("newGun"), reference).cycle, .3);
      assert.equal(effectiveWeaponRules(createItem("pistol"), reference).cycle, .4);
    };
    if (test === "valid") await load();
    else await assert.rejects(tables, { message: EXPECTED[test] });
  }
}
