import type { Place } from "./ride-types"

interface PlacesResponse {
  results: Place[]
  error?: string
}

export async function searchPlaces(
  query: string,
  signal?: AbortSignal,
): Promise<Place[]> {
  const response = await fetch(
    `/api/places?q=${encodeURIComponent(query)}`,
    {
      signal,
      cache: "no-store",
      headers: { Accept: "application/json" },
    },
  )

  if (!response.ok) {
    let message = "Place search failed"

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
