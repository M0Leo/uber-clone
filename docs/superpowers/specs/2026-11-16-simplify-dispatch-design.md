# Simplify Dispatch Without Cities

## Intent

Keep the 3 km sequential dispatch flow, but remove the `City`/service-area
concept and remove Redis as a source of dispatch state. Redis is still used for
driver-location search and the Socket.IO adapter; Postgres is the source of
truth for driver status, heartbeats, rides, offers, acceptance, and expiry.

## Rules

- Any valid pickup coordinate is accepted. The only geographic rule is the 3 km
  search radius around the pickup.
- A driver is available when all of these are true:
  - `Driver.status = IDLE`
  - the vehicle is `APPROVED`
  - `Driver.lastHeartbeatAt` is fresh
  - the driver has no unresolved `RideOffer`
- Dispatch offers one ride to one driver at a time for 15 seconds. If the offer
  is rejected, expires, or the driver goes offline, dispatch tries the next
  nearest eligible driver. There is no queue.
- A driver remains `IDLE` during the 15-second offer. The live-offer partial
  unique indexes, not a new driver status, prevent a second offer.
- Postgres is authoritative. Redis failures must not change committed ride or
  offer outcomes; the scheduler repairs the location index.
- Redis keeps only:
  - one global GEO key, `drivers:locations`
  - the Socket.IO pub/sub adapter clients

## Data Model

- Drop `City`.
- Drop `Driver.cityId` and `Ride.cityId` and their foreign keys/indexes.
- Add nullable `Driver.lastHeartbeatAt`.
- Keep the existing partial unique indexes:
  - `RideOffer_one_active_per_ride`
  - `RideOffer_one_active_per_driver`
  - `Ride_one_active_per_driver`
- Keep `Driver.status` as `OFFLINE | IDLE | BUSY`. Do not add `OFFERED`.

## Redis Location Index

`DriverLocationService` owns the global GEO set:

- `upsert(driverId, latitude, longitude)` -> `GEOADD drivers:locations`
- `remove(driverId)` -> `ZREM drivers:locations`
- `nearby(latitude, longitude, limit)` -> `GEOSEARCH ... BYRADIUS 3 km ASC WITHDIST`

Membership means "an online driver whose location is tracked". Busy and offline
drivers are removed. Drivers with a live offer may stay in the GEO set; Postgres
filters them out.

## Flow

1. Rider creates a `REQUESTED` ride with the supplied pickup and dropoff.
2. `DispatchService` loads the ride and requires `REQUESTED`, no driver, and no
   `dispatchExhaustedAt`.
3. If a live offer exists, it leaves it alone until expiry.
4. It asks `DriverLocationService.nearby` for the nearest candidates within 3 km.
5. It filters candidates in Postgres by `IDLE`, online, available, fresh
   `lastHeartbeatAt`, approved vehicle, no live offer, and no prior offer for
   this ride.
6. It inserts a `RideOffer` for the first candidate. The partial unique indexes
   make concurrent dispatch safe: a losing insert continues to the next
   candidate. The driver stays `IDLE`.
7. It emits the offer over Socket.IO.
8. Accept resolves the offer, reserves the driver `BUSY`, and reserves the ride
   in one Postgres transaction. Decline/expiry resolves the offer and the
   scheduler retries dispatch.
9. If no candidate can be offered, the ride is marked exhausted and the rider
   gets `NO_DRIVERS`.
10. A 1-second scheduler expires overdue offers, recovers interrupted dispatch,
    and every 10 seconds reconciles driver status/heartbeat with the Redis index.

## Driver Status and Heartbeat

- Going online requires an approved vehicle and coordinates. It sets `IDLE`,
  online, available, and a fresh `lastHeartbeatAt`, then upserts the GEO entry.
- Going offline is refused during an active ride. Otherwise it sets `OFFLINE`,
  clears online/available, resolves any live offer, dispatches that ride, and
  removes the GEO entry.
- Location updates refresh coordinates, `lastLocationUpdate`, and
  `lastHeartbeatAt`. They keep the current lifecycle state, except that an
  active ride forces `BUSY`.
- Heartbeats refresh `lastHeartbeatAt` and keep the GEO entry only for `IDLE`
  drivers with coordinates.
- The scheduler marks a non-busy driver offline when the heartbeat is older than
  30 seconds, and repairs `BUSY`/`IDLE` inconsistencies from active rides.

## Removed Behavior

- `City`, `CityService`, `CitiesModule`, city seeds, `cityId`, service-area
  polygons, `CITY_NOT_SUPPORTED`, and all city/GEO switching.
- Redis driver-status keys, offer keys, per-city GEO keys, locks, Lua scripts,
  orphan-offer reconciliation, and Redis TTL-based presence.
- `POST /dispatch/accept`-style legacy behavior remains untouched outside this
  refactor.

## Verification

- API unit tests for the location index, dispatch, scheduler, drivers, rides,
  dev controls, and existing realtime behavior.
- API typecheck and build.
- Web tests, typecheck, and build to catch shared contract regressions.
- Apply the migration against the local PostGIS database.
