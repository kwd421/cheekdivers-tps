export function boxProfile(w, h, d, round) {
  return { key: [w, h, d, round].join(","),
    radius: Math.min(round, w / 5, h / 5, d / 5),
    narrow: [w, h, d].sort((a, b) => a - b)[1] < .2 };
}
