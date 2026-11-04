import type { Place } from "./ride-types"

interface PlacesResponse {
  results: Place[]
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
    throw new Error("Place search failed")
  }

  const data = (await response.json()) as PlacesResponse

  return Array.isArray(data.results) ? data.results : []
}
