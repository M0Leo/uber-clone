import { NextRequest, NextResponse } from "next/server"

import type { Place } from "@/lib/ride-types"

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
const CACHE_TTL_MS = 60 * 60 * 1000
const MAX_CACHE_ENTRIES = 100

interface NominatimResult {
  lat: string
  lon: string
  display_name: string
}

interface CacheEntry {
  expiresAt: number
  results: Place[]
}

const cache = new Map<string, CacheEntry>()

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

export async function GET(request: NextRequest): Promise<NextResponse> {
  const query = request.nextUrl.searchParams.get("q")?.trim() ?? ""

  if (query.length < 3) {
    return NextResponse.json({ results: [] })
  }

  const cacheKey = query.toLowerCase()
  const cached = cache.get(cacheKey)

  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json({ results: cached.results })
  }

  const url = new URL(NOMINATIM_URL)
  url.searchParams.set("format", "jsonv2")
  url.searchParams.set("q", query)
  url.searchParams.set("limit", "6")
  url.searchParams.set("addressdetails", "0")
  url.searchParams.set("accept-language", "en")

  try {
    const response = await fetch(url, {
      headers: {
        "User-Agent": "relay-uber-clone/1.0 (demo)",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    })

    if (!response.ok) {
      throw new Error(`Nominatim returned ${response.status}`)
    }

    const payload: unknown = await response.json()
    const items = Array.isArray(payload) ? (payload as NominatimResult[]) : []
    const results = items
      .map(toPlace)
      .filter((place): place is Place => place !== null)

    cache.set(cacheKey, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      results,
    })
    pruneCache()

    return NextResponse.json({ results })
  } catch {
    return NextResponse.json({ results: [] }, { status: 502 })
  }
}
