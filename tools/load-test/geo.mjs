/** Deterministic positions around the configured pickup point. */
export function positionFor(index, config, driftMs = 0) {
  const radiusKm = 0.2 + (index % 12) * 0.08;
  const angle = index * 0.7 + driftMs / 12_000;
  const latRadius = radiusKm / 111;
  const lngRadius = radiusKm / (111 * Math.cos((config.pickup.latitude * Math.PI) / 180));

  return {
    latitude:
      config.pickup.latitude + Math.sin(angle) * latRadius,
    longitude:
      config.pickup.longitude + Math.cos(angle) * lngRadius,
  };
}
