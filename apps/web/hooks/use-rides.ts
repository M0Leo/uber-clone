"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ridesApi } from "@/lib/rides-api"
import type {
  ActiveRideResponse,
  CompleteRideInput,
  CreateRideInput,
  Place,
  Ride,
} from "@/lib/ride-types"
import { useAuthStore } from "@/stores/auth-store"

export const rideKeys = {
  all: ["rides"] as const,
  active: (userId: string | null | undefined) =>
    ["rides", "active", userId] as const,
  driverLocation: (rideId: string | null | undefined) =>
    ["rides", "driver-location", rideId] as const,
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
  const userId = useAuthStore((state) => state.user?.id)

  return useQuery({
    queryKey: rideKeys.active(userId),
    queryFn: () => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return ridesApi.active(token)
    },
    enabled: Boolean(token && userId),
    retry: 2,
    refetchInterval: (query) => {
      if (query.state.data?.ride) {
        return 10_000
      }

      return query.state.status === "error" ? 15_000 : false
    },
  })
}

export function useRiderDriverLocation(ride: Ride | null) {
  const token = useAuthStore((state) => state.accessToken)
  const rideId = ride?.id ?? null
  const isActive =
    ride?.status === "ACCEPTED" || ride?.status === "IN_PROGRESS"

  return useQuery({
    queryKey: rideKeys.driverLocation(rideId),
    queryFn: () => {
      if (!token || !rideId) {
        throw new Error("Not tracking an active ride")
      }

      return ridesApi.driverLocation(rideId, token)
    },
    enabled: Boolean(token && rideId && isActive),
    refetchInterval: isActive ? 5_000 : false,
    select: (data) => (isActive ? data : { location: null }),
  })
}

export function useArriveRide() {
  const token = useAuthStore((state) => state.accessToken)
  const userId = useAuthStore((state) => state.user?.id)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (rideId: string) => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return ridesApi.arrive(rideId, token)
    },
    onSuccess: (ride) => {
      queryClient.setQueryData<ActiveRideResponse>(rideKeys.active(userId), {
        ride,
      })
      void queryClient.invalidateQueries({ queryKey: rideKeys.all })
    },
  })
}

export function useStartRide() {
  const token = useAuthStore((state) => state.accessToken)
  const userId = useAuthStore((state) => state.user?.id)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (rideId: string) => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return ridesApi.start(rideId, token)
    },
    onSuccess: (ride) => {
      queryClient.setQueryData<ActiveRideResponse>(rideKeys.active(userId), {
        ride,
      })
      void queryClient.invalidateQueries({ queryKey: rideKeys.all })
    },
  })
}

export function useCompleteRide() {
  const token = useAuthStore((state) => state.accessToken)
  const userId = useAuthStore((state) => state.user?.id)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      rideId,
      input,
    }: {
      rideId: string
      input: CompleteRideInput
    }) => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return ridesApi.complete(rideId, input, token)
    },
    onSuccess: () => {
      queryClient.setQueryData<ActiveRideResponse>(rideKeys.active(userId), {
        ride: null,
      })
      void queryClient.invalidateQueries({ queryKey: rideKeys.all })
    },
  })
}

export function useRideEstimate(pickup: Place | null, dropoff: Place | null) {
  const token = useAuthStore((state) => state.accessToken)
  const canEstimate = Boolean(
    token &&
    pickup &&
    dropoff &&
    (pickup.latitude !== dropoff.latitude ||
      pickup.longitude !== dropoff.longitude)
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

export function useUpdateRideFare() {
  const token = useAuthStore((state) => state.accessToken)
  const userId = useAuthStore((state) => state.user?.id)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ rideId, fare }: { rideId: string; fare: number }) => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return ridesApi.updateFare(rideId, { fare }, token)
    },
    onSuccess: (ride) => {
      queryClient.setQueryData<ActiveRideResponse>(rideKeys.active(userId), {
        ride,
      })
      void queryClient.invalidateQueries({ queryKey: rideKeys.all })
    },
  })
}

export function useCancelRide() {
  const token = useAuthStore((state) => state.accessToken)
  const userId = useAuthStore((state) => state.user?.id)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (rideId: string) => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return ridesApi.cancel(rideId, token)
    },
    onSuccess: () => {
      queryClient.setQueryData<ActiveRideResponse>(rideKeys.active(userId), {
        ride: null,
      })
      void queryClient.invalidateQueries({ queryKey: rideKeys.all })
    },
  })
}

export function useCreateRide() {
  const token = useAuthStore((state) => state.accessToken)
  const userId = useAuthStore((state) => state.user?.id)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: CreateRideInput) => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return ridesApi.create(input, token)
    },
    onSuccess: (ride) => {
      queryClient.setQueryData<ActiveRideResponse>(rideKeys.active(userId), {
        ride,
      })
      void queryClient.invalidateQueries({ queryKey: rideKeys.all })
    },
  })
}
