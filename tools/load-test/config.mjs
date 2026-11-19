const DEFAULT_PICKUP = {
  latitude: 30.0444,
  longitude: 31.2357,
  address: "Tahrir Square, Cairo",
};

const DEFAULT_DROPOFF = {
  latitude: 30.0626,
  longitude: 31.2497,
  address: "Cairo University, Giza",
};

function positiveInt(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : fallback;
}

function trimUrl(value) {
  return String(value ?? "").replace(/\/+$/, "");
}

function boolean(value, fallback = false) {
  if (value === undefined || value === "") return fallback;
  return ["1", "true", "yes", "on"].includes(String(value).toLowerCase());
}

/** Socket.IO gateway uses a namespace, not the root namespace. */
export function realtimeUrl(value) {
  const url = new URL(trimUrl(value));
  if (url.pathname === "/" || url.pathname === "") {
    url.pathname = "/realtime";
  }
  return url.toString().replace(/\/$/, "");
}

/**
 * Environment-driven configuration for the synthetic load harness.
 * Every value is optional so the harness can be run with no setup beyond a
 * local API/Redis/Postgres instance.
 */
export function loadConfig(env = {}) {
  return {
    apiUrl: trimUrl(env.API_URL ?? "http://127.0.0.1:4000"),
    wsUrl: realtimeUrl(env.WS_URL ?? env.API_URL ?? "http://127.0.0.1:4000"),
    drivers: positiveInt(env.DRIVERS, 50),
    riders: positiveInt(env.RIDERS, 20),
    durationSeconds: positiveInt(env.DURATION_SECONDS, 600),
    locationIntervalMs: positiveInt(env.LOCATION_INTERVAL_MS, 1000),
    rideIntervalMs: positiveInt(env.RIDE_INTERVAL_MS, 8000),
    requestTimeoutMs: positiveInt(env.REQUEST_TIMEOUT_MS, 10000),
    emailPrefix: env.EMAIL_PREFIX ?? "loadtest+",
    password: env.PASSWORD ?? "LoadTest123!",
    resultsDir: env.RESULTS_DIR ?? "tools/load-test/results",
    seedOnly: boolean(env.SEED_ONLY),
    skipSeed: boolean(env.SKIP_SEED),
    offerJitterMs: positiveInt(env.OFFER_JITTER_MS, 250),
    pickup: DEFAULT_PICKUP,
    dropoff: DEFAULT_DROPOFF,
  };
}

export const config = loadConfig(process.env);
