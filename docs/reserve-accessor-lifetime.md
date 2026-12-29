# Player reserve accessor lifetime

## Ownership and release

`CombatSystem.syncEquipment()` temporarily installs a configurable,
non-enumerable `reserve` getter/setter on each equipped player weapon item.
The session keeps those item objects when they move to a bag, stash, or corpse;
the accessor closures capture their combat owner and can otherwise retain its
old raid graph after the item leaves combat or the raid ends.

Each combat weapon record now keeps the exact installed getter and setter
identities. `releaseWeaponReserve()` deletes `instance.reserve` only if both
functions still match that record. An absent property, numeric replacement,
or replacement with either different accessor is left alone. In particular,
an older combat owner's cleanup cannot delete a newer owner's binding on the
same item.

Release occurs immediately after `cancelReload()` when `syncEquipment()`
removes a record, including an attachment-signature rebuild. `dispose()` also
cancels each remaining record's runtime before releasing its binding, whether
the weapon is currently held, holstered, previously used, or has no runtime.
It no longer separately cancels the active runtime and then cancels it again
in that loop. No other references or resource ownership are changed.

## Ammunition and save behavior

While equipped, the accessor behavior is unchanged: reads count the current
weapon's compatible ammunition in `session.bag`; decreases consume that bag
ammunition with `smallestFirst: true` and flag `inventoryChanged` on success.
This temporary projection is deleted on release rather than copying the bag
count into the item or manufacturing a second reserve balance. Persistent
player weapon items created by `createItem()` have no independent reserve
field. Their loaded rounds, condition, ammo kind, parts, and the bag's stacks
are unchanged by release. Re-equipping installs a fresh live projection.

`WeaponRuntime.cancelReload()` only resets the reload flags, ammo-kind clock,
remaining time, and model pose; it does not read or spend reserve ammunition.
Finished reload seats retain their existing accounting, and cancellation
still occurs before detaching the accessor.

NPC reserve is a separate numeric field from `createWeaponInstance()` and is
not installed or released by this player equipment path. NPC reload and
corpse ammunition transfer behavior are unchanged.

The existing `TraversalMode.dispose()` order still disposes `RaidInventory`
before `CombatSystem`. `RaidInventory.dispose()` saves before releasing its
snapshot hook, so player runtime clocks and handling are captured while the
combat records and their accessors still exist. Combat cancellation and
accessor release happen afterward. Snapshot/save order and resume policies
are unchanged.

## Verification limits

Verification is limited to source review, JavaScript syntax checking, and
diff/whitespace checks. No tests, harnesses, simulations, builds, browser or
device runs, commits, or publication were performed for this change. Removing
the item-to-combat accessor reference is a source-level ownership correction;
it is not a measured heap reduction or a claim that every raid reference is
released.
