"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ridesApi } from "@/lib/rides-api"
import type {
  ActiveRideResponse,
  CreateRideInput,
  Place,
} from "@/lib/ride-types"
import { useAuthStore } from "@/stores/auth-store"

export const rideKeys = {
  active: ["rides", "active"] as const,
  estimate: (pickup: Place | null, dropoff: Place | null) =>
    [
      "rides",
      "estimate",
      pickup?.latitude,
      pickup?.longitude,
      dropoff?.latitude,
      dropoff?.longitude,
    ] as const,
}

export function useActiveRide() {
  const token = useAuthStore((state) => state.accessToken)

  return useQuery({
    queryKey: rideKeys.active,
    queryFn: () => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return ridesApi.active(token)
    },
    enabled: Boolean(token),
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.ride ? 10_000 : false,
  })
}

export function useRideEstimate(
  pickup: Place | null,
  dropoff: Place | null,
) {
  const token = useAuthStore((state) => state.accessToken)
  const canEstimate = Boolean(
    token &&
      pickup &&
      dropoff &&
      (pickup.latitude !== dropoff.latitude ||
        pickup.longitude !== dropoff.longitude),
  )

  return useQuery({
    queryKey: rideKeys.estimate(pickup, dropoff),
    queryFn: () => {
      if (!token || !pickup || !dropoff) {
        throw new Error("Not ready to estimate")
      }

      return ridesApi.estimate({ pickup, dropoff }, token)
    },
    enabled: canEstimate,
    retry: false,
    staleTime: 30_000,
  })
}

export function useCreateRide() {
  const token = useAuthStore((state) => state.accessToken)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: CreateRideInput) => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return ridesApi.create(input, token)
    },
    onSuccess: (ride) => {
      queryClient.setQueryData<ActiveRideResponse>(rideKeys.active, { ride })
      void queryClient.invalidateQueries({ queryKey: rideKeys.active })
    },
  })
}
