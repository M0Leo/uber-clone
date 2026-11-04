import { NextRequest, NextResponse } from "next/server"

import type { Place } from "@/lib/ride-types"

const NOMINATIM_SEARCH_URL = "https://nominatim.openstreetmap.org/search"
const NOMINATIM_REVERSE_URL = "https://nominatim.openstreetmap.org/reverse"
const CACHE_TTL_MS = 60 * 60 * 1000
const EMPTY_CACHE_TTL_MS = 60 * 1000
const MAX_CACHE_ENTRIES = 100
const MIN_QUERY_LENGTH = 3
const MAX_QUERY_LENGTH = 120
const UPSTREAM_MIN_INTERVAL_MS = 1000
const UPSTREAM_TIMEOUT_MS = 5000
const RATE_LIMIT_WINDOW_MS = 60 * 1000
const RATE_LIMIT_MAX_REQUESTS = 30
const MAX_RATE_LIMIT_ENTRIES = 1000

const USER_AGENT =
  process.env.NOMINATIM_USER_AGENT ??
  "relay-uber-clone/1.0 (contact: support@relay.example)"

interface NominatimResult {
  lat: string
  lon: string
  display_name: string
}

interface CacheEntry {
  expiresAt: number
  results: Place[]
}

interface RateLimitEntry {
  count: number
  resetAt: number
}

const cache = new Map<string, CacheEntry>()
const inFlight = new Map<string, Promise<Place[]>>()
const rateLimits = new Map<string, RateLimitEntry>()

let upstreamChain: Promise<void> = Promise.resolve()
let lastUpstreamAt = 0

function pruneCache(): void {
  const now = Date.now()

  for (const [key, entry] of cache) {
    if (entry.expiresAt <= now) {
      cache.delete(key)
    }
  }

  while (cache.size > MAX_CACHE_ENTRIES) {
    const oldestKey = cache.keys().next().value

    if (!oldestKey) {
      break
    }

    cache.delete(oldestKey)
  }
}

function pruneRateLimits(now: number): void {
  for (const [key, entry] of rateLimits) {
    if (entry.resetAt <= now) {
      rateLimits.delete(key)
    }
  }

  while (rateLimits.size > MAX_RATE_LIMIT_ENTRIES) {
    const oldestKey = rateLimits.keys().next().value

    if (!oldestKey) {
      break
    }

    rateLimits.delete(oldestKey)
  }
}

function clientKey(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-for")
  const firstForwarded = forwarded?.split(",")[0]?.trim()

  return firstForwarded || request.headers.get("x-real-ip") || "unknown"
}

function rateLimitRetryAfter(key: string): number | null {
  const now = Date.now()
  pruneRateLimits(now)

  const entry = rateLimits.get(key)

  if (!entry || entry.resetAt <= now) {
    rateLimits.set(key, {
      count: 1,
      resetAt: now + RATE_LIMIT_WINDOW_MS,
    })
    return null
  }

  entry.count += 1

  if (entry.count > RATE_LIMIT_MAX_REQUESTS) {
    return Math.max(1, Math.ceil((entry.resetAt - now) / 1000))
  }

  return null
}

function scheduleUpstream<T>(task: () => Promise<T>): Promise<T> {
  const run = upstreamChain.then(async () => {
    const wait = UPSTREAM_MIN_INTERVAL_MS - (Date.now() - lastUpstreamAt)

    if (wait > 0) {
      await new Promise((resolve) => setTimeout(resolve, wait))
    }

    lastUpstreamAt = Date.now()
    return task()
  })

  upstreamChain = run.then(
    () => undefined,
    () => undefined,
  )

  return run
}

function toPlace(item: NominatimResult): Place | null {
  const latitude = Number(item.lat)
  const longitude = Number(item.lon)
  const address =
    typeof item.display_name === "string"
      ? item.display_name.slice(0, 500)
      : ""

  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    !address
  ) {
    return null
  }

  return { latitude, longitude, address }
}

async function fetchPlaces(query: string): Promise<Place[]> {
  const url = new URL(NOMINATIM_SEARCH_URL)
  url.searchParams.set("format", "jsonv2")
  url.searchParams.set("q", query)
  url.searchParams.set("limit", "6")
  url.searchParams.set("addressdetails", "0")
  url.searchParams.set("accept-language", "en")

  const response = await fetch(url, {
    headers: {
      "User-Agent": USER_AGENT,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  })

  if (!response.ok) {
    throw new Error(`Nominatim returned ${response.status}`)
  }

  const payload: unknown = await response.json()
  const items = Array.isArray(payload) ? (payload as NominatimResult[]) : []

  return items
    .map(toPlace)
    .filter((place): place is Place => place !== null)
}

async function fetchReversePlace(
  latitude: number,
  longitude: number,
): Promise<Place[]> {
  const url = new URL(NOMINATIM_REVERSE_URL)
  url.searchParams.set("format", "jsonv2")
  url.searchParams.set("lat", String(latitude))
  url.searchParams.set("lon", String(longitude))
  url.searchParams.set("zoom", "18")
  url.searchParams.set("addressdetails", "0")
  url.searchParams.set("accept-language", "en")

  const response = await fetch(url, {
    headers: {
      "User-Agent": USER_AGENT,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  })

  if (!response.ok) {
    throw new Error(`Nominatim returned ${response.status}`)
  }

  const payload: unknown = await response.json()

  if (typeof payload !== "object" || payload === null || Array.isArray(payload)) {
    return []
  }

  const place = toPlace(payload as NominatimResult)

  return place ? [place] : []
}

async function resolvePlaces(
  cacheKey: string,
  load: () => Promise<Place[]>,
): Promise<NextResponse> {
  const cached = cache.get(cacheKey)

  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json({ results: cached.results })
  }

  let pending = inFlight.get(cacheKey)

  if (!pending) {
    pending = scheduleUpstream(load)
    inFlight.set(cacheKey, pending)
    void pending
      .finally(() => inFlight.delete(cacheKey))
      .catch(() => {})
  }

  try {
    const results = await pending
    cache.set(cacheKey, {
      expiresAt:
        Date.now() +
        (results.length > 0 ? CACHE_TTL_MS : EMPTY_CACHE_TTL_MS),
      results,
    })
    pruneCache()

    return NextResponse.json({ results })
  } catch {
    return NextResponse.json({ results: [] }, { status: 502 })
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  const retryAfter = rateLimitRetryAfter(clientKey(request))

  if (retryAfter !== null) {
    return NextResponse.json(
      {
        results: [],
        error: "Too many place lookups. Please try again shortly.",
      },
      {
        status: 429,
        headers: { "Retry-After": String(retryAfter) },
      },
    )
  }

  const { searchParams } = request.nextUrl
  const latParam = searchParams.get("lat")
  const lonParam = searchParams.get("lon")

  if (latParam !== null || lonParam !== null) {
    const latitude = Number(latParam)
    const longitude = Number(lonParam)

    if (
      latParam === null ||
      lonParam === null ||
      latParam.trim() === "" ||
      lonParam.trim() === "" ||
      !Number.isFinite(latitude) ||
      latitude < -90 ||
      latitude > 90 ||
      !Number.isFinite(longitude) ||
      longitude < -180 ||
      longitude > 180
    ) {
      return NextResponse.json(
        {
          results: [],
          error: "Invalid coordinates.",
        },
        { status: 400 },
      )
    }

    const cacheKey = `reverse:${latitude.toFixed(5)},${longitude.toFixed(5)}`

    return resolvePlaces(cacheKey, () =>
      fetchReversePlace(latitude, longitude),
    )
  }

  const query = searchParams.get("q")?.trim() ?? ""

  if (query.length < MIN_QUERY_LENGTH) {
    return NextResponse.json({ results: [] })
  }

  if (query.length > MAX_QUERY_LENGTH) {
    return NextResponse.json(
      {
        results: [],
        error: "Search query is too long.",
      },
      { status: 400 },
    )
  }

  return resolvePlaces(query.toLowerCase(), () => fetchPlaces(query))
}
