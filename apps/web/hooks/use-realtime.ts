"use client"

import { useEffect, useRef } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { REALTIME_EVENTS, type DriverLocationUpdatedPayload } from "@repo/shared"

import { useRealtime } from "@/components/app/realtime-provider"
import { driverKeys } from "@/hooks/use-driver-profile"
import { paymentKeys } from "@/lib/payment-types"
import { rideKeys } from "@/hooks/use-rides"
import type {
  ActiveRideResponse,
  DriverLocationResponse,
  NearbyDriversResponse,
} from "@/lib/ride-types"

export { useRealtime } from "@/components/app/realtime-provider"

export function useRealtimeEvent(
  event: string,
  handler: (payload: unknown) => void,
) {
  const { socket } = useRealtime()
  const handlerRef = useRef(handler)
  handlerRef.current = handler

  useEffect(() => {
    if (!socket) {
      return
    }

    const wrapper = (payload: unknown) => {
      handlerRef.current(payload)
    }

    socket.on(event, wrapper)

    return () => {
      socket.off(event, wrapper)
    }
  }, [socket, event])
}

const NEARBY_DRIVER_RADIUS_M = 3000

function distanceMeters(
  left: { latitude: number; longitude: number },
  right: { latitude: number; longitude: number },
) {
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

  return 2 * 6_371_000 * Math.asin(Math.sqrt(haversine))
}

function isDriverLocationPayload(
  value: unknown,
): value is DriverLocationUpdatedPayload {
  if (!value || typeof value !== "object") return false

  const candidate = value as Record<string, unknown>
  return (
    typeof candidate.driverId === "string" &&
    typeof candidate.latitude === "number" &&
    typeof candidate.longitude === "number" &&
    typeof candidate.updatedAt === "string" &&
    typeof candidate.available === "boolean"
  )
}

export function useDriverLocationRealtimeSync() {
  const queryClient = useQueryClient()

  useRealtimeEvent(REALTIME_EVENTS.driverLocationUpdated, (payload) => {
    if (!isDriverLocationPayload(payload)) return

    const activeRides = queryClient.getQueriesData<ActiveRideResponse>({
      queryKey: rideKeys.all,
    })

    for (const [, active] of activeRides) {
      const ride = active?.ride
      if (!ride) continue

      if (ride.status === "REQUESTED") {
        queryClient.setQueryData<NearbyDriversResponse>(
          rideKeys.nearbyDrivers(ride.id),
          (current) => {
            const drivers = current?.drivers ?? []
            const withoutDriver = drivers.filter(
              (driver) => driver.driverId !== payload.driverId,
            )
            const withinRadius =
              distanceMeters(ride.pickup, payload) <= NEARBY_DRIVER_RADIUS_M

            if (!payload.available || !withinRadius) {
              if (withoutDriver.length === drivers.length) return current
              return { drivers: withoutDriver }
            }

            return {
              drivers: [
                ...withoutDriver,
                {
                  driverId: payload.driverId,
                  latitude: payload.latitude,
                  longitude: payload.longitude,
                  updatedAt: payload.updatedAt,
                },
              ],
            }
          },
        )
        continue
      }

      if (
        (ride.status === "ACCEPTED" || ride.status === "IN_PROGRESS") &&
        ride.driverId === payload.driverId
      ) {
        queryClient.setQueryData<DriverLocationResponse>(
          rideKeys.driverLocation(ride.id),
          {
            location: {
              latitude: payload.latitude,
              longitude: payload.longitude,
              updatedAt: payload.updatedAt,
            },
          },
        )
      }
    }
  })
}

export function useRideRealtimeSync() {
  const queryClient = useQueryClient()

  useRealtimeEvent(REALTIME_EVENTS.rideUpdated, () => {
    void queryClient.invalidateQueries({ queryKey: rideKeys.all })
    void queryClient.invalidateQueries({ queryKey: driverKeys.all })
  })

  useRealtimeEvent(REALTIME_EVENTS.rideSearching, () => {
    void queryClient.invalidateQueries({ queryKey: rideKeys.all })
  })

  useRealtimeEvent(REALTIME_EVENTS.paymentUpdated, () => {
    void queryClient.invalidateQueries({ queryKey: paymentKeys.all })
    void queryClient.invalidateQueries({ queryKey: rideKeys.all })
    void queryClient.invalidateQueries({ queryKey: driverKeys.all })
  })

  useDriverLocationRealtimeSync()
}
