# Simplify Dispatch Implementation Plan

**Goal:** Remove cities and Redis dispatch state while keeping Redis for driver
location search and Socket.IO, and keep 3 km sequential 15-second offers.

**Spec:** `docs/superpowers/specs/2026-11-16-simplify-dispatch-design.md`

**Architecture:** Postgres owns driver status, heartbeat, rides, offers, and
acceptance. Redis owns one global GEO set (`drivers:locations`) and the
Socket.IO adapter. A scheduler expires offers, retries dispatch, and reconciles
driver status/heartbeat with the GEO set.

**Tech stack:** NestJS, Prisma, PostgreSQL/PostGIS, ioredis, Jest, Next.js.

---

## Task 1: Schema and migration

**Files**
- Modify `apps/api/prisma/schema.prisma`
- Create `apps/api/prisma/migrations/20261116000000_simplify_dispatch/migration.sql`
- Delete `apps/api/src/cities/city.service.ts`
- Delete `apps/api/src/cities/cities.module.ts`
- Delete `apps/api/test/cities/city.service.spec.ts`

**Changes**
- Remove `City`.
- Remove `Driver.cityId`, `Driver.city`, and `@@index([status, cityId])`.
- Remove `Ride.cityId`, `Ride.city`, and `@@index([cityId, status])`.
- Add `Driver.lastHeartbeatAt DateTime?`.
- Migration order:
  1. Drop `Driver_cityId_fkey` and `Ride_cityId_fkey`.
  2. Drop `Driver_status_cityId_idx` and `Ride_cityId_status_idx`.
  3. Drop `Driver.cityId` and `Ride.cityId`.
  4. Drop `City`.
  5. Add `Driver.lastHeartbeatAt`.
  6. Backfill `lastHeartbeatAt` for non-offline drivers from
     `COALESCE(lastLocationUpdate, NOW())`.
- Keep all three partial unique indexes from the prior migration.

**Verify**
- `npx prisma generate`
- `npx prisma migrate deploy`
- `npm run typecheck -w api` fails only on code that still references removed
  fields (expected until later tasks).

---

## Task 2: Global Redis location index

**Files**
- Create `apps/api/src/dispatch/driver-location.service.ts`
- Replace `apps/api/src/dispatch/presence.service.ts`
- Delete `apps/api/src/dispatch/dispatch.scripts.ts`
- Replace `apps/api/test/dispatch/presence.service.spec.ts` with
  `apps/api/test/dispatch/driver-location.service.spec.ts`
- Modify `apps/api/src/dispatch/dispatch.constants.ts`

**Interface**
```ts
export type NearbyDriver = { driverId: string; distanceKm: number };

upsert(driverId: string, latitude: number, longitude: number): Promise<void>
remove(driverId: string): Promise<void>
nearby(
  latitude: number,
  longitude: number,
  limit: number,
  radiusKm?: number,
): Promise<NearbyDriver[]>
clear(): Promise<void>
```

**Constants**
- `DISPATCH_RADIUS_KM = 3`
- `MAX_DISPATCH_CANDIDATES = 25`
- `OFFER_TTL_MS = 15_000`
- `DRIVER_HEARTBEAT_STALE_MS = 30_000`
- `DISPATCH_TICK_MS = 1_000`
- `PRESENCE_SWEEP_EVERY_TICKS = 10`
- `DRIVER_LOCATION_KEY = "drivers:locations"`
- Remove lock keys, city key, driver status/offer keys, and lock TTL.

**Tests**
- `upsert` calls `geoadd` with lng, lat, member on the global key.
- `remove` calls `zrem` on the global key.
- `nearby` calls `GEOSEARCH` with `FROMLONLAT`, `BYRADIUS 3 km`, `ASC`,
  `COUNT`, `WITHDIST`, and maps `[member, distance]`.
- `clear` deletes the global key.
- Empty/null Redis responses return `[]`.

---

## Task 3: Dispatch service rewrite

**Files**
- Modify `apps/api/src/dispatch/dispatch.service.ts`
- Rewrite `apps/api/test/dispatch/dispatch.service.spec.ts`
- Modify `apps/api/src/dispatch/dispatch.module.ts`

**Behavior**
- Inject `PrismaService`, `DriverLocationService`, `RealtimeGateway`.
- Remove `CityService`, `RedisService`, and `PresenceService`.
- `dispatchRide(rideId)`:
  - Load the ride without `cityId`.
  - Require `REQUESTED`, `driverId = null`, `dispatchExhaustedAt = null`.
  - If a live offer exists, leave it; if expired, resolve and return.
  - Get nearest candidates from `locations.nearby(pickup, 25)`.
  - Exclude drivers with any prior offer for this ride.
  - Filter candidates in Postgres with:
    `status = IDLE`, `isOnline = true`, `isAvailable = true`,
    `lastHeartbeatAt >= now - 30s`,
    `vehicle.approvalStatus = APPROVED`,
    `offers: none { resolution: null }`.
  - Insert an offer for the first candidate. On `P2002`, continue.
  - Emit `RideOfferPayload` after the insert.
  - If no offer was created and no live offer exists, set
    `dispatchExhaustedAt` and emit `NO_DRIVERS`.
- `resolveOffer(offerId, reason)`:
  - Resolve once with `updateMany` where `resolution: null`.
  - Emit `offerClosed`.
  - Do not touch Redis or driver status.

**Tests**
- Candidate search uses 3 km and excludes prior drivers.
- Postgres eligibility includes heartbeat, no live offer, and approved vehicle.
- A unique-offer race continues to the next candidate.
- An existing live offer prevents a second offer.
- No candidates marks the ride exhausted and emits once.
- Expired offer resolves and returns.
- `resolveOffer` is idempotent and emits once.

---

## Task 4: Scheduler rewrite

**Files**
- Modify `apps/api/src/dispatch/dispatch.scheduler.ts`
- Rewrite `apps/api/test/dispatch/dispatch.scheduler.spec.ts`

**Behavior**
- Inject `PrismaService`, `DriverLocationService`, `DispatchService`,
  `ConfigService`.
- Keep `expireOverdueOffers`, `expireOffersForClosedRides`, and
  `recoverInterruptedDispatch` from Postgres offers/rides.
- Remove Redis scans, locks, orphan-offer reconciliation, and city logic.
- Every 10 seconds, sweep drivers whose status is not `OFFLINE`:
  - Active `ACCEPTED`/`IN_PROGRESS` ride -> `BUSY`, online, unavailable, remove
    from GEO.
  - No active ride and stale `lastHeartbeatAt` -> `OFFLINE`, remove from GEO,
    resolve any live offer, and dispatch its ride.
  - `BUSY` with no active ride and fresh heartbeat -> `IDLE`, online, available,
    upsert GEO.
  - `IDLE` with fresh heartbeat and coordinates -> upsert GEO.
  - `IDLE` with no coordinates or stale heartbeat -> `OFFLINE`, remove GEO.
- Repeat sweep is idempotent. Redis failures are logged, not fatal.

**Tests**
- Overdue offer resolves and dispatches the ride.
- Offers on closed rides resolve without dispatch.
- Recovery dispatches only unblocked requested rides.
- Sweep marks stale drivers offline, removes from GEO, resolves offers, and
  retries their rides.
- Sweep repairs orphaned `BUSY` and `IDLE` states.
- Sweep upserts idle drivers with fresh heartbeats.

---

## Task 5: Drivers service rewrite

**Files**
- Modify `apps/api/src/drivers/drivers.service.ts`
- Modify `apps/api/test/drivers/drivers.service.spec.ts`
- Modify `apps/api/src/drivers/drivers.module.ts`

**Behavior**
- Inject `PrismaService`, `DriverLocationService`, `RealtimeGateway`,
  `DispatchService`.
- Remove `CityService` and `PresenceService`.
- `updateStatus`:
  - Going online still requires an approved vehicle and coordinates.
  - Going offline is refused on an active ride.
  - Online: set `IDLE`/`BUSY`, flags, `lastHeartbeatAt`, and optional
    coordinates without city resolution.
  - Offline: clear flags, resolve any live offer, dispatch that ride, remove GEO.
  - Online `IDLE`: upsert GEO. Online `BUSY`: remove GEO.
- `updateLocation`:
  - Persist coordinates, `lastLocationUpdate`, and `lastHeartbeatAt`.
  - Active ride -> `BUSY`; offline stays offline; busy stays busy; otherwise
    `IDLE`.
  - Upsert GEO only for `IDLE`; remove for busy/offline.
- `heartbeat`:
  - Return `OFFLINE` without updating.
  - Otherwise refresh `lastHeartbeatAt`.
  - Upsert GEO for `IDLE` with coordinates; remove otherwise.
- `getRideRequests` checks `status = IDLE` and approved vehicle.
- Remove `readPresenceStatus` and all city cleanup.

**Tests**
- Going online reaches `IDLE` with a fresh heartbeat and GEO upsert.
- Missing coordinates still returns `LOCATION_REQUIRED`.
- A pickup outside the old Cairo polygon now succeeds.
- Going offline resolves the live offer and dispatches the ride.
- Location updates keep status and sync GEO.
- Heartbeat refreshes Postgres and keeps/removes GEO correctly.
- Active-ride status transitions are unchanged.

---

## Task 6: Rides service rewrite

**Files**
- Modify `apps/api/src/rides/rides.service.ts`
- Modify `apps/api/test/rides/rides.service.spec.ts`
- Modify `apps/api/src/rides/rides.module.ts`

**Behavior**
- Inject `PrismaService`, `ConfigService`, `RoutingService`, `DispatchService`,
  `DriverLocationService`, `RealtimeGateway`.
- Remove `CityService` and `PresenceService`.
- `createRide`: no city lookup or `cityId`.
- `updateFare`: resolve the live offer and emit `FARE_CHANGED`; no Redis call.
- `cancelRide`: re-idle an online assigned driver without city checks; upsert
  the driver's GEO entry when coordinates exist.
- `acceptRide`:
  - Remove city equality.
  - Reserve driver where `status = IDLE` and heartbeat is fresh.
  - Remove GEO after commit; log Redis failures.
- `completeRide`: re-idle based on `status`, upsert GEO without city checks.
- `getNearbyDrivers`:
  - Search the global GEO index.
  - Fetch candidate driver rows from Postgres with `IDLE`, fresh heartbeat,
    approved vehicle, no live offer.
  - Return coordinates and `lastLocationUpdate`, sorted by GEO distance.
- `requireDriverId` selects `status` instead of `cityId`.

**Tests**
- Any coordinate creates a ride; no `CITY_NOT_SUPPORTED`.
- Nearby drivers come from the global GEO index and are filtered by Postgres.
- Accept no longer requires matching cities.
- Cancel/complete re-add the driver to the GEO index.
- Fare changes close the offer without Redis.
- Existing arrival/start/complete behavior stays intact.

---

## Task 7: Dev controls, modules, and city removal

**Files**
- Modify `apps/api/src/dev/dev-dispatch.service.ts`
- Modify `apps/api/src/dev/dev-dispatch.controller.ts`
- Modify `apps/api/src/dev/dev.module.ts`
- Modify `apps/api/src/drivers/drivers.module.ts`
- Modify `apps/api/src/rides/rides.module.ts`
- Modify `apps/api/src/dispatch/dispatch.module.ts`
- Modify `apps/api/src/redis/redis.service.ts`
- Modify `apps/api/test/dev/dev-dispatch.service.spec.ts`

**Changes**
- Dev location updates write coordinates/heartbeat and upsert/remove the global
  GEO entry. Return no `cityId`.
- Dev presence `IDLE` requires coordinates; no city.
- Dev reset deletes only `drivers:locations` and returns the deleted key count.
- Remove `CitiesModule` imports.
- Remove `tryLock`/`unlock` and the unlock script from `RedisService` if no
  remaining callers.
- Delete the `cities` source and test directory.

**Tests**
- Location outside the old polygon succeeds.
- `IDLE` requires coordinates and upserts GEO.
- `OFFLINE` removes GEO.
- Reset deletes only the global location key.
- Module imports no longer reference cities.

---

## Task 8: Docs and verification

**Files**
- Modify `README.md`
- Modify `docs/API.md`
- Modify `docs/openapi.yml`
- Mark the old plan as superseded in
  `docs/superpowers/plans/2026-11-12-redis-postgis-dispatch.md`

**Docs**
- Remove service-area/city matching.
- Document `drivers:locations`.
- Document `lastHeartbeatAt`, the no-`OFFERED` offer model, and the 30-second
  stale threshold.
- Remove `CITY_NOT_SUPPORTED` and city-specific dev reset text.
- Document that only `drivers:locations` and the Socket.IO adapter use Redis.

**Verification**
```bash
npm run test -w api
npm run typecheck -w api
npm run build -w api
npm run test -w web
npm run typecheck -w web
npm run build -w web
```

Restore `apps/web/next-env.d.ts` before staging. Do not commit generated files.

**Done when**
- All API and web tests pass.
- API/web typecheck and build pass.
- The migration applies on the local PostGIS database.
- No `City`, `cityId`, `CITY_NOT_SUPPORTED`, `geo:<cityId>`, Redis driver
  status/offer keys, or Redis dispatch locks remain in runtime code.
