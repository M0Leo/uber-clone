/** Deterministic positions inside the configured area. */
export function positionFor(index, config, driftMs = 0) {
  const center = config.area ?? config.pickup;
  const areaRadiusKm = config.area?.radiusKm ?? 1;

  const spreadKm = Math.min(0.03 + (index % 12) * 0.01, areaRadiusKm);

  // Slow diagonal movement
  const progress = driftMs / 60_000;
  const offset = Math.sin(1 + index) * spreadKm;

  const latRadius = offset / 111;
  const lngRadius =
    offset / (111 * Math.cos((center.latitude * Math.PI) / 180));

  return {
    latitude: center.latitude + latRadius,
    longitude: center.longitude + lngRadius,
  };
}
