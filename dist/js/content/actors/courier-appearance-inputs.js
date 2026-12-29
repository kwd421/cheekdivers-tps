export function courierAppearanceInputs(options) {
  const {
    plumage = "#e7e5ce", beak = "#d69846", helmet = true, vest = true,
    backpack = true, gearColor = "#3c6261", optimize = false, diagnostics = false,
    mergeVisuals = true,
  } = options;
  return { plumage, beak, helmet, vest, backpack, gearColor, optimize, diagnostics,
    mergeVisuals };
}
