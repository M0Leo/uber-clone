import assert from "node:assert/strict";
import { test } from "node:test";

import { positionFor } from "./geo.mjs";

function distanceKm(a, b) {
  const latKm = (a.latitude - b.latitude) * 111;
  const lngKm =
    (a.longitude - b.longitude) *
    111 *
    Math.cos((b.latitude * Math.PI) / 180);
  return Math.hypot(latKm, lngKm);
}

test("positionFor keeps drivers inside a small configured area", () => {
  const config = {
    pickup: { latitude: 30, longitude: 31 },
    area: { latitude: 30, longitude: 31, radiusKm: 0.5 },
  };

  for (let index = 0; index < 50; index += 1) {
    for (const driftMs of [0, 15_000, 60_000]) {
      const position = positionFor(index, config, driftMs);
      assert.ok(
        distanceKm(position, config.area) <= 0.5 + 1e-6,
        `driver ${index} at ${driftMs}ms left the area`,
      );
    }
  }
});
