// All dimensions, values and weights are fictional game rules.
export const item = (name, size, weight, price, category, description, extra = {}) =>
  Object.freeze({
    name,
    size,
    weight,
    price,
    category,
    description,
    stack: 1,
    rarity: "common",
    ...extra,
  });
