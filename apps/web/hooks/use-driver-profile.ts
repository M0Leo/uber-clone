"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ApiError } from "@/lib/api-client"
import { driversApi } from "@/lib/drivers-api"
import type {
  CreateDriverProfileInput,
  DriverLocation,
  DriverProfile,
  DriverVehicle,
  UpdateDriverLocationInput,
  UpdateDriverProfileInput,
  UpdateDriverStatusInput,
  VehicleInput,
} from "@/lib/driver-types"
import { useAuthStore } from "@/stores/auth-store"

export const driverKeys = {
  all: ["driver"] as const,
  profile: (userId: string | null | undefined) =>
    ["driver", "profile", userId] as const,
  offer: (userId: string | null | undefined) =>
    ["driver", "offer", userId] as const,
  requests: (
    userId: string | null | undefined,
    latitude: number | null | undefined,
    longitude: number | null | undefined,
  ) => ["driver", "requests", userId, latitude, longitude] as const,
}

export function useDriverProfile() {
  const token = useAuthStore((state) => state.accessToken)
  const userId = useAuthStore((state) => state.user?.id)

  return useQuery({
    queryKey: driverKeys.profile(userId),
    queryFn: () => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return driversApi.profile(token)
    },
    enabled: Boolean(token && userId),
    retry: (failureCount, error) => {
      if (
        error instanceof ApiError &&
        error.code === "DRIVER_PROFILE_NOT_FOUND"
      ) {
        return false
      }

      return failureCount < 2
    },
  })
}

export function useCreateDriverProfile() {
  const token = useAuthStore((state) => state.accessToken)
  const userId = useAuthStore((state) => state.user?.id)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: CreateDriverProfileInput) => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return driversApi.createProfile(input, token)
    },
    onSuccess: (profile) => {
      queryClient.setQueryData(driverKeys.profile(userId), profile)
      void queryClient.invalidateQueries({ queryKey: driverKeys.all })
    },
  })
}

export function useUpdateDriverLicense() {
  const token = useAuthStore((state) => state.accessToken)
  const userId = useAuthStore((state) => state.user?.id)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: UpdateDriverProfileInput) => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return driversApi.updateProfile(input, token)
    },
    onSuccess: (profile) => {
      queryClient.setQueryData(driverKeys.profile(userId), profile)
      void queryClient.invalidateQueries({ queryKey: driverKeys.all })
    },
  })
}

export function useUpdateDriverStatus() {
  const token = useAuthStore((state) => state.accessToken)
  const userId = useAuthStore((state) => state.user?.id)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: UpdateDriverStatusInput) => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return driversApi.updateStatus(input, token)
    },
    onSuccess: (profile) => {
      queryClient.setQueryData(driverKeys.profile(userId), profile)
      void queryClient.invalidateQueries({ queryKey: driverKeys.all })
    },
  })
}

export function useUpdateDriverLocation() {
  const token = useAuthStore((state) => state.accessToken)
  const userId = useAuthStore((state) => state.user?.id)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: UpdateDriverLocationInput) => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return driversApi.updateLocation(input, token)
    },
    onSuccess: (location: DriverLocation) => {
      queryClient.setQueryData<DriverProfile>(
        driverKeys.profile(userId),
        (profile) =>
          profile ? { ...profile, currentLocation: location } : profile,
      )
      void queryClient.invalidateQueries({ queryKey: driverKeys.all })
    },
  })
}

export function useCreateVehicle() {
  const token = useAuthStore((state) => state.accessToken)
  const userId = useAuthStore((state) => state.user?.id)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: VehicleInput) => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return driversApi.createVehicle(input, token)
    },
    onSuccess: (vehicle: DriverVehicle) => {
      queryClient.setQueryData<DriverProfile>(
        driverKeys.profile(userId),
        (profile) => (profile ? { ...profile, vehicle } : profile),
      )
      void queryClient.invalidateQueries({ queryKey: driverKeys.all })
    },
  })
}

export function useUpdateVehicle() {
  const token = useAuthStore((state) => state.accessToken)
  const userId = useAuthStore((state) => state.user?.id)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (input: VehicleInput) => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return driversApi.updateVehicle(input, token)
    },
    onSuccess: (vehicle: DriverVehicle) => {
      queryClient.setQueryData<DriverProfile>(
        driverKeys.profile(userId),
        (profile) => (profile ? { ...profile, vehicle } : profile),
      )
      void queryClient.invalidateQueries({ queryKey: driverKeys.all })
    },
  })
}
