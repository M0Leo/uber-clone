"use client"

import { useEffect, useRef, useState } from "react"
import type { MapCoordinates } from "@/lib/map-types"
import { driversApi } from "@/lib/drivers-api"
import { useAuthStore } from "@/stores/auth-store"
import { useUpdateDriverLocation } from "./use-driver-profile"
import { useGeolocation } from "./use-geolocation"

export type DriverLocationMode = "off" | "online" | "active"

export interface DriverLocationState {
  coordinates: MapCoordinates | null
  status: "idle" | "locating" | "ready" | "denied" | "unavailable"
  error: string | null
  updatedAt: string | null
  lastSharedAt: string | null
  refresh: () => void
}

const SHARE_INTERVAL_MS: Record<Exclude<DriverLocationMode, "off">, number> = {
  online: 30_000,
  active: 10_000,
}

function useDriverHeartbeat(enabled: boolean) {
  const token = useAuthStore((state) => state.accessToken)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!enabled || !token) return

    let cancelled = false
    const send = () => {
      void driversApi
        .heartbeat(token)
        .then(() => {
          if (!cancelled) setError(null)
        })
        .catch((heartbeatError) => {
          if (!cancelled) {
            setError(
              heartbeatError instanceof Error
                ? heartbeatError.message
                : "Unable to refresh your availability.",
            )
          }
        })
    }

    send()
    const timer = window.setInterval(send, 10_000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [enabled, token])

  return error
}

export function useDriverLocationPublisher({
  mode,
  locate,
}: {
  mode: DriverLocationMode
  locate: boolean
}): DriverLocationState {
  const intervalMs = mode === "off" ? 0 : SHARE_INTERVAL_MS[mode]
  const geolocation = useGeolocation({ enabled: locate, intervalMs })
  const { mutate: shareLocation } = useUpdateDriverLocation()
  const heartbeatError = useDriverHeartbeat(mode !== "off")
  const lastAttemptAt = useRef(0)
  const [lastSharedAt, setLastSharedAt] = useState<string | null>(null)
  const [shareError, setShareError] = useState<string | null>(null)

  useEffect(() => {
    if (mode === "off" || !geolocation.coordinates) {
      return
    }

    const now = Date.now()

    if (
      lastAttemptAt.current > 0 &&
      now - lastAttemptAt.current < SHARE_INTERVAL_MS[mode]
    ) {
      return
    }

    lastAttemptAt.current = now
    shareLocation(
      {
        latitude: geolocation.coordinates.latitude,
        longitude: geolocation.coordinates.longitude,
      },
      {
        onSuccess: () => {
          setLastSharedAt(new Date().toISOString())
          setShareError(null)
        },
        onError: (error) => {
          setShareError(
            error instanceof Error
              ? error.message
              : "Unable to share your location.",
          )
        },
      },
    )
  }, [
    mode,
    geolocation.coordinates,
    geolocation.updatedAt,
    shareLocation,
  ])

  return {
    coordinates: geolocation.coordinates,
    status: geolocation.status,
    error: shareError ?? heartbeatError ?? geolocation.error,
    updatedAt: geolocation.updatedAt,
    lastSharedAt,
    refresh: geolocation.refresh,
  }
}
