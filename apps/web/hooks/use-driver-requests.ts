"use client"

import { useQuery } from "@tanstack/react-query"
import { driversApi } from "@/lib/drivers-api"
import type { MapCoordinates } from "@/lib/map-types"
import { useAuthStore } from "@/stores/auth-store"
import { driverKeys } from "./use-driver-profile"

export function useNearbyRideRequests(
  location: MapCoordinates | null,
  enabled: boolean,
) {
  const token = useAuthStore((state) => state.accessToken)
  const userId = useAuthStore((state) => state.user?.id)

  return useQuery({
    queryKey: driverKeys.requests(
      userId,
      location?.latitude,
      location?.longitude,
    ),
    queryFn: () => {
      if (!token || !location) {
        throw new Error("Location is required to load ride requests")
      }

      return driversApi.rideRequests(
        {
          latitude: location.latitude,
          longitude: location.longitude,
          radiusKm: 5,
          limit: 20,
        },
        token,
      )
    },
    enabled: enabled && Boolean(token && userId && location),
    refetchInterval: 4_500,
    retry: 1,
  })
}
