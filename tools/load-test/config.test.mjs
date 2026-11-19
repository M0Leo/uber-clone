import assert from "node:assert/strict";
import { test } from "node:test";

import { loadConfig } from "./config.mjs";

test("loadConfig applies defaults", () => {
  const config = loadConfig({});

  assert.equal(config.drivers, 50);
  assert.equal(config.riders, 20);
  assert.equal(config.durationSeconds, 600);
  assert.equal(config.locationIntervalMs, 1000);
  assert.equal(config.rideIntervalMs, 8000);
  assert.equal(config.apiUrl, "http://127.0.0.1:4000");
  assert.equal(config.wsUrl, "http://127.0.0.1:4000/realtime");
});

test("loadConfig reads and validates overrides", () => {
  const config = loadConfig({
    DRIVERS: "12",
    RIDERS: "4",
    DURATION_SECONDS: "30",
    LOCATION_INTERVAL_MS: "250",
    RIDE_INTERVAL_MS: "1000",
    API_URL: "http://127.0.0.1:4000/",
  });

  assert.equal(config.drivers, 12);
  assert.equal(config.riders, 4);
  assert.equal(config.durationSeconds, 30);
  assert.equal(config.locationIntervalMs, 250);
  assert.equal(config.rideIntervalMs, 1000);
  assert.equal(config.apiUrl, "http://127.0.0.1:4000");
  assert.equal(config.wsUrl, "http://127.0.0.1:4000/realtime");
});

test("loadConfig clamps invalid values to safe defaults", () => {
  const config = loadConfig({
    DRIVERS: "-5",
    RIDERS: "abc",
    LOCATION_INTERVAL_MS: "0",
    DURATION_SECONDS: "0",
  });

  assert.equal(config.drivers, 50);
  assert.equal(config.riders, 20);
  assert.equal(config.locationIntervalMs, 1000);
  assert.equal(config.durationSeconds, 600);
});

test("loadConfig parses AREA as a center and radius", () => {
  const config = loadConfig({ AREA: "30.0444,31.2357,2.5" });

  assert.deepEqual(config.area, {
    latitude: 30.0444,
    longitude: 31.2357,
    radiusKm: 2.5,
  });
  assert.deepEqual(config.pickup, {
    latitude: 30.0444,
    longitude: 31.2357,
    address: "Synthetic pickup",
  });
});

test("AREA keeps the derived dropoff inside the radius", () => {
  const config = loadConfig({ AREA: "30.0444,31.2357,2.5" });
  const latKm = (config.dropoff.latitude - config.area.latitude) * 111;
  const lngKm =
    (config.dropoff.longitude - config.area.longitude) *
    111 *
    Math.cos((config.area.latitude * Math.PI) / 180);

  assert.ok(Math.hypot(latKm, lngKm) <= 2.5);
});

test("loadConfig falls back to the default area when AREA is invalid", () => {
  const config = loadConfig({ AREA: "not-an-area" });

  assert.deepEqual(config.area, {
    latitude: 30.0444,
    longitude: 31.2357,
    radiusKm: 3,
  });
});
