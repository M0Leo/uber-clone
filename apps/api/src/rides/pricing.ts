import type { ConfigService } from "@nestjs/config";

import { haversineKm } from "../common/geo";
import type { Place } from "../drivers/drivers.types";
import type { FareEstimate, RouteResult } from "./rides.types";

export interface PricingConfig {
  baseFare: number;
  perKmRate: number;
  perMinuteRate: number;
  minimumFare: number;
  surgeMultiplier: number;
  averageSpeedKmh: number;
  currency: "EGP";
}

const DEFAULTS = {
  baseFare: 10,
  perKmRate: 7,
  perMinuteRate: 1,
  minimumFare: 20,
  surgeMultiplier: 1,
  averageSpeedKmh: 24,
};

function readNumber(
  config: ConfigService,
  key: string,
  fallback: number,
): number {
  const raw = config.get<string | number>(key);

  if (
    raw === undefined ||
    raw === null ||
    (typeof raw === "string" && raw.trim() === "")
  ) {
    return fallback;
  }

  const value = Number(raw);

  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

export function readPricingConfig(config: ConfigService): PricingConfig {
  return {
    baseFare: readNumber(config, "BASE_FARE", DEFAULTS.baseFare),
    perKmRate: readNumber(config, "PER_KM_RATE", DEFAULTS.perKmRate),
    perMinuteRate: readNumber(
      config,
      "PER_MINUTE_RATE",
      DEFAULTS.perMinuteRate,
    ),
    minimumFare: readNumber(config, "MINIMUM_FARE", DEFAULTS.minimumFare),
    surgeMultiplier: Math.min(
      9.99,
      Math.max(1, readNumber(config, "SURGE_MULTIPLIER", DEFAULTS.surgeMultiplier)),
    ),
    averageSpeedKmh: Math.max(
      1,
      readNumber(config, "AVERAGE_SPEED_KMH", DEFAULTS.averageSpeedKmh),
    ),
    currency: "EGP",
  };
}

export function readCommissionRate(config: ConfigService): number {
  const rate = readNumber(config, "COMMISSION_RATE", 0.2);

  return Math.min(1, Math.max(0, rate));
}

export function calculateFare(
  pickup: Place,
  dropoff: Place,
  config: PricingConfig,
  route: RouteResult | null = null,
): FareEstimate {
  const distanceKm = route
    ? route.distanceKm
    : haversineKm(
        pickup.latitude,
        pickup.longitude,
        dropoff.latitude,
        dropoff.longitude,
      );
  const durationMin = route
    ? route.durationMin
    : Math.max(1, Math.ceil((distanceKm / config.averageSpeedKmh) * 60));
  const fare =
    Math.max(
      config.minimumFare,
      config.baseFare +
        distanceKm * config.perKmRate +
        durationMin * config.perMinuteRate,
    ) * config.surgeMultiplier;

  return {
    estimatedDistance: distanceKm.toFixed(2),
    estimatedDuration: durationMin,
    estimatedFare: fare.toFixed(2),
    surgeMultiplier: config.surgeMultiplier.toFixed(2),
    currency: config.currency,
    route: route?.geometry ?? null,
  };
}
