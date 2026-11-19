# Local load / demo harness

Synthetic drivers and riders for one-machine dispatch benchmarking. Drivers
continuously update their location; riders request rides; driver sockets accept
offers and drive them to completion. All rides use `CASH`, so no Stripe keys or
webhook endpoint are needed.

## 1. Prepare a dedicated database

```bash
docker compose up -d postgres redis
docker compose exec postgres psql -U postgres -c "CREATE DATABASE uber_clone_load;"
npm --prefix apps/api exec prisma migrate deploy \
  --url "postgresql://postgres:postgres@localhost:5432/uber_clone_load?schema=public"
```

If the database already exists, ignore the `CREATE DATABASE` error.

## 2. Start the app against that database

In two terminals:

```bash
# API — NODE_ENV=development enables dev vehicle approval.
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/uber_clone_load?schema=public" \
NODE_ENV=development \
npm --prefix apps/api run dev
```

```bash
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/uber_clone_load?schema=public" \
npm --prefix apps/web run dev
```

## 3. Run the harness

Defaults: 50 drivers, 20 riders, 10 minutes, location updates every 1s per
driver, one ride request every 8s per rider.

```bash
node tools/load-test/run.mjs
```

Quick smoke run:

```bash
DRIVERS=10 RIDERS=4 DURATION_SECONDS=45 \
LOCATION_INTERVAL_MS=500 RIDE_INTERVAL_MS=3000 \
node tools/load-test/run.mjs
```

Choose a location area (center + radius in km). Drivers, pickup, and dropoff
stay inside it:

```bash
AREA="30.0444,31.2357,3" node tools/load-test/run.mjs
```

Seed only:

```bash
SEED_ONLY=1 node tools/load-test/run.mjs
```

Reuse the previous identities without re-seeding:

```bash
SKIP_SEED=1 node tools/load-test/run.mjs
```

Stop early with `Ctrl-C`; a report is still written.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `API_URL` | `http://127.0.0.1:4000` | REST API base URL (IPv4 avoids loopback binding issues) |
| `WS_URL` | `${API_URL}/realtime` | Socket.IO namespace URL |
| `DRIVERS` | `50` | Synthetic driver count |
| `RIDERS` | `20` | Synthetic rider count |
| `DURATION_SECONDS` | `600` | Load duration |
| `LOCATION_INTERVAL_MS` | `1000` | Per-driver location update interval |
| `RIDE_INTERVAL_MS` | `8000` | Per-rider ride request interval |
| `AREA` | `30.0444,31.2357,3` | `lat,lng,radiusKm` bounding circle |
| `EMAIL_PREFIX` | `loadtest+` | Synthetic account email prefix |
| `PASSWORD` | `LoadTest123!` | Synthetic account password |
| `OFFER_JITTER_MS` | `250` | Max random delay before accepting an offer |
| `RESULTS_DIR` | `tools/load-test/results` | Report/state directory |

## Reports

Each run writes to `tools/load-test/results/`:

- `loadtest-<timestamp>.json` — full counters, rates, latencies, event timeline.
- `loadtest-<timestamp>.md` — human-readable summary.
- `.state.json` — generated identities/tokens for `SKIP_SEED=1`.

The directory is gitignored.

## Tests

```bash
node --test tools/load-test/*.test.mjs
```
