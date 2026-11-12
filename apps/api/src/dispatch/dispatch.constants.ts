export const DISPATCH_RADIUS_KM = 3;
export const MAX_DISPATCH_CANDIDATES = 25;
export const OFFER_TTL_MS = 15_000;
export const DRIVER_STATUS_TTL_MS = 30_000;
export const HEARTBEAT_INTERVAL_MS = 10_000;
export const DISPATCH_TICK_MS = 1_000;
export const PRESENCE_SWEEP_EVERY_TICKS = 10;
export const DISPATCH_LOCK_TTL_MS = 5_000;

export const driverStatusKey = (driverId: string) => `driver:${driverId}:status`;
export const driverOfferKey = (driverId: string) => `driver:${driverId}:offer`;
export const driverLockKey = (driverId: string) => `lock:driver:${driverId}`;
export const rideLockKey = (rideId: string) => `lock:ride:${rideId}`;
export const cityGeoKey = (cityId: string) => `geo:${cityId}`;
