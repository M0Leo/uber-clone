"use client"

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query"
import { useEffect, useState } from "react"
import {
  ridesApi,
  type ArrivalRouteResponse,
  type MapCoordinates,
} from "@/lib/rides-api"
import type {
  ActiveRideResponse,
  CompleteRideInput,
  CreateRideInput,
  Place,
  Ride,
  RideStatus,
} from "@/lib/ride-types"
import { useAuthStore } from "@/stores/auth-store"
import { driverKeys } from "./use-driver-profile"

const ARRIVAL_ROUTE_MOVE_THRESHOLD_M = 50
const EARTH_RADIUS_M = 6_371_000

function distanceMeters(left: MapCoordinates, right: MapCoordinates): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180
  const latitudeDelta = toRadians(right.latitude - left.latitude)
  const longitudeDelta = toRadians(right.longitude - left.longitude)
  const leftLatitude = toRadians(left.latitude)
  const rightLatitude = toRadians(right.latitude)

  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(leftLatitude) *
      Math.cos(rightLatitude) *
      Math.sin(longitudeDelta / 2) ** 2

  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(haversine))
}

export const rideKeys = {
  all: ["rides"] as const,
  active: (userId: string | null | undefined) =>
    ["rides", "active", userId] as const,
  history: (
    userId: string | null | undefined,
    page: number,
    limit: number,
    status: RideStatus | undefined
  ) => ["rides", "history", userId, page, limit, status ?? "ALL"] as const,
  arrivalRoute: (
    rideId: string | null | undefined,
    latitude: number | undefined,
    longitude: number | undefined
  ) => ["rides", "arrival-route", rideId, latitude, longitude] as const,
  driverLocation: (rideId: string | null | undefined) =>
    ["rides", "driver-location", rideId] as const,
  nearbyDrivers: (rideId: string | null | undefined) =>
    ["rides", "nearby-drivers", rideId] as const,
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

export function useRateRide() {
  const token = useAuthStore((state) => state.accessToken)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: { rideId: string; rating: number }) => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return ridesApi.rateRide(input.rideId, input.rating, token)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: rideKeys.all })
      void queryClient.invalidateQueries({ queryKey: driverKeys.all })
    },
  })
}

export function useRideHistory({
  page = 1,
  limit = 20,
  status,
}: {
  page?: number
  limit?: number
  status?: RideStatus
} = {}) {
  const token = useAuthStore((state) => state.accessToken)
  const userId = useAuthStore((state) => state.user?.id)

  return useQuery({
    queryKey: rideKeys.history(userId, page, limit, status),
    queryFn: () => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return ridesApi.history({ page, limit, status }, token)
    },
    enabled: Boolean(token && userId),
    placeholderData: keepPreviousData,
    retry: 2,
  })
}

export function useRiderDriverLocation(ride: Ride | null) {
  const token = useAuthStore((state) => state.accessToken)
  const rideId = ride?.id ?? null
  const isActive = ride?.status === "ACCEPTED" || ride?.status === "IN_PROGRESS"

  return useQuery({
    queryKey: rideKeys.driverLocation(rideId),
    queryFn: () => {
      if (!token || !rideId) {
        throw new Error("Not tracking an active ride")
      }

      return ridesApi.driverLocation(rideId, token)
    },
    enabled: Boolean(token && rideId && isActive),
    refetchInterval: isActive ? 30_000 : false,
    select: (data) => (isActive ? data : { location: null }),
  })
}

export function useArrivalRoute(
  ride: Ride | null,
  location: MapCoordinates | null
) {
  const token = useAuthStore((state) => state.accessToken)
  const rideId = ride?.id ?? null
  const isArriving = ride?.status === "ACCEPTED" && !ride.arrivedAt
  const [routedLocation, setRoutedLocation] =
    useState<MapCoordinates | null>(null)

  useEffect(() => {
    if (!location) {
      setRoutedLocation(null)
      return
    }

    setRoutedLocation((previous) => {
      if (
        previous &&
        distanceMeters(previous, location) < ARRIVAL_ROUTE_MOVE_THRESHOLD_M
      ) {
        return previous
      }

      return {
        latitude: location.latitude,
        longitude: location.longitude,
      }
    })
  }, [location?.latitude, location?.longitude])

  const enabled = Boolean(token && rideId && isArriving && routedLocation)

  return useQuery<ArrivalRouteResponse>({
    queryKey: rideKeys.arrivalRoute(
      rideId,
      routedLocation?.latitude,
      routedLocation?.longitude
    ),
    queryFn: () => {
      if (!token || !rideId || !routedLocation) {
        throw new Error("Not tracking an arriving driver")
      }

      return ridesApi.arrivalRoute(rideId, routedLocation, token)
    },
    enabled,
    refetchInterval: enabled ? 30_000 : false,
    select: (data) => (isArriving ? data : { route: null }),
  })
}

export function useNearbyDrivers(ride: Ride | null) {
  const token = useAuthStore((state) => state.accessToken)
  const rideId = ride?.id ?? null
  const isSearching = ride?.status === "REQUESTED"

  return useQuery({
    queryKey: rideKeys.nearbyDrivers(rideId),
    queryFn: () => {
      if (!token || !rideId) {
        throw new Error("Not searching for a ride")
      }

      return ridesApi.nearbyDrivers(rideId, token)
    },
    enabled: Boolean(token && rideId && isSearching),
    refetchInterval: isSearching ? 30_000 : false,
    select: (data) => (isSearching ? data : { drivers: [] }),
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
        dispatchState: ride?.status === "REQUESTED" ? "SEARCHING" : null,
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
        dispatchState: ride?.status === "REQUESTED" ? "SEARCHING" : null,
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
        dispatchState: null,
      })
      void queryClient.invalidateQueries({ queryKey: rideKeys.all })
      void queryClient.invalidateQueries({ queryKey: driverKeys.all })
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
        dispatchState: ride?.status === "REQUESTED" ? "SEARCHING" : null,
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
        dispatchState: null,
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
        dispatchState: ride?.status === "REQUESTED" ? "SEARCHING" : null,
      })
      void queryClient.invalidateQueries({ queryKey: rideKeys.all })
    },
  })
}
