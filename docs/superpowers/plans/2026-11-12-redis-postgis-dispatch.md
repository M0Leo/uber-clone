# Redis GEO + PostGIS Sequential Dispatch Implementation Plan

> **Superseded:** This plan's city/service-area and Redis presence model was
> replaced by
> [`2026-11-16-simplify-dispatch.md`](./2026-11-16-simplify-dispatch.md). Keep
> this document only as historical context.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace driver-initiated ride requests with server-driven sequential dispatch: find the nearest eligible driver in the pickup city, offer the ride for 15 seconds, advance on reject/timeout, and assign exactly one driver and one ride atomically.

**Architecture:** Postgres/PostGIS stores city geofences, driver presence status, rides, and durable offer rows. Redis stores the city GEO index, ephemeral driver presence, the current offer pointer, and short dispatch locks. A 1-second scheduler expires offers, recovers interrupted dispatch runs, and removes stale drivers from GEO. Socket.IO with the Redis adapter pushes offers and invalidation events; accept/decline remain REST and Postgres transactions are the final authority.

**Tech Stack:** NestJS 11, Prisma 7, PostgreSQL + PostGIS, Redis 7 + ioredis, Socket.IO + `@socket.io/redis-adapter`, Zod 4, Jest, Next.js 16, React 19, TanStack Query 5, `socket.io-client`, Vitest.

**Spec:** This plan carries the approved design below; there is no separate spec file.

## Approved design (authoritative)

### City matching

- Add a `City` table with `boundary geography(MultiPolygon, 4326)` and a GiST index.
- `CityService.resolve(lat, lng)` uses `ST_Covers(boundary, point)` and chooses the smallest matching city.
- `Ride.cityId` is resolved from the pickup before the ride is created. A pickup outside every service area is rejected with `422 CITY_NOT_SUPPORTED`.
- `Driver.cityId` is resolved from the driver's latest location. A driver cannot become `IDLE` outside a service area.
- Matching is strict city-only: `geo:<cityId>` is queried only for the ride's `cityId`.
- The MVP radius is 3 km. Vehicle-type filtering is deferred. `rating >= 4.0` is not an eligibility filter; unrated drivers are eligible.

### Driver statuses

- Prisma enum: `DriverStatus { OFFLINE IDLE BUSY }`.
- Redis status values: `IDLE | OFFERED | BUSY | OFFLINE`. `OFFERED` is never persisted to Prisma.
- `Driver.status` is the database source of truth. `isOnline` and `isAvailable` remain API compatibility fields derived as:
  - `isOnline = status !== "OFFLINE"`
  - `isAvailable = status === "IDLE"`
- Only `IDLE` drivers are present in `geo:<cityId>`.
- `OFFERED` and `BUSY` drivers are removed from the GEO index.
- Active rides are protected by the database, not by Redis TTL. A stale Redis key never cancels or reassigns an active ride.

### Redis keys and TTLs

| Key | Type | Value | TTL |
| --- | --- | --- | --- |
| `geo:<cityId>` | GEO/ZSET | driver id → lng/lat | none |
| `driver:<id>:status` | string | `IDLE`, `OFFERED`, `BUSY`, `OFFLINE` | 30 s |
| `driver:<id>:offer` | string | offered ride id | 15 s |
| `lock:ride:<rideId>` | string | random lock token | 5 s |
| `lock:driver:<id>` | string | random lock token | 5 s |

- Heartbeat refreshes `driver:<id>:status` TTL every 10 seconds. It must not overwrite an existing `OFFERED` or `BUSY` value.
- The offer key TTL is only a crash backstop. Offer state transitions are explicit DB/Lua operations, not TTL observations.
- Offer creation and `IDLE -> OFFERED` happen in one Lua script. Accept/reject/timeout clear the offer and set the next status in one Lua script.

### Offer lifecycle

1. A rider creates a `REQUESTED` ride with `cityId`.
2. The dispatcher acquires `lock:ride:<rideId>`.
3. It reads nearby `IDLE` drivers from `geo:<cityId>` (3 km, nearest first, max 25).
4. It excludes every driver that already has a `RideOffer` for this ride (regardless of fare) and drivers without an approved vehicle; the unique `(rideId, driverId)` row makes re-offering the same ride impossible.
5. It claims a driver with Lua: status must be `IDLE`, no offer key may exist, then set `OFFERED` and the offer key atomically; remove the driver from GEO.
6. It creates the durable `RideOffer` row, emits `ride:offer` to `driver:<driverId>`, and releases the ride lock.
7. Reject/timeout: mark the offer resolved, clear the offer key, return the driver to `IDLE`, re-add to GEO, and dispatch the next candidate.
8. Accept: the REST transaction conditionally reserves the driver and ride and marks the offer `ACCEPTED`. Redis is cleaned after commit.
9. No candidates: set `Ride.dispatchExhaustedAt`, emit `ride:no-drivers`, and stop. The rider must press Retry.
10. Retry/fare change/cancel/complete: clear or expire the current offer, reset exhaustion where appropriate, and let the scheduler dispatch again.

### Atomic reservation rules

The database must enforce both sides of the reservation:

- `RideOffer` partial unique index: at most one unresolved offer per `rideId`.
- `RideOffer` partial unique index: at most one unresolved offer per `driverId`.
- `Ride` partial unique index: at most one `ACCEPTED`/`IN_PROGRESS` ride per `driverId`.
- Accept transaction:
  - `Driver.updateMany({ where: { id, status: "IDLE" }, data: { status: "BUSY", isOnline: true, isAvailable: false } })`
  - `Ride.updateMany({ where: { id, status: "REQUESTED", driverId: null }, data: { driverId, status: "ACCEPTED", acceptedAt, dispatchExhaustedAt: null } })`
  - `RideOffer.updateMany({ where: { id, resolution: null }, data: { resolution: "ACCEPTED", resolvedAt } })`
  - Throw on any zero-row update. The transaction rolls back the earlier writes.
- Never hold a Redis lock across the Postgres accept transaction. Redis locks serialize dispatch; Postgres constraints settle races.

### Realtime contract

Namespace: `/realtime`. JWT access token is sent in `socket.handshake.auth.token`.

Rooms:

- `rider:<userId>`
- `driver:<driverId>`

Server events:

- `ride:offer` → driver: full offer payload with server `expiresAt`.
- `offer:closed` → driver: `{ rideId, reason }`.
- `ride:no-drivers` → rider: `{ rideId }`.
- `ride:searching` → rider: `{ rideId }`.
- `ride:updated` → rider and assigned driver: `{ rideId, status }`.

Socket.IO only pushes events and invalidates React Query. Accept/decline always go through REST. Polling remains the fallback.

### REST changes

- `PATCH /drivers/me/status` keeps `isOnline`/`isAvailable` and accepts optional `latitude`/`longitude` so a driver can go online from a fixed test location.
- `PUT /drivers/me/location` resolves and persists the driver city and synchronizes GEO membership.
- `POST /drivers/me/heartbeat` refreshes the status TTL.
- `GET /drivers/me/offer` returns the current pushed offer for polling fallback.
- `POST /rides/:rideId/accept` requires an unresolved, unexpired offer at the displayed fare.
- `POST /rides/:rideId/decline` resolves the offer and advances dispatch.
- `POST /rides/:rideId/retry-dispatch` clears `dispatchExhaustedAt` and starts a new dispatch pass.
- `GET /rides/active` adds `dispatchState: "SEARCHING" | "NO_DRIVERS" | null`.
- Remove `POST /rides/:rideId/offer`; drivers no longer initiate offers.

### Error codes

Add or preserve these domain errors:

- `422 CITY_NOT_SUPPORTED`
- `409 LOCATION_REQUIRED`
- `409 DRIVER_HAS_ACTIVE_RIDE`
- `409 DRIVER_NOT_AVAILABLE`
- `409 RIDE_NOT_AVAILABLE`
- `409 RIDE_OFFER_NOT_FOUND`
- `409 RIDE_OFFER_UNAVAILABLE`
- `409 RIDE_OFFER_EXPIRED`
- `409 RIDE_OFFER_CHANGED`

## Global constraints

- TDD for every behavior change: write the failing test, run it, implement, run it green.
- Do not add BullMQ or another queue.
- Do not change auth, role guards, pricing, routing, public URLs, or existing map marker behavior.
- Keep `Driver.isOnline` and `Driver.isAvailable` in the schema during this pass; newer code writes `Driver.status` and keeps the legacy columns synchronized.
- Do not expose driver contact details or rider commission/earnings beyond the current payloads.
- Keep the 15-second offer window and server-provided `expiresAt`; never derive a fresh deadline on the client.
- Socket.IO emissions are best-effort. Never fail a committed DB transition or an API response because a socket emit or Redis cleanup failed; log and let the scheduler reconcile.
- Add a Nest `Logger` instance to services that log; do not use `console.log`.
- Use `npm run test -w api -- <path>`, `npm run test -w web -- <path>`, `npm run typecheck -w api`, `npm run typecheck -w web`, and `npm run build`.
- Use `npx prisma generate --schema apps/api/prisma/schema.prisma` after schema changes.
- TDD protocol: for each task, write the listed failing tests first and run the task's RED command before writing the implementation. The implementation snippets are specifications, not permission to skip RED. Grouping test bullets after interface bullets is for readability only.

## Review Focus

These are the failure modes most likely to bite this feature. Each line is pinned to a test in the owning task.

- A driver moves out of the pickup city while `IDLE`: the driver must be removed from the old `geo:<cityId>` and must not be matched by the old city. Test in Task 13.
- The API crashes after the Lua claim but before the `RideOffer` row exists: the orphan `driver:<id>:offer` key must be recovered within one scheduler sweep. Test in Task 8.
- Two accept requests race, or the same driver accepts two rides: exactly one transaction may commit; the other must return `409` and leave no partial reservation. Test in Task 10.
- The rider cancels or changes the fare while an offer is open: the offer must be resolved, the driver returned to `IDLE`/GEO, and no stale offer may later be accepted. Tests in Task 12.
- Redis cleanup fails after the accept transaction commits: the ride must remain accepted, the HTTP response must succeed, and the presence reconciler must repair the driver's Redis status. Test in Task 10.
- All candidates are exhausted: the ride stays `REQUESTED`, `dispatchExhaustedAt` is set, no automatic retry occurs, and Retry clears it. Tests in Tasks 7, 12, and 18.

---

## Task 1: Dependencies and local infrastructure

**Files:**
- Modify: `apps/api/package.json`
- Modify: `apps/web/package.json`
- Create: `docker-compose.yml`
- Create: `apps/api/.env.example`
- Create: `apps/web/.env.example`

**Interfaces:**
- Produces: installed `ioredis`, `@nestjs/websockets`, `@nestjs/platform-socket.io`, `socket.io`, `@socket.io/redis-adapter`, `socket.io-client`.
- Produces: local PostGIS and Redis services at the URLs used by the env examples.

- [ ] Install API dependencies:

```bash
npm install -w api ioredis @nestjs/websockets @nestjs/platform-socket.io socket.io @socket.io/redis-adapter
```

- [ ] Install web dependencies:

```bash
npm install -w web socket.io-client @repo/shared
```

- [ ] Add `docker-compose.yml`:

```yaml
services:
  postgres:
    image: postgis/postgis:16-3.4
    environment:
      POSTGRES_USER: postgres
      POSTGRES_PASSWORD: postgres
      POSTGRES_DB: uber_clone
    ports:
      - "5432:5432"
    volumes:
      - postgres-data:/var/lib/postgresql/data
  redis:
    image: redis:7-alpine
    ports:
      - "6379:6379"
volumes:
  postgres-data:
```

- [ ] Add `apps/api/.env.example`:

```dotenv
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/uber_clone?schema=public
JWT_SECRET=replace-with-a-long-random-secret
REDIS_URL=redis://localhost:6379
WEB_ORIGIN=http://localhost:3000
RIDE_REQUEST_TTL_SECONDS=300
```

- [ ] Add `apps/web/.env.example`:

```dotenv
NEXT_PUBLIC_API_URL=http://localhost:4000
```

- [ ] Copy the examples to local env files (do not commit them):

```bash
cp -n apps/api/.env.example apps/api/.env
cp -n apps/web/.env.example apps/web/.env.local
```

Prisma commands must see `DATABASE_URL`; run them from `apps/api` or export the variable from `apps/api/.env` before running root-level Prisma commands.

- [ ] Verify installs:

```bash
npm run typecheck -w api
npm run typecheck -w web
```

- [ ] Commit:

```bash
git add apps/api/package.json apps/web/package.json package-lock.json docker-compose.yml apps/api/.env.example apps/web/.env.example
git commit -m "chore: add redis socket.io and local postgis infrastructure"
```

---

## Task 2: Prisma city, status, reservation constraints, and geofence migration

**Files:**
- Modify: `apps/api/prisma/schema.prisma`
- Create: `apps/api/prisma/migrations/20261112000000_add_city_dispatch/migration.sql`

**Interfaces:**
- Produces: `City`, `DriverStatus`, `Driver.status`, `Driver.cityId`, `Ride.cityId`, `Ride.dispatchExhaustedAt`.
- Produces: partial unique indexes for active offers and active rides.
- Produces: seeded `cairo` and `alexandria` development service areas.

- [ ] Update the Prisma schema:

```prisma
enum DriverStatus {
  OFFLINE
  IDLE
  BUSY
}

model City {
  id        String @id @default(uuid()) @db.Uuid
  slug      String @unique
  name      String
  boundary  Unsupported("geography(MultiPolygon, 4326)")
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  drivers Driver[]
  rides   Ride[]
}
```

Add to `Driver`:

```prisma
status  DriverStatus @default(OFFLINE)
cityId  String?      @db.Uuid
city    City?        @relation(fields: [cityId], references: [id], onDelete: SetNull)
```

Add to `Ride`:

```prisma
cityId             String?   @db.Uuid
city               City?     @relation(fields: [cityId], references: [id], onDelete: SetNull)
dispatchExhaustedAt DateTime?
```

Add indexes in `@@index` lists:

```prisma
// Driver
@@index([status, cityId])

// Ride
@@index([cityId, status])
```

- [ ] Create `20261112000000_add_city_dispatch/migration.sql` with this order:

```sql
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE "City" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "slug" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "boundary" geography(MultiPolygon, 4326) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "City_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "City_slug_key" ON "City"("slug");
CREATE INDEX "City_boundary_gist" ON "City" USING GIST ("boundary");

INSERT INTO "City" ("id", "slug", "name", "boundary", "updatedAt")
VALUES
  (gen_random_uuid(), 'cairo', 'Cairo',
   ST_GeogFromText('MULTIPOLYGON(((30.70 30.30, 31.90 30.30, 31.90 30.70, 30.70 30.70, 30.70 30.30)))'),
   CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'alexandria', 'Alexandria',
   ST_GeogFromText('MULTIPOLYGON(((29.50 30.90, 30.20 30.90, 30.20 31.40, 29.50 31.40, 29.50 30.90)))'),
   CURRENT_TIMESTAMP)
ON CONFLICT ("slug") DO NOTHING;

CREATE TYPE "DriverStatus" AS ENUM ('OFFLINE', 'IDLE', 'BUSY');
ALTER TABLE "Driver"
  ADD COLUMN "status" "DriverStatus" NOT NULL DEFAULT 'OFFLINE',
  ADD COLUMN "cityId" UUID;
ALTER TABLE "Ride"
  ADD COLUMN "cityId" UUID,
  ADD COLUMN "dispatchExhaustedAt" TIMESTAMP(3);

ALTER TABLE "Driver"
  ADD CONSTRAINT "Driver_cityId_fkey"
  FOREIGN KEY ("cityId") REFERENCES "City"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Ride"
  ADD CONSTRAINT "Ride_cityId_fkey"
  FOREIGN KEY ("cityId") REFERENCES "City"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "Driver_status_cityId_idx" ON "Driver"("status", "cityId");
CREATE INDEX "Ride_cityId_status_idx" ON "Ride"("cityId", "status");

UPDATE "Driver"
SET "status" = CASE
  WHEN "isOnline" AND "isAvailable" THEN 'IDLE'::"DriverStatus"
  WHEN "isOnline" THEN 'BUSY'::"DriverStatus"
  ELSE 'OFFLINE'::"DriverStatus"
END;

UPDATE "Ride" r
SET "cityId" = c."id"
FROM "City" c
WHERE r."cityId" IS NULL
  AND ST_Covers(
    c."boundary",
    ST_SetSRID(ST_MakePoint(r."pickupLongitude"::float8, r."pickupLatitude"::float8), 4326)::geography
  );

UPDATE "Driver" d
SET "cityId" = c."id"
FROM "City" c
WHERE d."cityId" IS NULL
  AND d."currentLongitude" IS NOT NULL
  AND d."currentLatitude" IS NOT NULL
  AND ST_Covers(
    c."boundary",
    ST_SetSRID(ST_MakePoint(d."currentLongitude"::float8, d."currentLatitude"::float8), 4326)::geography
  );

-- Keep only the newest unresolved offer per ride before adding the constraints.
WITH ranked AS (
  SELECT "id", ROW_NUMBER() OVER (
    PARTITION BY "rideId" ORDER BY "shownAt" DESC, "id" DESC
  ) AS rn
  FROM "RideOffer"
  WHERE "resolution" IS NULL
)
UPDATE "RideOffer" o
SET "resolution" = 'EXPIRED', "resolvedAt" = CURRENT_TIMESTAMP
FROM ranked
WHERE o."id" = ranked."id" AND ranked.rn > 1;

-- Keep only the newest unresolved offer per driver.
WITH ranked AS (
  SELECT "id", ROW_NUMBER() OVER (
    PARTITION BY "driverId" ORDER BY "shownAt" DESC, "id" DESC
  ) AS rn
  FROM "RideOffer"
  WHERE "resolution" IS NULL
)
UPDATE "RideOffer" o
SET "resolution" = 'EXPIRED', "resolvedAt" = CURRENT_TIMESTAMP
FROM ranked
WHERE o."id" = ranked."id" AND ranked.rn > 1;

CREATE UNIQUE INDEX "RideOffer_one_active_per_ride"
  ON "RideOffer"("rideId") WHERE "resolution" IS NULL;
CREATE UNIQUE INDEX "RideOffer_one_active_per_driver"
  ON "RideOffer"("driverId") WHERE "resolution" IS NULL;

-- Preflight: the active-ride index fails rather than silently cancelling live
-- rides if a driver already has more than one ACCEPTED/IN_PROGRESS ride.
-- Run this first on any non-empty production database and resolve rows manually:
-- SELECT "driverId", COUNT(*) FROM "Ride"
-- WHERE "status" IN ('ACCEPTED', 'IN_PROGRESS') GROUP BY "driverId" HAVING COUNT(*) > 1;
CREATE UNIQUE INDEX "Ride_one_active_per_driver"
  ON "Ride"("driverId")
  WHERE "driverId" IS NOT NULL AND "status" IN ('ACCEPTED', 'IN_PROGRESS');
```

- [ ] Generate the client:

```bash
npx prisma generate --schema apps/api/prisma/schema.prisma
```

- [ ] Verify the migration applies against the local PostGIS container:

```bash
docker compose up -d
npx prisma migrate deploy --schema apps/api/prisma/schema.prisma
```

- [ ] Commit:

```bash
git add apps/api/prisma/schema.prisma apps/api/prisma/migrations/20261112000000_add_city_dispatch/migration.sql apps/api/src/generated/prisma
git commit -m "feat(api): add cities driver status and dispatch constraints"
```

---

## Task 3: Shared realtime contract and status/dispatch types

**Files:**
- Create: `packages/shared/src/realtime.ts`
- Modify: `packages/shared/src/index.ts`
- Modify: `apps/api/src/drivers/drivers.types.ts`
- Modify: `apps/api/src/drivers/drivers.service.ts`
- Modify: `apps/api/src/vehicles/vehicles.service.ts`
- Test: `apps/api/test/drivers/drivers.service.spec.ts`
- Test: `apps/api/test/vehicles/vehicles.service.spec.ts`

**Interfaces:**
- Produces: `REALTIME_NAMESPACE`, `REALTIME_EVENTS`, `RideOfferPayload`, `RideOfferClosedPayload`, `RideNoDriversPayload`, `RideSearchingPayload`, `RideUpdatedPayload`.
- Produces: API `DriverProfile.status: "OFFLINE" | "IDLE" | "BUSY"` and derived booleans.
- Produces: API `DriverOfferResponse { offer: RideOfferPayload | null }`.

`ActiveRideResponse.dispatchState` is added with the API behavior in Task 12. Web-only types are added with the consuming UI in Tasks 15, 18, and 19 so every task keeps the web build green.

- [ ] Add the shared contract:

```ts
// packages/shared/src/realtime.ts
export const REALTIME_NAMESPACE = "/realtime";

export const REALTIME_EVENTS = {
  rideOffer: "ride:offer",
  offerClosed: "offer:closed",
  rideNoDrivers: "ride:no-drivers",
  rideSearching: "ride:searching",
  rideUpdated: "ride:updated",
} as const;

export interface RealtimePlace {
  latitude: number;
  longitude: number;
  address: string;
}

export interface RideOfferPayload {
  rideId: string;
  fare: string;
  pickup: RealtimePlace;
  dropoff: RealtimePlace;
  estimatedDistance: string;
  estimatedDuration: number;
  distanceToPickupKm: number;
  requestedAt: string;
  shownAt: string;
  expiresAt: string;
}

export type OfferClosedReason =
  | "REJECTED"
  | "EXPIRED"
  | "FARE_CHANGED"
  | "RIDE_CANCELLED"
  | "DRIVER_OFFLINE";

export interface RideOfferClosedPayload {
  rideId: string;
  reason: OfferClosedReason;
}

export interface RideNoDriversPayload {
  rideId: string;
}

export interface RideSearchingPayload {
  rideId: string;
}

export interface RideUpdatedPayload {
  rideId: string;
  status: "REQUESTED" | "ACCEPTED" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
}
```

Export it from `packages/shared/src/index.ts`:

```ts
export * from "./constants";
export * from "./realtime";
```

- [ ] Add `status` to the API driver profile:

```ts
import type { DriverStatus } from "../generated/prisma/enums";

export interface DriverProfile {
  // ...
  status: DriverStatus;
}
```

- [ ] In `mapDriverProfile`, derive compatibility fields:

```ts
status: driver.status,
isOnline: driver.status !== "OFFLINE",
isAvailable: driver.status === "IDLE",
```

- [ ] Add the API driver offer response in `apps/api/src/drivers/drivers.types.ts`:

```ts
import type { RideOfferPayload } from "@repo/shared";

export interface DriverOfferResponse {
  offer: RideOfferPayload | null;
}
```

- [ ] Keep existing transitions consistent until Task 13 replaces them:
  - `DriversService.updateStatus` must write `status` alongside `isOnline`/`isAvailable` (`OFFLINE`, `IDLE`, or `BUSY`) so dispatch and the derived profile booleans agree.
  - `VehiclesService.updateVehicle` and `deleteVehicle` must set `status: "OFFLINE"` with both booleans false.
  - Update the existing `drivers.service.spec.ts` and `vehicles.service.spec.ts` expectations to include `status`.

- [ ] Update the `driverRow` fixture to derive a default `status` from the boolean overrides (`isOnline`/`isAvailable` → `OFFLINE`/`IDLE`/`BUSY`) unless `status` is supplied. This keeps the existing fixtures and the new derivation test coherent.

- [ ] Add a failing API test proving booleans are derived from `status`:

```ts
it("derives online and available from the driver status", async () => {
  const { prisma, service } = createService();
  prisma.driver.findUnique.mockResolvedValue(
    driverRow({ status: "IDLE", isOnline: false, isAvailable: false }),
  );

  const profile = await service.getMyProfile("user-1");

  expect(profile).toMatchObject({
    status: "IDLE",
    isOnline: true,
    isAvailable: true,
  });
});
```

Add the same assertion for `BUSY` → `isOnline: true`, `isAvailable: false`.

- [ ] Build the shared package so API/web resolve the new exports, then run RED/GREEN:

```bash
npm run build -w @repo/shared
npm run test -w api -- test/drivers/drivers.service.spec.ts test/vehicles/vehicles.service.spec.ts
```

- [ ] Commit:

```bash
git add packages/shared apps/api/src/drivers apps/api/src/vehicles apps/api/test/drivers/drivers.service.spec.ts apps/api/test/vehicles/vehicles.service.spec.ts
git commit -m "feat: add realtime contract and driver dispatch types"
```

---

## Task 4: Redis client, dispatch constants, Lua scripts, and presence service

**Files:**
- Create: `apps/api/src/redis/redis.service.ts`
- Create: `apps/api/src/redis/redis.module.ts`
- Create: `apps/api/src/dispatch/dispatch.constants.ts`
- Create: `apps/api/src/dispatch/dispatch.scripts.ts`
- Create: `apps/api/src/dispatch/presence.service.ts`
- Create: `apps/api/src/dispatch/dispatch.module.ts`
- Test: `apps/api/test/dispatch/presence.service.spec.ts`

**Interfaces:**
- Produces: `RedisService.client`, `RedisService.duplicate()`, `RedisService.tryLock(key, ttlMs): Promise<string | null>`, and `RedisService.unlock(key, token): Promise<void>` (compare-and-delete Lua).
- Produces: `PresenceService` methods:

```ts
setIdle(driverId: string, cityId: string, latitude: number, longitude: number): Promise<void>
setBusy(driverId: string, cityId: string | null): Promise<void>
setOffline(driverId: string, cityId: string | null): Promise<void>
heartbeat(driverId: string, fallback: "IDLE" | "BUSY"): Promise<string | null>
claimOffer(driverId: string, cityId: string, rideId: string): Promise<boolean>
releaseOffer(driverId: string, rideId: string): Promise<boolean>
acceptOffer(driverId: string, rideId: string): Promise<void>
candidates(cityId: string, latitude: number, longitude: number, limit: number): Promise<Array<{ driverId: string; distanceKm: number }>>
currentStatus(driverId: string): Promise<string | null>
addToGeo(cityId: string, driverId: string, latitude: number, longitude: number): Promise<void>
removeFromGeo(cityId: string, driverId: string): Promise<void>
```

- [ ] Add constants:

```ts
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
```

- [ ] Add the Lua scripts. The claim script must atomically set `OFFERED`, create the offer key, and remove the driver from GEO:

```lua
-- claimOffer: KEYS[1]=status, KEYS[2]=offer, KEYS[3]=geo
-- ARGV[1]=statusTtlMs, ARGV[2]=rideId, ARGV[3]=offerTtlMs, ARGV[4]=driverId
if redis.call("GET", KEYS[1]) ~= "IDLE" then return 0 end
if redis.call("EXISTS", KEYS[2]) == 1 then return 0 end
redis.call("SET", KEYS[1], "OFFERED", "PX", ARGV[1])
redis.call("SET", KEYS[2], ARGV[2], "PX", ARGV[3])
redis.call("ZREM", KEYS[3], ARGV[4])
return 1
```

The release script must clear only a matching offer and restore an `OFFERED` driver to the DB fallback status:

```lua
-- releaseOffer: KEYS[1]=status, KEYS[2]=offer, KEYS[3]=geo
-- ARGV[1]=rideId, ARGV[2]=statusTtlMs, ARGV[3]=driverId
-- ARGV[4]=fallbackStatus (DB status: IDLE/BUSY/OFFLINE)
-- ARGV[5]=longitude, ARGV[6]=latitude
if redis.call("GET", KEYS[2]) ~= ARGV[1] then return 0 end
redis.call("DEL", KEYS[2])
if redis.call("GET", KEYS[1]) == "OFFERED" then
  if ARGV[4] == "IDLE" then
    redis.call("SET", KEYS[1], "IDLE", "PX", ARGV[2])
    if ARGV[5] ~= "" and ARGV[6] ~= "" then
      redis.call("GEOADD", KEYS[3], ARGV[5], ARGV[6], ARGV[3])
    else
      redis.call("ZREM", KEYS[3], ARGV[3])
    end
  elseif ARGV[4] == "BUSY" then
    redis.call("SET", KEYS[1], "BUSY", "PX", ARGV[2])
    redis.call("ZREM", KEYS[3], ARGV[3])
  else
    redis.call("DEL", KEYS[1])
    redis.call("ZREM", KEYS[3], ARGV[3])
  end
end
return 1
```

The accept script must clear a matching offer and mark the driver `BUSY`:

```lua
-- acceptOffer: KEYS[1]=status, KEYS[2]=offer, KEYS[3]=geo
-- ARGV[1]=rideId, ARGV[2]=statusTtlMs, ARGV[3]=driverId
if redis.call("GET", KEYS[2]) == ARGV[1] then
  redis.call("DEL", KEYS[2])
end
redis.call("SET", KEYS[1], "BUSY", "PX", ARGV[2])
redis.call("ZREM", KEYS[3], ARGV[3])
return 1
```

The heartbeat script must not overwrite an existing status:

```lua
-- heartbeat: KEYS[1]=status; ARGV[1]=statusTtlMs, ARGV[2]=fallbackStatus
local current = redis.call("GET", KEYS[1])
if current then
  redis.call("PEXPIRE", KEYS[1], ARGV[1])
  return current
end
if ARGV[2] ~= "OFFLINE" then
  redis.call("SET", KEYS[1], ARGV[2], "PX", ARGV[1])
  return ARGV[2]
end
return nil
```

- [ ] Implement `RedisService` with `ioredis`, `REDIS_URL` default `redis://localhost:6379`, `duplicate()`, and `onModuleDestroy()` calling `quit()`. Make `RedisModule` `@Global()`.

- [ ] Create `DispatchModule` with `PresenceService` and export it. Task 7 adds `DispatchService` and exports both. `RidesModule` and `DriversModule` import `DispatchModule` instead of duplicating providers.

- [ ] Implement `PresenceService` using `redis.eval(script, keyCount, ...keys, ...args)`.

- [ ] `releaseOffer` loads the driver's `status`, `cityId`, current coordinates from Prisma, and passes the DB status as the fallback after clearing the offer. The third Lua key is `cityGeoKey(driver.cityId ?? "none")` and the longitude/latitude args are empty strings when the driver has no city/coordinates; the script then clears the offer without calling `GEOADD` and does not create a stray `geo:none` member. A DB `OFFLINE` fallback deletes the status key; a DB `BUSY` fallback writes `BUSY`; only a DB `IDLE` fallback writes `IDLE` and adds to GEO.

- [ ] `candidates` uses the raw Redis command `redis.call("GEOSEARCH", geoKey, "FROMLONLAT", longitude, latitude, "BYRADIUS", DISPATCH_RADIUS_KM, "km", "ASC", "COUNT", limit, "WITHDIST")`. Do not rely on a typed ioredis `geosearch()` helper; `call()` is available in every supported ioredis version. Then pipeline `GET status` and `EXISTS offer` for all members. Return only members whose status is `IDLE` and whose offer key is absent, with parsed distance.

- [ ] Write failing tests:

```ts
it("claims a driver only when the status is IDLE", async () => {
  redis.eval.mockResolvedValue(1);
  const claimed = await service.claimOffer("driver-1", "city-1", "ride-1");
  expect(claimed).toBe(true);
  expect(redis.eval).toHaveBeenCalledWith(
    expect.any(String),
    3,
    "driver:driver-1:status",
    "driver:driver-1:offer",
    "geo:city-1",
    String(DRIVER_STATUS_TTL_MS),
    "ride-1",
    String(OFFER_TTL_MS),
    "driver-1",
  );
});

it("does not claim when the Lua script returns zero", async () => {
  redis.eval.mockResolvedValue(0);
  await expect(service.claimOffer("driver-1", "city-1", "ride-1")).resolves.toBe(false);
});

it("filters non-idle and already-offered candidates", async () => {
  redis.call.mockResolvedValue([
    ["driver-1", "1.2"],
    ["driver-2", "2.4"],
    ["driver-3", "2.9"],
  ]);
  redis.pipeline.mockReturnValue({
    get: jest.fn().mockReturnThis(),
    exists: jest.fn().mockReturnThis(),
    exec: jest.fn().mockResolvedValue([
      [null, "IDLE"],
      [null, 0],
      [null, "BUSY"],
      [null, 1],
      [null, "IDLE"],
      [null, 1],
    ]),
  });

  await expect(service.candidates("city-1", 30, 31, 25)).resolves.toEqual([
    { driverId: "driver-1", distanceKm: 1.2 },
  ]);
});
```

Add tests for heartbeat key/arguments, release matching only the offered ride and restoring `IDLE`/`BUSY`/`OFFLINE` from the DB fallback, and accept setting `BUSY`.

- [ ] Run RED/GREEN:

```bash
npm run test -w api -- test/dispatch/presence.service.spec.ts
```

- [ ] Commit:

```bash
git add apps/api/src/redis apps/api/src/dispatch apps/api/test/dispatch
git commit -m "feat(api): add redis presence and atomic offer scripts"
```

---

## Task 5: PostGIS city service

**Files:**
- Create: `apps/api/src/cities/city.service.ts`
- Create: `apps/api/src/cities/cities.module.ts`
- Test: `apps/api/test/cities/city.service.spec.ts`

**Interfaces:**
- Produces:

```ts
export interface CityMatch {
  id: string;
  slug: string;
  name: string;
}

async resolve(latitude: number, longitude: number): Promise<CityMatch | null>
async require(latitude: number, longitude: number): Promise<CityMatch>
```

- [ ] Write the failing tests:

```ts
it("returns the smallest city containing the point", async () => {
  prisma.$queryRaw.mockResolvedValue([
    { id: "city-1", slug: "cairo", name: "Cairo" },
  ]);

  await expect(service.resolve(30.0444, 31.2357)).resolves.toEqual({
    id: "city-1",
    slug: "cairo",
    name: "Cairo",
  });
});

it("throws CITY_NOT_SUPPORTED outside every service area", async () => {
  prisma.$queryRaw.mockResolvedValue([]);
  await expect(service.require(0, 0)).rejects.toMatchObject({
    response: expect.objectContaining({ code: "CITY_NOT_SUPPORTED" }),
  });
});
```

- [ ] Implement:

```ts
const rows = await this.prisma.$queryRaw<CityMatch[]>`
  SELECT "id", "slug", "name"
  FROM "City"
  WHERE ST_Covers(
    "boundary",
    ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography
  )
  ORDER BY ST_Area("boundary") ASC
  LIMIT 1
`;
return rows[0] ?? null;
```

- [ ] `require` throws `new DomainException(422, "CITY_NOT_SUPPORTED", "This location is outside our service areas")`.

- [ ] Make `CitiesModule` export `CityService` and import `PrismaModule` only if it is not already global.

- [ ] Run RED/GREEN:

```bash
npm run test -w api -- test/cities/city.service.spec.ts
```

- [ ] Commit:

```bash
git add apps/api/src/cities apps/api/test/cities
git commit -m "feat(api): resolve service areas with postgis"
```

---

## Task 6: Socket.IO gateway, JWT handshake, and publisher

**Files:**
- Create: `apps/api/src/realtime/realtime.auth.ts`
- Create: `apps/api/src/realtime/realtime.gateway.ts`
- Create: `apps/api/src/realtime/realtime.module.ts`
- Test: `apps/api/test/realtime/realtime.gateway.spec.ts`

**Interfaces:**
- Produces: `/realtime` namespace.
- Produces: `RealtimeGateway.emitRideOffer`, `emitOfferClosed`, `emitRideNoDrivers`, `emitRideSearching`, `emitRideUpdated`.
- Produces: room joins `rider:<userId>` and `driver:<driverId>`.

- [ ] Implement `authenticateSocketToken(jwtService, token)`:

```ts
if (!token) throw new UnauthorizedException("Missing access token");
const payload = await jwtService.verifyAsync<JwtPayload>(token);
if (payload.type !== "access" || !payload.sub) {
  throw new UnauthorizedException("Invalid access token");
}
return { id: payload.sub, email: payload.email, role: payload.role };
```

- [ ] Implement `RealtimeGateway` with:

```ts
@WebSocketGateway({
  namespace: REALTIME_NAMESPACE,
  cors: { origin: process.env.WEB_ORIGIN ?? "http://localhost:3000", credentials: true },
})
export class RealtimeGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer() server: Server;
  // ...
}
```

- [ ] `handleConnection`:
  - Read `socket.handshake.auth?.token` or `Authorization: Bearer ...`.
  - Verify with `JwtService`.
  - Rider joins `rider:<userId>`.
  - Driver queries `prisma.driver.findUnique({ where: { userId }, select: { id: true } })`; if found, joins `driver:<driverId>` and stores it in `socket.data`.
  - On failure emit `auth:error` and `socket.disconnect(true)`.

- [ ] `afterInit(server)`:
  - `const pub = redis.duplicate(); const sub = redis.duplicate();`
  - `server.adapter(createAdapter(pub, sub));`
  - Keep both clients for `onModuleDestroy()` and quit them.

- [ ] Make `RealtimeModule` import `AuthModule` and `RedisModule`, and export `RealtimeGateway`. Do not create a second `JwtService` instance.

- [ ] Publisher methods:

```ts
emitRideOffer(driverId: string, offer: RideOfferPayload) {
  this.server.to(`driver:${driverId}`).emit(REALTIME_EVENTS.rideOffer, offer);
}

emitOfferClosed(driverId: string, payload: RideOfferClosedPayload) {
  this.server.to(`driver:${driverId}`).emit(REALTIME_EVENTS.offerClosed, payload);
}

emitRideNoDrivers(riderId: string, payload: RideNoDriversPayload) {
  this.server.to(`rider:${riderId}`).emit(REALTIME_EVENTS.rideNoDrivers, payload);
}

emitRideSearching(riderId: string, payload: RideSearchingPayload) {
  this.server.to(`rider:${riderId}`).emit(REALTIME_EVENTS.rideSearching, payload);
}

emitRideUpdated(riderId: string, driverId: string | null, payload: RideUpdatedPayload) {
  this.server.to(`rider:${riderId}`).emit(REALTIME_EVENTS.rideUpdated, payload);
  if (driverId) {
    this.server.to(`driver:${driverId}`).emit(REALTIME_EVENTS.rideUpdated, payload);
  }
}
```

- [ ] Write tests for:
  - valid token returns `{ id, email, role }`;
  - refresh token is rejected;
  - rider joins `rider:user-1`;
  - driver joins `driver:driver-1`;
  - publisher calls `server.to(room).emit(event, payload)`.

- [ ] Run RED/GREEN:

```bash
npm run test -w api -- test/realtime/realtime.gateway.spec.ts
```

- [ ] Commit:

```bash
git add apps/api/src/realtime apps/api/test/realtime
git commit -m "feat(api): add authenticated realtime gateway"
```

---

## Task 7: Dispatch service and sequential offer creation

**Files:**
- Create: `apps/api/src/dispatch/dispatch.service.ts`
- Modify: `apps/api/src/dispatch/dispatch.module.ts`
- Test: `apps/api/test/dispatch/dispatch.service.spec.ts`

**Interfaces:**
- Produces:

```ts
import type { OfferClosedReason } from "@repo/shared";

async dispatchRide(rideId: string): Promise<void>
async resolveOffer(offerId: string, reason: OfferClosedReason): Promise<boolean>
```

- [ ] Add `private readonly logger = new Logger(DispatchService.name)` for post-commit cleanup failures.

- [ ] Add `DispatchService` to `DispatchModule` providers/exports and import `RealtimeModule` so the service can emit offers and closures.

- [ ] Implement `dispatchRide(rideId)`:

1. Acquire `lock:ride:<rideId>` with `SET key token PX 5000 NX`. Return if not acquired.
2. Load the ride: id, riderId, cityId, status, driverId, pickup, dropoff, estimated distance/duration/fare, requestedAt, dispatchExhaustedAt.
3. Return if status is not `REQUESTED`, `driverId` is not null, or `dispatchExhaustedAt` is set.
4. If `cityId` is null, resolve the pickup city, persist it, and return if unsupported.
5. Find the unresolved offer:
   - If one exists and `expiresAt > now`, return.
   - If one exists and is expired, call `resolveOffer(offer.id, "EXPIRED")` and return; the scheduler will dispatch next tick.
6. Fetch candidates with `presence.candidates(cityId, pickupLat, pickupLng, MAX_DISPATCH_CANDIDATES)`.
7. Fetch all `RideOffer` driver ids for this `rideId` and exclude them. The unique `(rideId, driverId)` row means a driver is never offered the same ride twice; if the fare changes, the ride advances through the remaining candidates instead of reusing the old offer row.
8. Fetch driver rows for candidate ids where `status: "IDLE"`, `isAvailable: true`, `cityId` equals the ride's city, and the vehicle is approved. Keep only those ids. The `isAvailable` check is a compatibility guard while older transitions still update the legacy booleans; the `cityId` equality enforces strict city-only matching even if a stale GEO member remains.
9. For each remaining candidate in distance order:
   - Acquire `lock:driver:<driverId>` (best-effort; if not acquired, continue).
   - `presence.claimOffer(driverId, cityId, rideId)`.
   - If claim fails, release driver lock and continue.
   - Create the `RideOffer` row:
     ```ts
     const shownAt = new Date();
     const expiresAt = new Date(shownAt.getTime() + OFFER_TTL_MS);
     const offer = await prisma.rideOffer.create({
       data: {
         rideId,
         driverId,
         fareAtOffer: ride.estimatedFare,
         shownAt,
         expiresAt,
       },
     });
     ```
   - If creation fails, call `presence.releaseOffer(driverId, rideId)` and release the driver lock. On a unique-constraint conflict, continue to the next candidate; on any other error, rethrow after cleanup.
   - Build and emit `RideOfferPayload`.
   - Release the driver lock in a `finally` block, then return.
10. If no candidate succeeds, update the ride:
    ```ts
    await prisma.ride.updateMany({
      where: { id: rideId, status: "REQUESTED", driverId: null, dispatchExhaustedAt: null },
      data: { dispatchExhaustedAt: new Date() },
    });
    ```
    Emit `ride:no-drivers` to `rider:<riderId>`.
11. Release the ride lock in `finally` with a compare-and-delete Lua script.

- [ ] `resolveOffer(offerId, reason)`:
  - Load the offer and driver/ride city/location.
  - Map the wire reason to the DB enum: `REJECTED` stays `REJECTED`; `EXPIRED`, `FARE_CHANGED`, `RIDE_CANCELLED`, and `DRIVER_OFFLINE` resolve as `EXPIRED`.
  - `updateMany({ where: { id: offerId, resolution: null }, data: { resolution: mappedResolution, resolvedAt: new Date() } })`.
  - If count is zero, return false.
  - Best-effort `presence.releaseOffer(driverId, rideId)` in `try/catch` and log a failure; the scheduler reconciles an orphan `OFFERED` state.
  - Emit `offer:closed` with the original wire reason.
  - Return true.

- [ ] `RideOfferPayload` mapping:

```ts
{
  rideId: ride.id,
  fare: ride.estimatedFare.toFixed(2),
  pickup: mapPlace(ride.pickupLatitude, ride.pickupLongitude, ride.pickupAddress),
  dropoff: mapPlace(ride.dropoffLatitude, ride.dropoffLongitude, ride.dropoffAddress),
  estimatedDistance: ride.estimatedDistance.toFixed(2),
  estimatedDuration: ride.estimatedDuration,
  distanceToPickupKm: Number(distanceKm.toFixed(2)),
  requestedAt: ride.requestedAt.toISOString(),
  shownAt: offer.shownAt.toISOString(),
  expiresAt: offer.expiresAt.toISOString(),
}
```

- [ ] Write failing tests, using driver fixtures with explicit `status` values:
  - dispatches the nearest eligible driver and creates a 15-second offer;
  - emits `ride:offer` with the ride details and server `expiresAt`;
  - skips a candidate whose Redis claim fails and tries the next;
  - queries only the ride's `geo:<cityId>` and never matches a driver in another city;
  - excludes a driver with any prior offer for the ride, including one at an older fare;
  - excludes a driver whose DB status is not `IDLE` or whose compatibility `isAvailable` flag is false;
  - excludes a driver without an approved vehicle;
  - does not dispatch a ride that already has an active offer;
  - sets `dispatchExhaustedAt` and emits `ride:no-drivers` when there are no candidates;
  - does not dispatch when the ride is accepted/cancelled;
  - releases the ride lock even when the offer row creation throws.

- [ ] Run RED/GREEN:

```bash
npm run test -w api -- test/dispatch/dispatch.service.spec.ts
```

- [ ] Commit:

```bash
git add apps/api/src/dispatch/dispatch.service.ts apps/api/src/dispatch/dispatch.module.ts apps/api/test/dispatch/dispatch.service.spec.ts
git commit -m "feat(api): sequentially dispatch rides with redis geo"
```

---

## Task 8: Scheduler for offer expiry, recovery, and stale presence

**Files:**
- Create: `apps/api/src/dispatch/dispatch.scheduler.ts`
- Modify: `apps/api/src/dispatch/dispatch.module.ts`
- Test: `apps/api/test/dispatch/dispatch.scheduler.spec.ts`

**Interfaces:**
- Produces: `sweepOnce(): Promise<void>` for tests and manual recovery.
- Produces: a `setInterval` loop started in `onModuleInit` every 1 second; presence sweep every 10 ticks.
- Produces: recovery of `REQUESTED` rides with no active offer.
- Consumes: `ConfigService`; reads `RIDE_REQUEST_TTL_SECONDS` with a 300-second default and converts it to milliseconds.
- Consumes: `RedisService.tryLock`/`unlock` and `driverLockKey` so reconciliation never races an in-flight dispatch claim.

- [ ] `sweepOnce()` runs in this order:

1. **Expire overdue offers**
   - Find unresolved `RideOffer` rows with `expiresAt <= now`, take 100.
   - For each, `resolveOffer(offer.id, "EXPIRED")`.
   - If the offer's ride is still `REQUESTED` and has no driver, call `dispatchRide(rideId)`.
2. **Expire offers for rides that are no longer searching**
   - Find unresolved offers whose ride status is not `REQUESTED` or whose ride has a driver.
   - Resolve them as `EXPIRED` and release the driver.
3. **Reconcile orphan offer keys**
   - `SCAN` with `MATCH driver:*:offer COUNT 100` (use `scanStream` or a cursor loop; do not call `KEYS`).
   - For each key, parse the driver id and read the ride id value.
   - Look up the unresolved `RideOffer` for that driver/ride. If no unresolved row exists, or its `expiresAt <= now`, acquire `lock:driver:<driverId>` with a short TTL before calling `presence.releaseOffer(driverId, rideId)`; if the lock is held, skip this driver until the next tick. Release the lock in `finally`.
   - This recovers a crash after the Lua claim but before the `RideOffer` row was created without clearing an offer whose dispatch is still creating its DB row.
4. **Recover interrupted dispatch**
   - Find up to 25 rides with `status: "REQUESTED"`, `driverId: null`, `dispatchExhaustedAt: null`, and `requestedAt >= now - rideRequestTtlMs`.
   - Skip rides with an unresolved offer whose `expiresAt > now`.
   - Call `dispatchRide(rideId)` for the rest.
5. **Presence sweep every 10 ticks**
   - Find drivers with `cityId` or `status != OFFLINE`, including their `status`, `cityId`, coordinates, and active-ride count. Including `OFFLINE` drivers repairs a failed offline cleanup.
   - For each, read `presence.currentStatus(driverId)`.
   - If the key is missing:
     - If active rides exist, write `BUSY` back to Redis with a fresh TTL and remove from GEO; never mark the driver offline.
     - Otherwise update `Driver` to `OFFLINE`, `isOnline: false`, `isAvailable: false` and remove from GEO.
   - If the key exists, reconcile it with the database. Acquire `lock:driver:<driverId>` with a short TTL before any branch that writes Redis state or DB status; if the lock is held, skip the driver until the next tick. Release it in `finally`. This prevents a sweep from overwriting a concurrent `IDLE → OFFERED` claim or an accept cleanup.
     - DB `BUSY` + Redis `OFFERED` (with or without an offer key) → set Redis `BUSY`, delete the offer key, remove from GEO.
     - DB `BUSY` + Redis `IDLE` → set Redis `BUSY`, remove from GEO.
     - DB `IDLE` + no active ride + no `cityId` → update DB `OFFLINE`, delete the status/offer keys, and remove from GEO; an `IDLE` driver must always belong to a city.
     - DB `IDLE` + no active ride + Redis `BUSY` → set Redis `IDLE`, add to GEO if city/coordinates exist.
     - DB `IDLE` + Redis `OFFERED` + no unresolved DB offer → delete any orphan offer key, set Redis `IDLE`, and add to GEO if city/coordinates exist; this clears a stuck `OFFERED` after a crash or Redis restart.
     - DB `IDLE` + Redis `OFFERED` + an unresolved DB offer → leave it alone; the offer-expiry step owns that transition.
     - DB `OFFLINE` → delete the status/offer keys and remove from GEO.

- [ ] Guard against overlapping ticks:

```ts
private running = false;

async sweepOnce() {
  if (this.running) return;
  this.running = true;
  try {
    // ...
  } finally {
    this.running = false;
  }
}

onModuleInit() {
  this.timer = setInterval(() => void this.sweepOnce(), DISPATCH_TICK_MS);
  this.timer.unref?.();
}

onModuleDestroy() {
  if (this.timer) clearInterval(this.timer);
}
```

- [ ] Write failing tests:
  - expires only unresolved offers whose deadline passed;
  - releases the driver and dispatches the next candidate after expiry;
  - recovers an orphan `driver:<id>:offer` key with no `RideOffer` row within one sweep;
  - does not clear an in-progress offer while the driver dispatch lock is held;
  - recovers a `REQUESTED` ride with no active offer;
  - does not recover a ride with an unexpired offer;
  - does not recover a ride with `dispatchExhaustedAt`;
  - marks a stale idle driver offline and removes them from GEO;
  - removes an already-offline driver that was left in GEO after a failed cleanup;
  - leaves a driver with an active ride `BUSY` and does not mark them offline;
  - reconciles DB `BUSY` with Redis `OFFERED` after a failed post-accept cleanup and deletes the stale offer key;
  - restores a DB `IDLE` driver to Redis `IDLE`/GEO after a failed completion cleanup;
  - marks a DB `IDLE` driver with no `cityId` `OFFLINE`;
  - clears a stuck Redis `OFFERED` status when the DB has no unresolved offer;
  - does not clear a legitimate Redis `OFFERED` status while its DB offer is still unresolved;
  - a thrown error in one ride does not stop the rest of the sweep (catch per ride).

- [ ] Run RED/GREEN:

```bash
npm run test -w api -- test/dispatch/dispatch.scheduler.spec.ts
```

- [ ] Commit:

```bash
git add apps/api/src/dispatch/dispatch.scheduler.ts apps/api/src/dispatch/dispatch.module.ts apps/api/test/dispatch/dispatch.scheduler.spec.ts
git commit -m "feat(api): recover and expire dispatch offers"
```

---

## Task 9: Create rides with a city and start dispatch

**Files:**
- Modify: `apps/api/src/rides/rides.service.ts`
- Modify: `apps/api/src/rides/rides.module.ts`
- Test: `apps/api/test/rides/rides.service.spec.ts`

**Interfaces:**
- Consumes: `CityService.require`, `DispatchService.dispatchRide`.
- Produces: new rides include `cityId`; dispatch starts after the create transaction commits.

- [ ] Add `CityService` and `DispatchService` to `RidesService` constructor, and add `private readonly logger = new Logger(RidesService.name)`.

- [ ] In `createRide`, resolve the city before the transaction:

```ts
const city = await this.cities.require(
  dto.pickup.latitude,
  dto.pickup.longitude,
);
```

- [ ] Persist `cityId: city.id` in `tx.ride.create`.

- [ ] After the transaction and before returning:

```ts
void this.dispatch.dispatchRide(ride.id).catch((error) => {
  this.logger.error(`Initial dispatch failed for ride ${ride.id}`, error);
});
```

- [ ] Update `RidesModule` imports:

```ts
imports: [CitiesModule, DispatchModule]
```

- [ ] Write failing tests:
  - createRide persists the resolved city id;
  - an unsupported pickup returns `CITY_NOT_SUPPORTED` and does not create a ride;
  - a successful create triggers `dispatchRide(ride.id)`;
  - a dispatch failure is logged and does not fail the HTTP request.

- [ ] Run RED/GREEN:

```bash
npm run test -w api -- test/rides/rides.service.spec.ts -t "createRide"
```

- [ ] Commit:

```bash
git add apps/api/src/rides apps/api/test/rides/rides.service.spec.ts
git commit -m "feat(api): create rides inside postgis service areas and start dispatch"
```

---

## Task 10: Atomic accept transaction

**Files:**
- Modify: `apps/api/src/rides/rides.service.ts`
- Modify: `apps/api/src/rides/rides.module.ts`
- Modify: `apps/api/src/rides/dto/ride.schemas.ts`
- Test: `apps/api/test/rides/rides.service.spec.ts`

**Interfaces:**
- Consumes: `PresenceService`, `RealtimeGateway`, `Driver.status`, `RideOffer`.
- Produces: `acceptRide` reserves `Driver`, `Ride`, and `RideOffer` in one Postgres transaction.

- [ ] Make `expectedFare` required in `acceptRideSchema` (`z.number().positive()`); remove the `.default({})`/optional behavior so API and UI always compare the displayed fare.

- [ ] Inject `PresenceService` and `RealtimeGateway` into `RidesService`, and add `RealtimeModule` to `RidesModule` imports (it already imports `DispatchModule` from Task 9).

- [ ] Update the `driverRow` fixture in `apps/api/test/rides/rides.service.spec.ts` to default to `status: "IDLE"` and derive the status from boolean overrides, so the new accept transaction and the existing ride tests share coherent driver rows.

- [ ] Replace the current accept implementation with this transaction shape:

```ts
async acceptRide(userId: string, rideId: string, expectedFare?: number): Promise<Ride> {
  const driver = await this.prisma.driver.findUnique({
    where: { userId },
    select: {
      id: true,
      status: true,
      cityId: true,
      vehicle: { select: { approvalStatus: true } },
    },
  });

  if (!driver) throw new DomainException(404, "DRIVER_PROFILE_NOT_FOUND", "Driver profile not found");
  if (driver.status !== "IDLE" || driver.vehicle?.approvalStatus !== "APPROVED") {
    throw new DomainException(409, "DRIVER_NOT_AVAILABLE", "Driver is not available to accept a ride");
  }

  const ride = await this.prisma.$transaction(async (tx) => {
    const requestedRide = await tx.ride.findUnique({
      where: { id: rideId },
      select: {
        id: true,
        status: true,
        driverId: true,
        estimatedFare: true,
        cityId: true,
        riderId: true,
      },
    });

    if (!requestedRide) throw new DomainException(404, "RIDE_NOT_FOUND", "Ride not found");
    if (requestedRide.status !== "REQUESTED" || requestedRide.driverId !== null) {
      throw new DomainException(409, "RIDE_NOT_AVAILABLE", "This ride is no longer available");
    }

    const offer = await tx.rideOffer.findUnique({
      where: { rideId_driverId: { rideId, driverId: driver.id } },
    });

    if (!offer) throw new DomainException(409, "RIDE_OFFER_NOT_FOUND", "Ride offer not found");
    if (offer.resolution) throw new DomainException(409, "RIDE_OFFER_UNAVAILABLE", "This ride offer is no longer available");
    if (offer.expiresAt <= new Date()) throw new DomainException(409, "RIDE_OFFER_EXPIRED", "This ride offer has expired");
    if (
      expectedFare === undefined ||
      !offer.fareAtOffer.equals(expectedFare) ||
      !requestedRide.estimatedFare.equals(expectedFare)
    ) {
      throw new DomainException(409, "RIDE_OFFER_CHANGED", "The fare changed. Review the new offer before accepting.");
    }

    const reservedDriver = await tx.driver.updateMany({
      where: { id: driver.id, status: "IDLE" },
      data: { status: "BUSY", isOnline: true, isAvailable: false },
    });

    if (reservedDriver.count === 0) {
      throw new DomainException(409, "DRIVER_NOT_AVAILABLE", "Driver is not available to accept a ride");
    }

    const reservedRide = await tx.ride.updateMany({
      where: { id: rideId, status: "REQUESTED", driverId: null },
      data: {
        driverId: driver.id,
        status: "ACCEPTED",
        acceptedAt: new Date(),
        dispatchExhaustedAt: null,
      },
    });

    if (reservedRide.count === 0) {
      throw new DomainException(409, "RIDE_NOT_AVAILABLE", "This ride is no longer available");
    }

    const resolved = await tx.rideOffer.updateMany({
      where: { id: offer.id, resolution: null },
      data: { resolution: "ACCEPTED", resolvedAt: new Date() },
    });

    if (resolved.count === 0) {
      throw new DomainException(409, "RIDE_OFFER_UNAVAILABLE", "This ride offer is no longer available");
    }

    return tx.ride.findUniqueOrThrow({
      where: { id: rideId },
      include: driverRideInclude,
    });
  });

  try {
    await this.presence.acceptOffer(driver.id, rideId);
    if (driver.cityId) {
      await this.presence.removeFromGeo(driver.cityId, driver.id);
    }
  } catch (error) {
    // Postgres is authoritative. A Redis outage must not turn a committed
    // acceptance into a client-visible failure; the scheduler reconciles it.
    this.logger.error(
      `Presence cleanup failed after accepting ride ${rideId} for driver ${driver.id}`,
      error,
    );
  }

  this.realtime.emitRideUpdated(ride.riderId, driver.id, {
    rideId,
    status: "ACCEPTED",
  });

  return mapRide(ride);
}
```

- [ ] Wrap the transaction in a `try/catch` for Prisma unique-constraint errors. If the error is a unique violation on an active-ride or active-offer index, throw `409 DRIVER_NOT_AVAILABLE` or `409 RIDE_NOT_AVAILABLE` rather than a 500. The conditional updates should make this path unreachable, but the indexes are the final guard.

- [ ] Do not hold a Redis lock across this transaction. Redis cleanup is after commit and is best effort; the scheduler reconciles stale presence.

- [ ] Write failing tests:
  - success reserves the driver with `status: "IDLE"`, reserves the ride, and resolves the offer;
  - a driver that is already `BUSY` is rejected before the ride update;
  - a ride that is already accepted is rejected and the driver update rolls back;
  - an expired offer, missing expected fare, mismatched fare, resolved offer, or missing offer is rejected;
  - `presence.acceptOffer` is called after a successful commit;
  - a `presence.acceptOffer` rejection after commit does not reject the API call and is logged; the accepted ride remains committed and the scheduler can repair Redis;
  - a second concurrent accept simulated with `updateMany` count 0 cannot succeed.

- [ ] Run RED/GREEN:

```bash
npm run test -w api -- test/rides/rides.service.spec.ts -t "acceptRide"
```

- [ ] Commit:

```bash
git add apps/api/src/rides apps/api/test/rides/rides.service.spec.ts
git commit -m "feat(api): atomically reserve drivers and rides on accept"
```

---

## Task 11: Decline and timeout release

**Files:**
- Modify: `apps/api/src/rides/rides.service.ts`
- Modify: `apps/api/src/rides/rides.controller.ts` (no route change)
- Test: `apps/api/test/rides/rides.service.spec.ts`

**Interfaces:**
- Consumes: `DispatchService.resolveOffer`.
- Produces: decline resolves the offer, returns the driver to `IDLE`, and starts the next dispatch pass.

- [ ] Rewrite `declineOffer`:

```ts
async declineOffer(
  userId: string,
  rideId: string,
  reason: DeclineRideOfferInput["reason"],
): Promise<void> {
  const driver = await this.requireDriverId(this.prisma, userId);
  const offer = await this.prisma.rideOffer.findUnique({
    where: { rideId_driverId: { rideId, driverId: driver.id } },
    select: { id: true, resolution: true },
  });

  if (!offer) {
    throw new DomainException(404, "RIDE_OFFER_NOT_FOUND", "Ride offer not found");
  }

  const resolved = await this.dispatch.resolveOffer(offer.id, reason);
  if (!resolved) {
    return;
  }

  void this.dispatch.dispatchRide(rideId).catch((error) => {
    this.logger.error(`Dispatch after decline failed for ride ${rideId}`, error);
  });
}
```

- [ ] `resolveOffer` in Task 7 handles the DB resolution, Redis release, GEO re-add, and `offer:closed` event. It is idempotent: an already resolved offer returns `false` and does not throw.

- [ ] Write failing tests:
  - a decline marks `REJECTED`, calls `resolveOffer`, and triggers the next dispatch;
  - an already resolved offer is a no-op;
  - an unknown offer returns `RIDE_OFFER_NOT_FOUND`;
  - `EXPIRED` is accepted as a reason and marks `EXPIRED`.

- [ ] Run RED/GREEN:

```bash
npm run test -w api -- test/rides/rides.service.spec.ts -t "declineOffer"
```

- [ ] Commit:

```bash
git add apps/api/src/rides/rides.service.ts apps/api/test/rides/rides.service.spec.ts
git commit -m "feat(api): release drivers and advance dispatch on decline or timeout"
```

---

## Task 12: Cancel, fare change, retry, and active dispatch state

**Files:**
- Modify: `apps/api/src/rides/rides.service.ts`
- Modify: `apps/api/src/rides/rides.controller.ts`
- Modify: `apps/api/src/rides/rides.types.ts`
- Modify: `apps/api/test/rides/rides.service.spec.ts`

**Interfaces:**
- Produces: `POST /rides/:rideId/retry-dispatch` (RIDER).
- Produces: `ActiveRideResponse.dispatchState`.
- Produces: cancel/fare changes invalidate the current offer and release the driver.

- [ ] Add `DispatchState` and update `ActiveRideResponse` in `rides.types.ts`:

```ts
export type DispatchState = "SEARCHING" | "NO_DRIVERS";

export interface ActiveRideResponse {
  ride: Ride | null;
  dispatchState: DispatchState | null;
}
```

- [ ] Update `getActiveRide`:

```ts
const dispatchState =
  ride?.status === "REQUESTED"
    ? ride.dispatchExhaustedAt
      ? "NO_DRIVERS"
      : "SEARCHING"
    : null;

return { ride: ride ? mapRide(ride) : null, dispatchState };
```

- [ ] Update `cancelRide` inside the transaction:
  - select the unresolved offer and assigned driver;
  - update the ride to `CANCELLED`;
  - resolve the unresolved offer as `EXPIRED`;
  - if an assigned driver exists and the ride was `ACCEPTED`, set `Driver.status = "IDLE"`, `isOnline: true`, `isAvailable: true` (only if the driver was online); otherwise leave the driver unchanged;
  - after commit, release the offer (`presence.releaseOffer`) or, when the assigned driver was online, re-add that driver to GEO (`presence.setIdle` using the driver's city/coordinates); wrap this Redis cleanup in `try/catch` so a committed cancellation still succeeds and the scheduler can repair;
  - emit `offer:closed` with `RIDE_CANCELLED` when an offer was open;
  - emit `ride:updated` with `CANCELLED`.

- [ ] Update `updateFare` inside the transaction:
  - update the fare with the existing conditional `REQUESTED` guard;
  - set `dispatchExhaustedAt: null`;
  - resolve any unresolved offer as `EXPIRED`;
  - after commit, release the offer best-effort and emit `offer:closed` with `FARE_CHANGED`;
  - call `dispatchRide(rideId)`.

- [ ] Update `completeRide` after the existing completion transaction:
  - inside the transaction, load the assigned driver and set `Driver.status = "IDLE"`, `isOnline: true`, `isAvailable: true` when the driver was not offline;
  - after commit, if the driver has a `cityId` and coordinates, call `presence.setIdle(driver.id, driver.cityId, latitude, longitude)` best-effort so the driver is immediately eligible for new rides; heartbeat/scheduler repairs a failed call;
  - emit `ride:updated` with `COMPLETED`;
  - keep the existing payment/earnings logic unchanged.

- [ ] Add `retryDispatch`:

```ts
async retryDispatch(userId: string, rideId: string): Promise<ActiveRideResponse> {
  const updated = await this.prisma.ride.updateMany({
    where: { id: rideId, riderId: userId, status: "REQUESTED" },
    data: { dispatchExhaustedAt: null },
  });

  if (updated.count === 0) {
    throw new DomainException(409, "INVALID_RIDE_STATUS", "This ride is no longer searching");
  }

  const ride = await this.prisma.ride.findUniqueOrThrow({
    where: { id: rideId },
    include: driverRideInclude,
  });

  this.realtime.emitRideSearching(ride.riderId, { rideId });
  void this.dispatch.dispatchRide(rideId).catch((error) => {
    this.logger.error(`Retry dispatch failed for ride ${rideId}`, error);
  });

  return { ride: mapRide(ride), dispatchState: "SEARCHING" };
}
```

- [ ] Add the controller route before `:rideId` routes:

```ts
@Post(":rideId/retry-dispatch")
@HttpCode(HttpStatus.OK)
@Roles("RIDER")
retryDispatch(
  @CurrentUser() user: AuthUser,
  @Param("rideId", new ParseUUIDPipe()) rideId: string,
): Promise<ActiveRideResponse> {
  return this.ridesService.retryDispatch(user.id, rideId);
}
```

- [ ] Write failing tests:
  - `getActiveRide` returns `SEARCHING` for a fresh requested ride;
  - `getActiveRide` returns `NO_DRIVERS` when `dispatchExhaustedAt` is set;
  - retry clears exhaustion, emits `ride:searching`, and calls `dispatchRide`;
  - retry rejects a non-search ride;
  - cancel expires an open offer and releases the driver;
  - cancel of an accepted ride returns the driver to `IDLE` and GEO;
  - completing a ride sets the driver back to `IDLE` and re-adds them to GEO;
  - fare change expires the offer, emits `FARE_CHANGED`, clears exhaustion, and dispatches.

- [ ] Run RED/GREEN:

```bash
npm run test -w api -- test/rides/rides.service.spec.ts -t "retryDispatch|cancelRide|updateFare|getActiveRide"
```

- [ ] Commit:

```bash
git add apps/api/src/rides apps/api/test/rides/rides.service.spec.ts
git commit -m "feat(api): add rider retry and dispatch reset paths"
```

---

## Task 13: Driver status, location city, and heartbeat

**Files:**
- Modify: `apps/api/src/drivers/dto/update-status.schema.ts`
- Modify: `apps/api/src/drivers/drivers.service.ts`
- Modify: `apps/api/src/drivers/drivers.controller.ts`
- Modify: `apps/api/src/drivers/drivers.module.ts`
- Test: `apps/api/test/drivers/drivers.service.spec.ts`

**Interfaces:**
- Produces: `UpdateDriverStatusInput` with optional `latitude`/`longitude`.
- Produces: `POST /drivers/me/heartbeat`.
- Produces: `DriverService.heartbeat(userId): Promise<{ status: string }>`.
- Produces: location updates synchronize `cityId` and GEO membership.

- [ ] Extend the status schema:

```ts
export const updateDriverStatusSchema = z
  .object({
    isOnline: z.boolean().optional(),
    isAvailable: z.boolean().optional(),
    latitude: z.number().min(-90).max(90).optional(),
    longitude: z.number().min(-180).max(180).optional(),
  })
  .refine(
    (data) =>
      data.isOnline !== undefined ||
      data.isAvailable !== undefined ||
      data.latitude !== undefined ||
      data.longitude !== undefined,
    { message: "Provide at least one field to update" },
  )
  .refine(
    (data) =>
      (data.latitude === undefined) === (data.longitude === undefined),
    { message: "Provide both latitude and longitude" },
  );
```

- [ ] Implement `updateStatus` behavior:

| Request | Result |
| --- | --- |
| `isOnline: false` and no active ride | Load any open offer, set `OFFLINE`, `isOnline: false`, `isAvailable: false`, then resolve the offer, remove from GEO, and dispatch the next candidate. |
| `isOnline: false` with `ACCEPTED`/`IN_PROGRESS` ride | `409 DRIVER_HAS_ACTIVE_RIDE`; do not touch the ride. |
| `isOnline: true` with approved vehicle and resolvable location | Set `IDLE`, `isOnline: true`, `isAvailable: true`, persist `cityId`, add to GEO. |
| `isOnline: true` without coordinates and no stored coordinates | `409 LOCATION_REQUIRED`. |
| `isOnline: true` outside every city | `422 CITY_NOT_SUPPORTED`. |
| `isAvailable: false` while online and no active ride | Set `BUSY`, remove from GEO, keep `isOnline: true`. |
| `isAvailable: true` while online and no active ride | Set `IDLE`, keep both booleans true, and add to GEO. |
| active ride exists | Status must remain `BUSY`; reject attempts to go `IDLE`. |

- [ ] When `latitude`/`longitude` are provided to `updateStatus`, persist `currentLatitude`, `currentLongitude`, and `lastLocationUpdate` in the same update, and use those values for city resolution and GEO.

- [ ] Persist `Driver.status` in every `updateStatus` branch and keep `isOnline`/`isAvailable` synchronized with it: `OFFLINE` → both false, `IDLE` → both true, `BUSY` → `isOnline: true`, `isAvailable: false`.

- [ ] If the driver is currently `OFFERED` in Redis, do not overwrite it with `IDLE` or `BUSY` and do not add them to GEO. Only an offline transition may resolve the offer; other status changes should leave the offer intact until it resolves.

- [ ] For an offline transition, load the open offer, commit the DB `OFFLINE` update, then call `dispatch.resolveOffer(offer.id, "DRIVER_OFFLINE")` and `dispatchRide` for the ride. Resolving after the DB update prevents the driver from being re-added to GEO during the transition. If Redis cleanup fails, the scheduler repairs it.

- [ ] Implement `updateLocation`:
  - resolve `city = await this.cities.resolve(lat, lng)`;
  - read the current Redis status (or offer key) before deciding GEO membership; the DB status is still `IDLE` while a driver is `OFFERED`; if the Redis key is missing, fall back to the DB status;
  - update `currentLatitude`, `currentLongitude`, `lastLocationUpdate`, and `cityId: city?.id ?? null`;
  - if the Redis status is `IDLE` and a city exists, remove from the old city GEO and add to the new city GEO;
  - if the Redis status is `BUSY` or `OFFERED`, remove from the old city GEO and do not add;
  - if the driver is outside every city and has no active ride, remove from the old city GEO and set `Driver.status = "OFFLINE"`, `isOnline: false`, `isAvailable: false`; this enforces the rule that an `IDLE` driver cannot exist outside a service area;
  - if the driver is outside every city while on an active ride, keep `BUSY` and do not disrupt the ride;
  - return the existing `DriverLocation` shape.

- [ ] Implement `heartbeat`:

```ts
async heartbeat(userId: string): Promise<{ status: string }> {
  const driver = await this.requireDriver(userId);
  if (driver.status === "OFFLINE") {
    return { status: "OFFLINE" };
  }

  const current = await this.presence.heartbeat(driver.id, driver.status);
  if (current === "IDLE" && driver.cityId && driver.currentLatitude !== null && driver.currentLongitude !== null) {
    await this.presence.addToGeo(driver.cityId, driver.id, driver.currentLatitude.toNumber(), driver.currentLongitude.toNumber());
  } else if (driver.cityId) {
    await this.presence.removeFromGeo(driver.cityId, driver.id);
  }

  return { status: current ?? driver.status };
}
```

- [ ] Add the controller route before `:driverId` routes:

```ts
@Post("me/heartbeat")
@HttpCode(HttpStatus.OK)
@Roles("DRIVER")
heartbeat(@CurrentUser() user: AuthUser): Promise<{ status: string }> {
  return this.driversService.heartbeat(user.id);
}
```

- [ ] Inject `CityService`, `PresenceService`, `RealtimeGateway`, and `DispatchService` into `DriversService`, and add `CitiesModule`, `DispatchModule`, and `RealtimeModule` to `DriversModule`.

- [ ] Write failing tests:
  - going online with coordinates persists `cityId`, `status: "IDLE"`, and adds to GEO;
  - a status update with only one of latitude/longitude is rejected;
  - going online outside all cities returns `CITY_NOT_SUPPORTED`;
  - going offline with an active ride returns `DRIVER_HAS_ACTIVE_RIDE`;
  - going offline with an open offer resolves it and dispatches the next candidate;
  - location update sets city and syncs GEO for an `IDLE` driver;
  - location update for an `OFFERED` or `BUSY` driver does not add them to GEO;
  - location update outside a city clears `cityId`, removes from GEO, and marks an idle driver `OFFLINE`;
  - location update outside a city does not disrupt an active ride's `BUSY` state;
  - heartbeat preserves `OFFERED`/`BUSY` and refreshes the TTL;
  - heartbeat for an offline driver makes no Redis call.

- [ ] Run RED/GREEN:

```bash
npm run test -w api -- test/drivers/drivers.service.spec.ts -t "status|location|heartbeat"
```

- [ ] Commit:

```bash
git add apps/api/src/drivers apps/api/test/drivers/drivers.service.spec.ts
git commit -m "feat(api): add driver presence heartbeat and city location"
```

---

## Task 14: Driver current offer endpoint and removal of driver-initiated offers

**Files:**
- Modify: `apps/api/src/drivers/drivers.service.ts`
- Modify: `apps/api/src/drivers/drivers.controller.ts`
- Modify: `apps/api/src/drivers/drivers.types.ts`
- Modify: `apps/api/src/rides/rides.service.ts`
- Modify: `apps/api/src/rides/rides.controller.ts`
- Modify: `apps/api/src/rides/rides.types.ts`
- Test: `apps/api/test/drivers/drivers.service.spec.ts`
- Test: `apps/api/test/rides/rides.service.spec.ts`

**Interfaces:**
- Produces: `GET /drivers/me/offer`.
- Produces: `DriverService.getCurrentOffer(userId): Promise<DriverOfferResponse>` where `DriverOfferResponse` is `{ offer: RideOfferPayload | null }`.
- Consumes: `DriverOfferResponse` from `apps/api/src/drivers/drivers.types.ts` (defined in Task 3).
- Removes: `POST /rides/:rideId/offer` and `RidesService.openOffer`.

- [ ] Implement `getCurrentOffer`:

```ts
async getCurrentOffer(userId: string): Promise<DriverOfferResponse> {
  const driver = await this.requireDriver(userId);
  const offer = await this.prisma.rideOffer.findFirst({
    where: {
      driverId: driver.id,
      resolution: null,
      expiresAt: { gt: new Date() },
      ride: { status: "REQUESTED", driverId: null },
    },
    orderBy: { shownAt: "desc" },
    include: { ride: true },
  });

  if (!offer) return { offer: null };

  return {
    offer: {
      rideId: offer.rideId,
      fare: offer.fareAtOffer.toFixed(2),
      pickup: mapPlace(offer.ride.pickupLatitude, offer.ride.pickupLongitude, offer.ride.pickupAddress),
      dropoff: mapPlace(offer.ride.dropoffLatitude, offer.ride.dropoffLongitude, offer.ride.dropoffAddress),
      estimatedDistance: offer.ride.estimatedDistance.toFixed(2),
      estimatedDuration: offer.ride.estimatedDuration,
      distanceToPickupKm: this.distanceFromDriver(driver, offer.ride),
      requestedAt: offer.ride.requestedAt.toISOString(),
      shownAt: offer.shownAt.toISOString(),
      expiresAt: offer.expiresAt.toISOString(),
    },
  };
}
```

`distanceFromDriver` uses `haversineKm` when the driver has coordinates, otherwise `0`.

- [ ] Add the controller route before `:driverId`:

```ts
@Get("me/offer")
@Roles("DRIVER")
getCurrentOffer(@CurrentUser() user: AuthUser): Promise<DriverOfferResponse> {
  return this.driversService.getCurrentOffer(user.id);
}
```

- [ ] Remove `openOffer` from `RidesService`, remove the `POST :rideId/offer` controller route, remove `RideOfferWindow` if it becomes unused, and remove the `mapRideOfferWindow` helper.

- [ ] Write failing tests:
  - current offer returns `{ offer: ... }` with the full payload and distance to pickup;
  - no offer returns `{ offer: null }`;
  - an expired offer is not returned;
  - an offer whose ride is no longer `REQUESTED` or already has a driver is not returned;
  - an offer for another driver is not returned;
  - `openOffer` is no longer exposed (compile-time removal / controller test).

- [ ] Run RED/GREEN:

```bash
npm run test -w api -- test/drivers/drivers.service.spec.ts -t "current offer"
npm run test -w api -- test/rides/rides.service.spec.ts
```

- [ ] Commit:

```bash
git add apps/api/src/drivers apps/api/src/rides apps/api/test/drivers/drivers.service.spec.ts apps/api/test/rides/rides.service.spec.ts
git commit -m "feat(api): expose the pushed offer and remove driver-initiated offers"
```

---

## Task 15: Web API clients, types, and polling fallback contracts

**Files:**
- Modify: `apps/web/lib/drivers-api.ts`
- Modify: `apps/web/lib/rides-api.ts`
- Modify: `apps/web/lib/driver-types.ts`
- Modify: `apps/web/hooks/use-driver-profile.ts`
- Test: `apps/web/lib/drivers-api.test.ts`
- Test: `apps/web/lib/rides-api.test.ts`

**Interfaces:**
- Produces:

```ts
driversApi.currentOffer(token): Promise<DriverOfferResponse>
driversApi.heartbeat(token): Promise<{ status: string }>
ridesApi.retryDispatch(rideId, token): Promise<ActiveRideResponse>
driverKeys.offer(userId): readonly ["driver", "offer", userId]
```

- Produces: web `DriverOfferResponse { offer: RideOfferPayload | null }`.
- Leaves `ridesApi.openOffer` in place until Task 17, when the offer flow stops using it.
- Leaves web `ActiveRideResponse.dispatchState` and `DriverProfile.status` for the UI tasks (18 and 19) so the type additions land with their consumers.

- [ ] Make the web `ridesApi.accept` input require `expectedFare: number` so the client cannot omit the displayed-fare check.

- [ ] Add the client methods:

```ts
currentOffer(token: string) {
  return apiRequest<DriverOfferResponse>("/drivers/me/offer", { token });
},

heartbeat(token: string) {
  return apiRequest<{ status: string }>("/drivers/me/heartbeat", {
    method: "POST",
    token,
  });
},
```

```ts
retryDispatch(rideId: string, token: string) {
  return apiRequest<ActiveRideResponse>(`/rides/${rideId}/retry-dispatch`, {
    method: "POST",
    token,
  });
},
```

- [ ] Add the web `DriverOfferResponse` type and extend `UpdateDriverStatusInput`:

```ts
import type { RideOfferPayload } from "@repo/shared"

export interface DriverOfferResponse {
  offer: RideOfferPayload | null
}

export interface UpdateDriverStatusInput {
  isOnline?: boolean
  isAvailable?: boolean
  latitude?: number
  longitude?: number
}
```

- [ ] Add the offer query key in `use-driver-profile.ts`:

```ts
export const driverKeys = {
  all: ["driver"] as const,
  profile: (userId: string | null | undefined) =>
    ["driver", "profile", userId] as const,
  offer: (userId: string | null | undefined) =>
    ["driver", "offer", userId] as const,
  requests: (
    userId: string | null | undefined,
    latitude: number | null | undefined,
    longitude: number | null | undefined,
  ) => ["driver", "requests", userId, latitude, longitude] as const,
}
```

- [ ] Do not remove `openOffer` from `ridesApi` yet; `useOfferFlow` still calls it until Task 17. Keep its test green for now.

- [ ] Write failing tests:
  - `currentOffer` calls `/drivers/me/offer` and returns `{ offer: ... }`;
  - `heartbeat` sends `POST /drivers/me/heartbeat`;
  - `retryDispatch` sends `POST /rides/ride-1/retry-dispatch`.

- [ ] Run RED/GREEN:

```bash
npm run test -w web -- lib/drivers-api.test.ts lib/rides-api.test.ts
```

- [ ] Commit:

```bash
git add apps/web/lib apps/web/lib/*.test.ts
git commit -m "feat(web): add dispatch offer and retry API clients"
```

---

## Task 16: Web realtime provider and query synchronization

**Files:**
- Create: `apps/web/components/app/realtime-provider.tsx`
- Create: `apps/web/hooks/use-realtime.ts`
- Modify: `apps/web/app/providers.tsx`
- Modify: `apps/web/app/(rider)/page.tsx`
- Modify: `apps/web/components/driver/driver-shell.tsx`
- Test: `apps/web/hooks/use-realtime.test.tsx`

**Interfaces:**
- Produces: `RealtimeProvider`, `useRealtime()`, `useRealtimeEvent(event, handler)`.
- Produces: socket connection to `${API_BASE_URL}/realtime` with `auth: { token }`.
- Produces: `useRideRealtimeSync()` that invalidates ride/driver queries on `ride:updated`, `ride:no-drivers`, and `ride:searching`.

- [ ] Create the provider:

```tsx
"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { io, type Socket } from "socket.io-client";
import { REALTIME_NAMESPACE } from "@repo/shared";

import { API_BASE_URL } from "@/lib/api-client";
import { useAuthStore } from "@/stores/auth-store";

interface RealtimeContextValue {
  socket: Socket | null;
  connected: boolean;
}

const RealtimeContext = createContext<RealtimeContextValue>({
  socket: null,
  connected: false,
});

export function RealtimeProvider({ children }: { children: ReactNode }) {
  const token = useAuthStore((state) => state.accessToken);
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    if (!token) {
      setSocket(null);
      setConnected(false);
      return;
    }

    const next = io(`${API_BASE_URL}${REALTIME_NAMESPACE}`, {
      auth: { token },
      transports: ["websocket"],
      reconnection: true,
    });

    next.on("connect", () => setConnected(true));
    next.on("disconnect", () => setConnected(false));
    next.on("connect_error", () => setConnected(false));
    setSocket(next);

    return () => {
      next.removeAllListeners();
      next.disconnect();
      setSocket(null);
      setConnected(false);
    };
  }, [token]);

  return (
    <RealtimeContext.Provider value={{ socket, connected }}>
      {children}
    </RealtimeContext.Provider>
  );
}

export function useRealtime() {
  return useContext(RealtimeContext);
}
```

- [ ] Create `useRealtimeEvent` using a ref-stable handler and the context socket.

- [ ] Add `RealtimeProvider` inside `QueryClientProvider` in `apps/web/app/providers.tsx`.

- [ ] Add `useRideRealtimeSync()`:

```ts
export function useRideRealtimeSync() {
  const queryClient = useQueryClient();

  useRealtimeEvent(REALTIME_EVENTS.rideUpdated, () => {
    void queryClient.invalidateQueries({ queryKey: rideKeys.all });
    void queryClient.invalidateQueries({ queryKey: driverKeys.all });
  });

  useRealtimeEvent(REALTIME_EVENTS.rideNoDrivers, () => {
    void queryClient.invalidateQueries({ queryKey: rideKeys.all });
  });

  useRealtimeEvent(REALTIME_EVENTS.rideSearching, () => {
    void queryClient.invalidateQueries({ queryKey: rideKeys.all });
  });
}
```

- [ ] Call `useRideRealtimeSync()` from the rider home page and the driver shell.

- [ ] Write failing tests:
  - connects only when an access token exists;
  - passes the token in `handshake.auth`;
  - disconnects when the token is cleared;
  - registers and removes event handlers;
  - invalidation hook calls `invalidateQueries` for the expected keys.

- [ ] Run RED/GREEN:

```bash
npm run test -w web -- hooks/use-realtime.test.tsx
```

- [ ] Commit:

```bash
git add apps/web/components/app/realtime-provider.tsx apps/web/hooks/use-realtime.ts apps/web/app/providers.tsx apps/web/app/'(rider)'/page.tsx apps/web/components/driver/driver-shell.tsx apps/web/hooks/use-realtime.test.tsx
git commit -m "feat(web): connect realtime ride and offer events"
```

---

## Task 17: Driver offer flow from pushed offers with polling fallback

**Files:**
- Modify: `apps/web/hooks/use-offer-flow.ts`
- Modify: `apps/web/components/driver/offer-surface.tsx`
- Modify: `apps/web/components/driver/offer-sheet.tsx` (type cleanup only)
- Modify: `apps/web/lib/rides-api.ts`
- Modify: `apps/web/lib/ride-types.ts` (remove `RideOfferWindow` if unused)
- Modify: `apps/web/hooks/use-offer-flow.test.tsx`
- Modify: `apps/web/lib/rides-api.test.ts`
- Test: `apps/web/components/driver/offer-sheet.test.tsx`

**Interfaces:**
- Consumes: `RideOfferPayload` from `@repo/shared`.
- Produces: `useOfferFlow({ enabled, onAccepted, onOpenChange })` returning `offer`, `isAccepting`, `error`, `accept`, `reject`, `expire`, and `refreshOffer`.
- Produces: polling query keyed by `driverKeys.offer(userId)`.
- Removes: driver `openOffer` calls, `ridesApi.openOffer`, its test, and nearby-request polling from the offer surface.

- [ ] Rewrite `useOfferFlow`:
  - `offer: RideOfferPayload | null`;
  - `isAccepting`, `error`, `accept`, `reject`, `expire`;
  - listen to `REALTIME_EVENTS.rideOffer` and set the offer if `enabled`;
  - listen to `REALTIME_EVENTS.offerClosed` and clear the offer when `rideId` matches;
  - call `onOpenChange(true)` when an offer is set and `onOpenChange(false)` when it is cleared;
  - implement the polling fallback as `useQuery` with `queryKey: driverKeys.offer(userId)`, `queryFn: () => (token ? driversApi.currentOffer(token) : Promise.resolve({ offer: null }))`, `enabled: enabled && Boolean(token) && !offer`, and `refetchInterval: 5000`;
  - unwrap the polled response with `response.offer` and set it when not null;
  - expose `refreshOffer()` that calls `queryClient.invalidateQueries({ queryKey: driverKeys.offer(userId) })`;
  - accept calls `ridesApi.accept(offer.rideId, { expectedFare: Number(offer.fare) }, token)`;
  - reject/expire call `ridesApi.declineOffer(offer.rideId, reason, token)`;
  - on accept success, clear the offer, update the active ride query, invalidate driver/ride queries, and call `onAccepted`;
  - on accept error with `RIDE_OFFER_CHANGED`, `RIDE_OFFER_EXPIRED`, `RIDE_OFFER_UNAVAILABLE`, or `RIDE_NOT_AVAILABLE`, clear the offer and invalidate queries.

- [ ] The hook must not create a local 15-second deadline. Use `offer.expiresAt` directly.

- [ ] Update `OfferSurface`:
  - remove `useNearbyRideRequests`, `requests`, `EMPTY_REQUESTS`, and the request merge;
  - remove the `flow.isOpening` condition and the unused `Loader2` import; `useOfferFlow` no longer exposes `isOpening`;
  - remove now-unused `useQueryClient`/`driverKeys` imports from `OfferSurface`;
  - keep `profile`, `activeRide`, and `isAvailable`;
  - render `flow.offer` directly when present;
  - keep the error alert but make Retry call `flow.refreshOffer()`.

- [ ] Update `OfferSheetOffer` to `RideOfferPayload`; remove the `Partial<RideRequestSummary>` type.

- [ ] Now that no caller remains, remove `openOffer` from `ridesApi` and delete its test. Remove the web `RideOfferWindow` type if it is unused.

- [ ] Write failing tests:
  - a socket `ride:offer` event displays the offer and countdown;
  - polling `currentOffer` unwraps `{ offer }` and displays the offer when no socket event arrives;
  - accept sends the displayed fare and updates the active ride;
  - reject and expiry call decline with `REJECTED`/`EXPIRED`;
  - `offer:closed` hides the offer;
  - an offer at a new fare replaces the old offer;
  - `refreshOffer` invalidates `driverKeys.offer(userId)` and a failed poll can be retried;
  - an accept failure with `RIDE_OFFER_CHANGED` clears the offer and refreshes;
  - `openOffer` is no longer part of the `ridesApi` surface.

- [ ] Run RED/GREEN:

```bash
npm run test -w web -- hooks/use-offer-flow.test.tsx components/driver/offer-sheet.test.tsx
```

- [ ] Commit:

```bash
git add apps/web/hooks/use-offer-flow.ts apps/web/hooks/use-offer-flow.test.tsx apps/web/components/driver/offer-surface.tsx apps/web/components/driver/offer-sheet.tsx apps/web/components/driver/offer-sheet.test.tsx apps/web/lib/rides-api.ts apps/web/lib/rides-api.test.ts apps/web/lib/ride-types.ts
git commit -m "feat(web): receive pushed driver offers with polling fallback"
```

---

## Task 18: Rider no-drivers state and retry

**Files:**
- Modify: `apps/web/lib/ride-types.ts`
- Modify: `apps/web/hooks/use-rides.ts`
- Modify: `apps/web/hooks/use-offer-flow.ts`
- Modify: `apps/web/hooks/use-offer-flow.test.tsx`
- Modify: `apps/web/components/app/active-ride-card.tsx`
- Modify: `apps/web/app/(rider)/page.tsx`
- Modify: `apps/web/components/app/active-ride-card.test.tsx`
- Test: `apps/web/hooks/use-rides.test.tsx`

**Interfaces:**
- Produces: `DispatchState` and `ActiveRideResponse.dispatchState`.
- Produces: `useRetryDispatch()`.
- Produces: `ActiveRideCard` accepts `dispatchState`.
- Produces: rider UI copy "No drivers available" and a Retry action.

- [ ] Add `DispatchState` and update `ActiveRideResponse` in `apps/web/lib/ride-types.ts`:

```ts
export type DispatchState = "SEARCHING" | "NO_DRIVERS"

export interface ActiveRideResponse {
  ride: Ride | null
  dispatchState: DispatchState | null
}
```

- [ ] Add `useRetryDispatch`:

```ts
export function useRetryDispatch() {
  const token = useAuthStore((state) => state.accessToken);
  const userId = useAuthStore((state) => state.user?.id);
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (rideId: string) => {
      if (!token) throw new Error("Not authenticated");
      return ridesApi.retryDispatch(rideId, token);
    },
    onSuccess: (response) => {
      queryClient.setQueryData<ActiveRideResponse>(rideKeys.active(userId), response);
      void queryClient.invalidateQueries({ queryKey: rideKeys.all });
    },
  });
}
```

- [ ] Update `ActiveRideCard`:

```tsx
export function ActiveRideCard({
  ride,
  dispatchState,
}: {
  ride: Ride;
  dispatchState: DispatchState | null;
}) {
  const retryDispatch = useRetryDispatch();
  const noDrivers = ride.status === "REQUESTED" && dispatchState === "NO_DRIVERS";
  // ...
}
```

When `noDrivers`:
  - show an alert card with "No drivers available" and "We couldn't find a driver in your area right now. Try again or cancel this request.";
  - render a `Retry search` button that calls `retryDispatch.mutate(ride.id)`;
  - show `retryDispatch.error` inline;
  - keep the cancel action available.

- [ ] Pass the state from the rider page:

```tsx
<ActiveRideCard
  key={activeRide.id}
  ride={activeRide}
  dispatchState={activeRideQuery.data?.dispatchState ?? null}
/>
```

- [ ] Update all `setQueryData` calls that write `{ ride }` to preserve or set `dispatchState`:

```ts
queryClient.setQueryData<ActiveRideResponse>(rideKeys.active(userId), {
  ride,
  dispatchState: ride?.status === "REQUESTED" ? "SEARCHING" : null,
});
```

For mutations that clear the ride (`complete`, `cancel`, and failed offer cleanup), write `{ ride: null, dispatchState: null }`.

- [ ] Update the accept cache write in `use-offer-flow.ts` and its test to include `dispatchState: null`; an accepted ride is never in a dispatch-search state.

- [ ] Write failing tests:
  - `NO_DRIVERS` renders the message and retry button;
  - retry calls `ridesApi.retryDispatch("ride-1", "token")`;
  - retry success updates the active ride cache;
  - `SEARCHING` does not render the no-drivers alert;
  - accepted/completed rides never render the alert;
  - retry error is visible.

- [ ] Run RED/GREEN:

```bash
npm run test -w web -- hooks/use-rides.test.tsx components/app/active-ride-card.test.tsx
```

- [ ] Commit:

```bash
git add apps/web/lib/ride-types.ts apps/web/hooks/use-rides.ts apps/web/hooks/use-rides.test.tsx apps/web/hooks/use-offer-flow.ts apps/web/hooks/use-offer-flow.test.tsx apps/web/components/app/active-ride-card.tsx apps/web/components/app/active-ride-card.test.tsx apps/web/app/'(rider)'/page.tsx
git commit -m "feat(web): show no-driver state and retry dispatch"
```

---

## Task 19: Driver heartbeat, online coordinates, and status display

**Files:**
- Modify: `apps/web/hooks/use-driver-location.ts`
- Modify: `apps/web/hooks/use-driver-profile.ts`
- Modify: `apps/web/lib/driver-types.ts`
- Modify: `apps/web/app/(driver)/driver/page.tsx`
- Modify: `apps/web/lib/driver-state.ts` (only if status changes require it)
- Modify: `apps/web/components/driver/onboarding-flow.test.tsx`
- Modify: `apps/web/components/driver/driver-profile-gate.test.tsx`
- Modify: `apps/web/components/driver/driver-profile.test.tsx`
- Modify: `apps/web/lib/driver-state.test.ts`
- Test: `apps/web/hooks/use-driver-location.test.ts`
- Test: `apps/web/components/app/driver-location-status.test.tsx` (only if status copy changes)

**Interfaces:**
- Produces: `DriverStatus` and required `DriverProfile.status` in the web types.
- Produces: heartbeat every 10 seconds while the driver is online or on an active ride.
- Produces: `PATCH /drivers/me/status` sends the current coordinates when going online.
- Consumes: `UpdateDriverStatusInput` with optional `latitude` and `longitude` fields.

- [ ] Add `DriverStatus` and required `status` to web `DriverProfile`, then update the driver test fixtures so each profile's `status` agrees with its `isOnline`/`isAvailable` values. Keep `driver-state.ts` reading the legacy booleans unless a status-specific branch is needed.

- [ ] Add `useDriverHeartbeat` in `use-driver-location.ts`:

```ts
function useDriverHeartbeat(enabled: boolean) {
  const token = useAuthStore((state) => state.accessToken);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled || !token) return;

    let cancelled = false;
    const send = () => {
      void driversApi
        .heartbeat(token)
        .then(() => {
          if (!cancelled) setError(null);
        })
        .catch((heartbeatError) => {
          if (!cancelled) {
            setError(
              heartbeatError instanceof Error
                ? heartbeatError.message
                : "Unable to refresh your availability.",
            );
          }
        });
    };

    send();
    const timer = window.setInterval(send, 10_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [enabled, token]);

  return error;
}
```

- [ ] Call `useDriverHeartbeat(mode !== "off")` from `useDriverLocationPublisher` and include its error in the returned `DriverLocationState.error` (`shareError ?? heartbeatError ?? geolocation.error`). A heartbeat failure must remain visible without stopping location sharing.

- [ ] Ensure `UpdateDriverStatusInput` in `apps/web/lib/driver-types.ts` has optional `latitude` and `longitude` fields. Do not cast the payload or omit the coordinates.

- [ ] Update the driver page toggle:

```ts
updateStatus.mutate({
  isOnline: nextOnline,
  isAvailable: nextOnline,
  latitude: coordinates?.latitude,
  longitude: coordinates?.longitude,
});
```

- [ ] If going online without coordinates, keep the API error visible. Do not fake an online state.

- [ ] Write failing tests:
  - heartbeat fires immediately when enabled and every 10 seconds;
  - heartbeat stops when the driver goes offline;
  - heartbeat errors are surfaced without disabling location sharing;
  - toggling online sends latitude/longitude.

- [ ] Run RED/GREEN:

```bash
npm run test -w web -- hooks/use-driver-location.test.ts lib/driver-state.test.ts
```

- [ ] Commit:

```bash
git add apps/web/hooks/use-driver-location.ts apps/web/hooks/use-driver-location.test.ts apps/web/lib/driver-types.ts apps/web/components/driver/onboarding-flow.test.tsx apps/web/components/driver/driver-profile-gate.test.tsx apps/web/components/driver/driver-profile.test.tsx apps/web/lib/driver-state.test.ts apps/web/app/'(driver)'/driver/page.tsx
git commit -m "feat(web): heartbeat driver presence and send online coordinates"
```

---

## Task 20: Dev-only dispatch controls for movement-free testing

**Files:**
- Create: `apps/api/src/dev/dev-only.guard.ts`
- Create: `apps/api/src/dev/dev-dispatch.controller.ts`
- Create: `apps/api/src/dev/dev-dispatch.service.ts`
- Create: `apps/api/src/dev/dev.module.ts`
- Modify: `apps/api/src/app.module.ts`
- Test: `apps/api/test/dev/dev-dispatch.service.spec.ts`
- Test: `apps/api/test/dev/dev-only.guard.spec.ts`

**Interfaces:**
- Produces dev-only endpoints:
  - `PUT /dev/drivers/:driverId/location` with `{ latitude, longitude }` updates the driver city and GEO membership without a browser.
  - `POST /dev/drivers/:driverId/presence` with `{ status: "IDLE" | "OFFLINE" }` sets the driver's test presence.
  - `POST /dev/dispatch/reset` clears the local driver GEO indexes, status keys, and offer keys for a clean scenario.
- All routes use `DevOnlyGuard`; they are 404 in production.

- [ ] Implement `DevOnlyGuard` as a Nest guard that throws `NotFoundException` unless `NODE_ENV !== "production"`. Apply it at the `DevDispatchController` level.

- [ ] Implement `DevDispatchService` using `CityService`, `PresenceService`, `RedisService`, and Prisma. `reset` scans only `geo:*`, `driver:*:status`, and `driver:*:offer` keys in the local Redis instance; never flush the whole database.

- [ ] Make `DevModule` import `CitiesModule` and `DispatchModule`, and add `DevModule` to `AppModule` imports.

- [ ] Write failing tests:
  - location updates `cityId` and calls GEO add/remove;
  - presence `IDLE` requires a city and location and adds to GEO;
  - presence `OFFLINE` removes from GEO and clears offer;
  - reset deletes only dispatch keys;
  - the guard rejects production with a 404 and allows development.

- [ ] Run RED/GREEN:

```bash
npm run test -w api -- test/dev/dev-dispatch.service.spec.ts
```

- [ ] Commit:

```bash
git add apps/api/src/dev apps/api/src/app.module.ts apps/api/test/dev
git commit -m "test(api): add dev-only dispatch controls"
```

---

## Task 21: Documentation, OpenAPI, and runbook

**Files:**
- Modify: `docs/API.md`
- Modify: `docs/openapi.yml`
- Modify: `README.md`

**Interfaces:**
- Documents: Redis/PostGIS local setup, env vars, city model, driver status, offer lifecycle, scheduler/recovery, realtime events, new endpoints, removed endpoint, error codes.

- [ ] Update `docs/API.md`:
  - driver status table `OFFLINE | IDLE | BUSY` and Redis-only `OFFERED`;
  - Redis keys/TTL table;
  - strict city matching and 3 km radius;
  - `PATCH /drivers/me/status` coordinates;
  - `POST /drivers/me/heartbeat`;
  - `GET /drivers/me/offer`;
  - `POST /rides/:rideId/retry-dispatch`;
  - `GET /rides/active` `dispatchState`;
  - realtime namespace/events/auth/rooms;
  - atomic reservation and partial unique indexes;
  - removal of `POST /rides/:rideId/offer`;
  - error codes.

- [ ] Update `docs/openapi.yml` with the same endpoints and schemas. Delete `POST /rides/{rideId}/offer` from the spec to match the removed route (the API returns 404).

- [ ] Update `README.md` with:

```bash
docker compose up -d
npx prisma migrate deploy --schema apps/api/prisma/schema.prisma
```

Add the env vars from Task 1 and a note that the seeded Cairo/Alexandria polygons are development service areas.

- [ ] Add a movement-free smoke test section using `PUT /drivers/me/location`, `POST /drivers/me/heartbeat`, and the dev-only controls. Include two-driver sequential dispatch steps and a race step: open the same offer in two tabs and confirm only one accept succeeds.

- [ ] Commit:

```bash
git add docs/API.md docs/openapi.yml README.md
git commit -m "docs: document redis postgis dispatch and realtime contract"
```

---

## Task 22: Final verification and sequential-dispatch smoke test

**Files:**
- No production files. Use the commands and runbook from Task 21.

- [ ] Run the full API suite:

```bash
npm run test -w api
```

- [ ] Run the full web suite:

```bash
npm run test -w web
```

- [ ] Run typechecks:

```bash
npm run typecheck -w api
npm run typecheck -w web
```

- [ ] Run the monorepo build:

```bash
npm run build
```

- [ ] Bring up PostGIS/Redis and migrate:

```bash
docker compose up -d
npx prisma migrate deploy --schema apps/api/prisma/schema.prisma
```

- [ ] Movement-free smoke test:
  1. Register/seed one rider and two drivers with approved vehicles.
  2. Put both drivers at fixed points inside Cairo with the dev-only location endpoint.
  3. Set both drivers `IDLE` and start heartbeats.
  4. Create a rider request with a pickup inside Cairo.
  5. Confirm only the nearest driver receives `ride:offer`; confirm the other driver is not offered.
  6. Reject the offer from the first driver.
  7. Confirm the second driver receives the next offer within roughly 1 second.
  8. Accept from the second driver.
  9. Confirm the ride becomes `ACCEPTED` once, both drivers' statuses are correct, and no duplicate assignment exists.
  10. Retry a no-driver scenario: move both drivers outside the city, create a ride, confirm `NO_DRIVERS` and Retry appears.
  11. Restart the API between offer creation and timeout; confirm the scheduler expires the offer and continues dispatch.
  12. Stop the heartbeat for an idle driver; confirm the driver disappears from GEO and cannot be matched.
  13. Keep an accepted ride alive past the status TTL; confirm the active ride is not disrupted.

- [ ] If any verification fails, fix the failing test or behavior before claiming completion. Do not commit generated `.next`, `dist`, or local env files.

---

## Self-review checklist

- [ ] Every approved design requirement has a task.
- [ ] Every production behavior change starts with a failing test.
- [ ] Redis key names and TTLs match the approved design.
- [ ] Accept cannot assign one driver to two active rides, enforced by both conditional updates and a partial unique index.
- [ ] Accept cannot assign two drivers to one ride, enforced by the ride conditional update and the unresolved-offer partial indexes.
- [ ] Stale heartbeat never cancels an active ride.
- [ ] Reject/timeout clears the offer key and returns the driver to the correct status; a failed Redis cleanup is repaired by the scheduler.
- [ ] No BullMQ, no vehicle-type filter, no hard rating filter.
- [ ] Rider no-driver state and Retry are covered by API and UI tests.
- [ ] Socket.IO is optional for correctness; polling fallback works without it.
- [ ] Docs and OpenAPI match the implemented routes.
