# turbo-nest-next

Turborepo (npm workspaces) with a NestJS API, a Next.js app, and a shared TypeScript package.

```
apps/
  api/            NestJS  → http://localhost:4000
  web/            Next.js → http://localhost:3000
packages/
  shared/         @repo/shared – types & constants used by both apps
tsconfig.base.json  shared compiler options
turbo.json          task pipeline
```

## Getting started

### Prerequisites

- Node.js 20+ and npm
- Docker with the Compose plugin
- A PostGIS-enabled PostgreSQL database and Redis

### Local setup

```bash
cp apps/api/.env.example apps/api/.env
npm install
docker compose up -d

# PostGIS 16-3.4 + Redis 7 from docker-compose.yml
npx prisma migrate deploy --schema apps/api/prisma/schema.prisma
npm run dev        # builds shared, then runs shared (watch) + api + web
```

`docker compose up -d` maps Postgres to host port `5432`. If another Postgres
already uses that port, change the compose port mapping and update
`DATABASE_URL` to match.

The simplify-dispatch migration removes the `City`/service-area tables and
`cityId` columns, and adds `Driver.lastHeartbeatAt`. Any valid pickup
coordinate is accepted; dispatch uses Postgres for driver state and one global
Redis GEO set for the 3 km search.

### Required environment

Copy [`apps/api/.env.example`](apps/api/.env.example) and set at least:

```dotenv
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/uber_clone?schema=public"
REDIS_URL="redis://localhost:6379"

JWT_SECRET="replace-with-a-long-random-secret"
JWT_REFRESH_SECRET="replace-with-a-different-long-random-secret"

JWT_ACCESS_EXPIRES_IN="15m"
JWT_REFRESH_EXPIRES_IN="7d"
JWT_REFRESH_COOKIE_MAX_AGE_MS="604800000"

WEB_ORIGIN="http://localhost:3000"
NODE_ENV="development"
```

The API also reads the pricing, routing, and `RIDE_REQUEST_TTL_SECONDS`
overrides documented in [`docs/API.md`](docs/API.md#configuration). Dispatch
radius, offer TTL, heartbeat freshness/interval, and scheduler tick are code
constants in
[`apps/api/src/dispatch/dispatch.constants.ts`](apps/api/src/dispatch/dispatch.constants.ts).

### Build and test

```bash
npm run build
npm run typecheck
npm run test -w api
npm run test -w web
```

## Dispatch model

Dispatch is not city-scoped. Any valid pickup coordinate is accepted; the only
geographic rule is a **3 km** search around the pickup.

- Postgres is the source of truth for driver status, heartbeat, rides, offers,
  acceptance, and expiry.
- Redis stores one global GEO set, `drivers:locations`, used for the 3 km
  `GEOSEARCH`. It also backs the Socket.IO adapter.
- A driver is available when `status = IDLE`, the vehicle is `APPROVED`,
  `lastHeartbeatAt` is fresh, and the driver has no live offer.
- Live offers are enforced by partial unique indexes: one active offer per
  ride, one per driver, and one active ride per driver.
- Drivers with any prior offer for the ride are excluded. Unrated drivers are
  eligible; vehicle-type filtering is not implemented.

## Driver status and heartbeat

Persisted `Driver.status` is `OFFLINE | IDLE | BUSY`. There is no `OFFERED`
status: a driver stays `IDLE` while holding a 15-second offer, and becomes
`BUSY` only on accept.

| Status | Persisted | In Redis GEO | Eligible for dispatch |
| --- | --- | --- | --- |
| `OFFLINE` | Yes | No | No |
| `IDLE` | Yes | Yes | Yes, within 3 km and without a live offer |
| `BUSY` | Yes | No | No |

Redis keys:

| Key | TTL | Purpose |
| --- | --- | --- |
| `drivers:locations` | none | Global driver GEO set for 3 km search |
| Socket.IO adapter keys | managed by Socket.IO | Cross-instance realtime rooms |

Drivers send `POST /drivers/me/heartbeat` every **10 seconds**. The scheduler
marks a non-busy driver offline when `lastHeartbeatAt` is older than **30
seconds**. `PUT /drivers/me/location` refreshes coordinates, the heartbeat, and
the GEO entry; it is not a substitute for the heartbeat.

The dispatcher offers **one driver at a time** for 15 seconds:

1. `POST /rides` creates the ride and starts dispatch.
2. Dispatch reads the nearest candidates from `drivers:locations` and filters
   them in Postgres.
3. It inserts a `RideOffer` for the first eligible driver and emits
   `ride:offer`. A P2002 unique-offer race advances to the next candidate.
4. Accept, reject, expiry, fare change, cancellation, or going offline resolves
   the offer. Reject/timeout advances to the next candidate.
5. If no eligible driver is online, dispatch is deferred for 5 seconds and
   retried automatically. Drivers who declined or timed out can be re-offered
   after a 60-second cooldown, or immediately when the rider raises the fare.
6. The scheduler runs about once per second, expires offers, retries deferred
   `REQUESTED` rides, and reconciles driver status/heartbeat with the GEO index
   every 10 ticks.

Postgres is authoritative. Accept uses one transaction that conditionally
reserves the driver, ride, and offer. Partial unique indexes enforce one active
offer per ride, one active offer per driver, and one active ride per driver.

The former `POST /rides/:rideId/offer` route has been removed and returns 404.
Use `GET /drivers/me/offer`, the `ride:offer` event, and
`POST /rides/:rideId/decline`.

## Realtime

Socket.IO namespace: `/realtime` on the API host. Authenticate with
`auth.token` or `Authorization: Bearer <accessToken>` in the handshake. Sockets
automatically join `rider:<userId>` and `driver:<driverId>`; the Redis adapter
makes rooms work across API instances.

| Event | Room | Purpose |
| --- | --- | --- |
| `ride:offer` | driver | A 15-second offer payload |
| `offer:closed` | driver | Rejection, expiry, fare change, cancellation, or offline |
| `ride:searching` | rider | R19 force-search started (initial dispatch emits no event) |
| `ride:updated` | rider + assigned driver | Ride status changed |

REST remains authoritative. `GET /rides/active` exposes `dispatchState`
(`SEARCHING` or `null`); a `REQUESTED` ride stays `SEARCHING` while it waits for
a driver, including between automatic retries. After 60 seconds the rider is
offered **Raise fare**, **Keep searching**, or **Decline ride**.
`GET /drivers/me/offer` recovers missed offers, and R17/R18 remain polling
fallbacks. See [`docs/API.md`](docs/API.md#realtime-contract) for payloads and
exact semantics.

## Movement-free smoke test

This runbook exercises dispatch without moving a car. It uses the dev-only
controls (`PUT /dev/drivers/:driverId/location` and
`POST /dev/drivers/:driverId/presence`) plus the normal location/heartbeat APIs.
The dev routes return `404` when `NODE_ENV=production`.

Use `curl` with `jq`, or the web UI plus an HTTP client. The commands below use:

```bash
export API=http://localhost:4000
export CT='content-type: application/json'
```

### 1. Create a rider and two drivers

Register a rider and two drivers (`role: "DRIVER"`). For each driver:

```bash
# as the driver
curl -s -X POST "$API/drivers" -H "$CT" \
  -H "Authorization: Bearer $DRIVER_TOKEN" \
  -d '{"licenseNumber":"TEST-001"}'

curl -s -X POST "$API/drivers/me/vehicle" -H "$CT" \
  -H "Authorization: Bearer $DRIVER_TOKEN" \
  -d '{"make":"Toyota","model":"Corolla","color":"White","plateNumber":"TST-001"}'

# approve only for local testing
curl -s -X POST "$API/drivers/me/vehicle/dev-approve" \
  -H "Authorization: Bearer $DRIVER_TOKEN"
```

Save each driver's `Driver.id` from the profile response (`.id`).

### 2. Put both drivers near a pickup

Any valid coordinate is accepted. Put both drivers near the pickup point, for
example `30.499, 31.299` and `30.501, 31.301`.

```bash
curl -s -X PUT "$API/dev/drivers/$DRIVER1_ID/location" -H "$CT" \
  -d '{"latitude":30.499,"longitude":31.299}'

curl -s -X POST "$API/dev/drivers/$DRIVER1_ID/presence" -H "$CT" \
  -d '{"status":"IDLE"}'
```

Repeat for driver 2 at a different nearby point, for example
`30.501, 31.301`. The location response contains no city; the status
response contains only `driverId` and `status`.

Start heartbeats in two terminals (or a loop) because dev presence uses the
normal 30-second freshness threshold:

```bash
while sleep 10; do
  curl -s -X POST "$API/drivers/me/heartbeat" \
    -H "Authorization: Bearer $DRIVER1_TOKEN" >/dev/null
done
```

Run the same loop for driver 2. `GET /drivers/me/offer` should return
`{ "offer": null }` until a ride is created.

### 3. Create a ride and confirm sequential offers

As the rider:

```bash
curl -s -X POST "$API/rides" -H "$CT" \
  -H "Authorization: Bearer $RIDER_TOKEN" \
  -d '{
    "pickup":{"latitude":30.5000,"longitude":31.3000,"address":"Cairo pickup"},
    "dropoff":{"latitude":30.5200,"longitude":31.3200,"address":"Cairo dropoff"},
    "paymentMethod":"CASH"
  }'
```

Within about a second, only the nearest driver should receive `ride:offer`.
Poll the other driver:

```bash
curl -s "$API/drivers/me/offer" \
  -H "Authorization: Bearer $DRIVER2_TOKEN"
# { "offer": null } while driver 1 holds the offer
```

Have driver 1 decline:

```bash
curl -s -X POST "$API/rides/$RIDE_ID/decline" -H "$CT" \
  -H "Authorization: Bearer $DRIVER1_TOKEN" \
  -d '{"reason":"REJECTED"}'
```

Driver 2 should receive the next offer within roughly one scheduler tick. Poll
`GET /drivers/me/offer` as driver 2 to get `fare`/`expectedFare`.

### 4. Two-tab acceptance race

Open the same offer in two tabs for the **same driver**. Copy the current
`fare` into both tabs and POST:

```bash
curl -s -X POST "$API/rides/$RIDE_ID/accept" -H "$CT" \
  -H "Authorization: Bearer $DRIVER2_TOKEN" \
  -d '{"expectedFare":96}'
```

Exactly one accept succeeds. The other returns a conflict
(`RIDE_NOT_AVAILABLE`, `RIDE_OFFER_UNAVAILABLE`, or `DRIVER_NOT_AVAILABLE`).
Then confirm:

```bash
curl -s "$API/rides/active" -H "Authorization: Bearer $RIDER_TOKEN"
```

The ride is `ACCEPTED` once, `dispatchState` is `null`, the winning driver is
`BUSY`, and no second active assignment exists.

### 5. Continuous search path

Take both drivers offline with the dev control, or stop their heartbeats:

```bash
curl -s -X POST "$API/dev/drivers/$DRIVER1_ID/presence" -H "$CT" \
  -d '{"status":"OFFLINE"}'
```

Create a new rider request. `GET /rides/active` keeps returning
`dispatchState: "SEARCHING"`; no `ride:no-drivers` event is emitted. Bring a
driver back online (or refresh their location/heartbeat) and the next scheduler
tick offers the ride automatically. Clearing the local GEO set is also valid:

```bash
curl -s -X POST "$API/dev/dispatch/reset"
```

After 60 seconds the rider UI offers **Raise fare**, **Keep searching**, or
**Decline ride** while the request keeps searching. Raising the fare also makes
drivers who previously declined eligible again immediately.

### 6. Expiry, restart, and stale heartbeat

- Create an offer, restart the API before 15 seconds elapse, and confirm the
  scheduler expires it and offers the ride to the next candidate.
- Stop one idle driver's heartbeat and wait longer than the 30-second freshness
  threshold plus the heartbeat-sweep interval. `GET /drivers/me/offer` stays
  empty and that driver is not matched.
- Accept a ride, then let the heartbeat go stale. The heartbeat sweep must keep
  the active ride's driver `BUSY`; the ride must remain `ACCEPTED`/
  `IN_PROGRESS` and must not be cancelled or reassigned.

## Documentation

- [API reference](docs/API.md) — implemented endpoints, the full planned API
  contract, the dispatch model, heartbeat freshness, error codes, and Prisma
  data model.
- [OpenAPI document](docs/openapi.yml) — OpenAPI 3.0 specification for the full
  API, including implemented and planned endpoints. Import it into Bruno,
  Postman, Insomnia, or Swagger UI.

## Using the shared package

Add types/constants in `packages/shared/src`, export from `index.ts`, then:

```ts
import type { Todo } from "@repo/shared";
```

`dev` runs `tsc --watch` on the shared package so changes flow to both apps.
To add another app/package, create it under `apps/` or `packages/` and depend on
`"@repo/shared": "*"`.
