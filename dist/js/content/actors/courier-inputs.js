export function courierEquipment(options) {
  return {
    helmet:options.helmet === undefined ? true : options.helmet,
    vest:options.vest === undefined ? true : options.vest,
    backpack:options.backpack === undefined ? true : options.backpack,
  };
}
