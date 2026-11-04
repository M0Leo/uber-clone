import type { Place } from "./ride-types"

interface PlacesResponse {
  results: Place[]
  error?: string
}

async function requestPlaces(
  url: string,
  signal: AbortSignal | undefined,
  fallbackMessage: string,
): Promise<Place[]> {
  const response = await fetch(url, {
    signal,
    cache: "no-store",
    headers: { Accept: "application/json" },
  })

  if (!response.ok) {
    let message = fallbackMessage

    try {
      const payload = (await response.json()) as PlacesResponse

      if (typeof payload.error === "string" && payload.error.length > 0) {
        message = payload.error
      }
    } catch {
      // Keep the generic message when the error body is not JSON.
    }

    throw new Error(message)
  }

  const data = (await response.json()) as PlacesResponse

  return Array.isArray(data.results) ? data.results : []
}

export async function searchPlaces(
  query: string,
  signal?: AbortSignal,
): Promise<Place[]> {
  return requestPlaces(
    `/api/places?q=${encodeURIComponent(query)}`,
    signal,
    "Place search failed",
  )
}

export async function reverseGeocode(
  latitude: number,
  longitude: number,
  signal?: AbortSignal,
): Promise<Place | null> {
  const results = await requestPlaces(
    `/api/places?lat=${latitude}&lon=${longitude}`,
    signal,
    "Address lookup failed",
  )

  return results[0] ?? null
}
