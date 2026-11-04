import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import type { Place } from "../drivers/drivers.types";
import type { RouteResult } from "./rides.types";

const DEFAULT_BASE_URL = "https://router.project-osrm.org";
const DEFAULT_TIMEOUT_MS = 4000;
const DEFAULT_MIN_INTERVAL_MS = 1000;
const CACHE_TTL_MS = 10 * 60 * 1000;
const NEGATIVE_CACHE_TTL_MS = 60 * 1000;
const FAILURE_COOLDOWN_MS = 30 * 1000;
const MAX_CACHE_ENTRIES = 200;
const MAX_PENDING_ROUTES = 8;
const DEFAULT_USER_AGENT =
  "relay-uber-clone/1.0 (contact: support@relay.example)";

interface CacheEntry {
  expiresAt: number;
  route: RouteResult | null;
}

interface OsrmRoute {
  distance?: unknown;
  duration?: unknown;
  geometry?: {
    coordinates?: unknown;
  };
}

interface OsrmResponse {
  code?: unknown;
  routes?: unknown;
}

@Injectable()
export class RoutingService {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, Promise<RouteResult | null>>();
  private upstreamChain: Promise<void> = Promise.resolve();
  private pendingUpstream = 0;
  private lastUpstreamAt = 0;
  private unavailableUntil = 0;

  constructor(private readonly config: ConfigService) {}

  async route(pickup: Place, dropoff: Place): Promise<RouteResult | null> {
    const key = this.cacheKey(pickup, dropoff);
    const now = Date.now();
    const cached = this.cache.get(key);

    if (cached && cached.expiresAt > now) {
      return cached.route;
    }

    if (now < this.unavailableUntil) {
      return null;
    }

    const pending = this.inFlight.get(key);

    if (pending) {
      return pending.catch(() => null);
    }

    if (this.pendingUpstream >= MAX_PENDING_ROUTES) {
      return null;
    }

    const task = this.scheduleUpstream(() => this.fetchRoute(pickup, dropoff));

    this.inFlight.set(key, task);
    this.pendingUpstream += 1;

    const settle = () => {
      this.pendingUpstream -= 1;

      if (this.inFlight.get(key) === task) {
        this.inFlight.delete(key);
      }
    };

    task.then(settle, settle);

    try {
      const route = await task;

      this.cache.set(key, {
        expiresAt:
          Date.now() + (route ? CACHE_TTL_MS : NEGATIVE_CACHE_TTL_MS),
        route,
      });
      this.pruneCache();
      this.unavailableUntil = 0;

      return route;
    } catch {
      // Pricing falls back to the straight-line estimate while the routing
      // provider is unavailable, and retries after a short cooldown.
      this.unavailableUntil = Date.now() + FAILURE_COOLDOWN_MS;
      return null;
    }
  }

  private scheduleUpstream<T>(task: () => Promise<T>): Promise<T> {
    const run = this.upstreamChain.then(async () => {
      const wait = this.minIntervalMs - (Date.now() - this.lastUpstreamAt);

      if (wait > 0) {
        await new Promise((resolve) => setTimeout(resolve, wait));
      }

      this.lastUpstreamAt = Date.now();
      return task();
    });

    this.upstreamChain = run.then(
      () => undefined,
      () => undefined,
    );

    return run;
  }

  private async fetchRoute(
    pickup: Place,
    dropoff: Place,
  ): Promise<RouteResult | null> {
    const url = new URL(
      `route/v1/driving/${pickup.longitude},${pickup.latitude};${dropoff.longitude},${dropoff.latitude}`,
      this.baseUrl,
    );

    url.searchParams.set("overview", "full");
    url.searchParams.set("geometries", "geojson");
    url.searchParams.set("steps", "false");
    url.searchParams.set("annotations", "false");

    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": this.userAgent,
      },
      signal: AbortSignal.timeout(this.timeoutMs),
    });

    if (!response.ok) {
      throw new Error(`Routing provider returned ${response.status}`);
    }

    const payload = (await response.json()) as OsrmResponse;

    if (payload.code === "NoRoute" || payload.code === "NoSegment") {
      return null;
    }

    if (payload.code !== "Ok" || !Array.isArray(payload.routes)) {
      throw new Error("Routing provider returned an invalid response");
    }

    const route = payload.routes[0] as OsrmRoute | undefined;

    if (!route) {
      return null;
    }

    if (
      typeof route.distance !== "number" ||
      !Number.isFinite(route.distance) ||
      typeof route.duration !== "number" ||
      !Number.isFinite(route.duration)
    ) {
      throw new Error("Routing provider returned invalid metrics");
    }

    const coordinates = readCoordinates(route.geometry?.coordinates);

    if (!coordinates) {
      throw new Error("Routing provider returned invalid geometry");
    }

    return {
      distanceKm: route.distance / 1000,
      durationMin: Math.max(1, Math.ceil(route.duration / 60)),
      geometry: {
        type: "LineString",
        coordinates,
      },
    };
  }

  private get baseUrl(): string {
    const raw = this.config.get<string>("ROUTING_BASE_URL");
    const value = raw?.trim();

    if (!value) {
      return DEFAULT_BASE_URL.endsWith("/")
        ? DEFAULT_BASE_URL
        : `${DEFAULT_BASE_URL}/`;
    }

    return value.endsWith("/") ? value : `${value}/`;
  }

  private get userAgent(): string {
    const raw = this.config.get<string>("ROUTING_USER_AGENT");
    const value = raw?.trim();

    return value || DEFAULT_USER_AGENT;
  }

  private get timeoutMs(): number {
    return readPositiveInteger(
      this.config.get<string | number>("ROUTING_TIMEOUT_MS"),
      DEFAULT_TIMEOUT_MS,
    );
  }

  private get minIntervalMs(): number {
    return readPositiveInteger(
      this.config.get<string | number>("ROUTING_MIN_INTERVAL_MS"),
      DEFAULT_MIN_INTERVAL_MS,
    );
  }

  private cacheKey(pickup: Place, dropoff: Place): string {
    return [
      pickup.longitude.toFixed(5),
      pickup.latitude.toFixed(5),
      dropoff.longitude.toFixed(5),
      dropoff.latitude.toFixed(5),
    ].join(",");
  }

  private pruneCache(): void {
    const now = Date.now();

    for (const [key, entry] of this.cache) {
      if (entry.expiresAt <= now) {
        this.cache.delete(key);
      }
    }

    while (this.cache.size > MAX_CACHE_ENTRIES) {
      const oldestKey = this.cache.keys().next().value;

      if (!oldestKey) {
        break;
      }

      this.cache.delete(oldestKey);
    }
  }
}

function readPositiveInteger(
  raw: string | number | undefined,
  fallback: number,
): number {
  if (
    raw === undefined ||
    raw === null ||
    (typeof raw === "string" && raw.trim() === "")
  ) {
    return fallback;
  }

  const value = Number(raw);

  return Number.isInteger(value) && value > 0 ? value : fallback;
}

function readCoordinates(value: unknown): [number, number][] | null {
  if (!Array.isArray(value) || value.length < 2) {
    return null;
  }

  const coordinates: [number, number][] = [];

  for (const item of value) {
    if (!Array.isArray(item) || item.length < 2) {
      return null;
    }

    const longitude = item[0];
    const latitude = item[1];

    if (
      typeof longitude !== "number" ||
      !Number.isFinite(longitude) ||
      longitude < -180 ||
      longitude > 180 ||
      typeof latitude !== "number" ||
      !Number.isFinite(latitude) ||
      latitude < -90 ||
      latitude > 90
    ) {
      return null;
    }

    coordinates.push([longitude, latitude]);
  }

  return coordinates;
}
