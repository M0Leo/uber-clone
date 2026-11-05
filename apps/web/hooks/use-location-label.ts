"use client"

import { useQuery } from "@tanstack/react-query"

import { reverseGeocode } from "@/lib/places-api"
import type { MapCoordinates } from "@/lib/map-types"

export function useLocationLabel(coordinates: MapCoordinates | null) {
  return useQuery({
    queryKey: [
      "geocode",
      coordinates?.latitude ?? null,
      coordinates?.longitude ?? null,
    ],
    queryFn: ({ signal }) => {
      if (!coordinates) {
        return null
      }

      return reverseGeocode(coordinates.latitude, coordinates.longitude, signal)
    },
    enabled: coordinates !== null,
    staleTime: 5 * 60_000,
  })
}
