import { config as defaultConfig, loadConfig } from "./config.mjs";
import { DriverBot } from "./driver-bot.mjs";
import { HttpClient } from "./http.mjs";
import { Metrics } from "./metrics.mjs";
import { RiderBot } from "./rider-bot.mjs";
import { loadState, seedIdentities } from "./seed.mjs";

let stopping = false;
process.once("SIGINT", () => {
  stopping = true;
});
process.once("SIGTERM", () => {
  stopping = true;
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function main() {
  const config = loadConfig(process.env);
  const metrics = new Metrics();
  const client = new HttpClient({
    baseUrl: config.apiUrl,
    timeoutMs: config.requestTimeoutMs,
    metrics,
  });

  metrics.event("run.config", {
    apiUrl: config.apiUrl,
    wsUrl: config.wsUrl,
    drivers: config.drivers,
    riders: config.riders,
    durationSeconds: config.durationSeconds,
    locationIntervalMs: config.locationIntervalMs,
    rideIntervalMs: config.rideIntervalMs,
    area: config.area,
  });

  console.log(`Checking API at ${config.apiUrl} …`);
  await client.request("GET", "/", { metric: "health.check", label: "health" });

  let state;
  if (config.skipSeed) {
    console.log("Loading existing identities …");
    state = await loadState(config);
  } else {
    console.log(`Seeding ${config.drivers} drivers and ${config.riders} riders …`);
    state = await seedIdentities(config, client, metrics);
  }

  if (config.seedOnly) {
    const saved = await metrics.save(config.resultsDir, "seed");
    console.log(`Seed complete: ${saved.jsonPath}`);
    return;
  }

  const bots = [
    ...state.drivers.map(
      (identity) => new DriverBot({ config, client, metrics, identity }),
    ),
    ...state.riders.map(
      (identity) => new RiderBot({ config, client, metrics, identity }),
    ),
  ];

  console.log(
    `Starting ${bots.length} bots for ${config.durationSeconds}s (Ctrl-C to stop early) …`,
  );
  await Promise.all(bots.map((bot) => bot.start()));

  const deadline = Date.now() + config.durationSeconds * 1000;
  let nextProgress = Date.now() + 10_000;

  while (Date.now() < deadline && !stopping) {
    if (Date.now() >= nextProgress) {
      const summary = metrics.summary();
      console.log(
        `  ${Math.round(summary.durationSeconds)}s · ` +
          `location ok ${summary.counters["location.update.success"] ?? 0} · ` +
          `rides ${summary.counters["ride.requested"] ?? 0} · ` +
          `completed ${summary.counters["ride.completed"] ?? 0}`,
      );
      nextProgress = Date.now() + 10_000;
    }
    await sleep(500);
  }

  console.log("Stopping bots …");
  await Promise.all(bots.map((bot) => bot.stop()));

  const saved = await metrics.save(config.resultsDir);
  console.log("\nLoad test complete");
  console.log(`  JSON: ${saved.jsonPath}`);
  console.log(`  Markdown: ${saved.mdPath}`);
  console.log(`  Rides requested: ${saved.summary.counters["ride.requested"] ?? 0}`);
  console.log(`  Rides completed: ${saved.summary.counters["ride.completed"] ?? 0}`);
  console.log(
    `  Location p95: ${saved.summary.latencies["location.update"]?.p95 ?? 0} ms`,
  );
}

main().catch(async (error) => {
  console.error(error instanceof Error ? error.stack : error);
  const metrics = new Metrics();
  metrics.increment("run.failed");
  try {
    await metrics.save(defaultConfig.resultsDir, "failure");
  } catch {
    // Best effort: the original error is more important.
  }
  process.exitCode = 1;
});
