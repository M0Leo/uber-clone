import assert from "node:assert/strict";
import { test } from "node:test";

import { Metrics, percentile } from "./metrics.mjs";

test("percentile interpolates sorted samples", () => {
  assert.equal(percentile([10, 20, 30, 40], 0.5), 25);
  assert.equal(percentile([10, 20, 30, 40], 0.95), 38.5);
  assert.equal(percentile([], 0.5), 0);
});

test("metrics summarize counters and latencies", () => {
  const metrics = new Metrics();
  metrics.increment("ride.completed", 3);
  metrics.recordLatency("http.latency", 10);
  metrics.recordLatency("http.latency", 20);
  metrics.recordLatency("http.latency", 30);

  const summary = metrics.summary();

  assert.equal(summary.counters["ride.completed"], 3);
  assert.equal(summary.latencies["http.latency"].count, 3);
  assert.equal(summary.latencies["http.latency"].p50, 20);
  assert.equal(summary.latencies["http.latency"].p95, 29);
});

test("metrics derive throughput from elapsed time", () => {
  const metrics = new Metrics({ startedAt: 1000, now: () => 6000 });
  metrics.increment("location.update");

  const summary = metrics.summary();

  assert.equal(summary.durationSeconds, 5);
  assert.equal(summary.rates["location.update"], 0.2);
});
