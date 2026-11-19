/** Deterministic positions inside the configured area. */
export function positionFor(index, config, driftMs = 0) {
  const center = config.area ?? config.pickup;
  const areaRadiusKm = config.area?.radiusKm ?? 1;
  const spreadKm = Math.min(0.2 + (index % 12) * 0.08, areaRadiusKm);
  const angle = index * 0.7 + driftMs / 12_000;
  const latRadius = spreadKm / 111;
  const lngRadius =
    spreadKm / (111 * Math.cos((center.latitude * Math.PI) / 180));

  return {
    latitude: center.latitude + Math.sin(angle) * latRadius,
    longitude: center.longitude + Math.cos(angle) * lngRadius,
  };
}
