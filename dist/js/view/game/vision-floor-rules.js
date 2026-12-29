export function sampleVisionFloor(values, size, width, depth, floorHeight) {
    const n = size;
    for (let z = 0; z < n; z++)
      for (let x = 0; x < n; x++)
        values[z * n + x] = floorHeight(
          ((x + 0.5) / n - 0.5) * width,
          ((z + 0.5) / n - 0.5) * depth,
        );
}

export function visionFloorChanged(state, surfaces) {
  return (
      state.length !== surfaces.length ||
      surfaces.some(
        (surface, i) =>
          (!surface.enabled || Boolean(surface.enabled())) !==
          state[i],
      )
  );
}
