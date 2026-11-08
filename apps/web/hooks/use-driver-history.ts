"use client"

import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { driversApi } from "@/lib/drivers-api"
import type { EarningsGranularity } from "@/lib/driver-types"
import type { PaymentStatus, RideStatus } from "@/lib/ride-types"
import { useAuthStore } from "@/stores/auth-store"

export const driverHistoryKeys = {
  rides: (
    userId: string | null | undefined,
    page: number,
    limit: number,
    status: RideStatus | undefined
  ) => ["driver", "rides", userId, page, limit, status ?? "ALL"] as const,
  earnings: (
    userId: string | null | undefined,
    granularity: EarningsGranularity,
    status: PaymentStatus | undefined
  ) =>
    ["driver", "earnings", userId, granularity, status ?? "SUCCEEDED"] as const,
}

export function useDriverRides({
  page = 1,
  limit = 10,
  status,
}: {
  page?: number
  limit?: number
  status?: RideStatus
} = {}) {
  const token = useAuthStore((state) => state.accessToken)
  const userId = useAuthStore((state) => state.user?.id)

  return useQuery({
    queryKey: driverHistoryKeys.rides(userId, page, limit, status),
    queryFn: () => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return driversApi.rides({ page, limit, status }, token)
    },
    enabled: Boolean(token && userId),
    placeholderData: keepPreviousData,
    retry: 2,
  })
}

export function useDriverEarnings({
  granularity = "day",
  status,
}: {
  granularity?: EarningsGranularity
  status?: PaymentStatus
} = {}) {
  const token = useAuthStore((state) => state.accessToken)
  const userId = useAuthStore((state) => state.user?.id)

  return useQuery({
    queryKey: driverHistoryKeys.earnings(userId, granularity, status),
    queryFn: () => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return driversApi.earnings({ granularity, status }, token)
    },
    enabled: Boolean(token && userId),
    placeholderData: keepPreviousData,
    retry: 2,
  })
}
