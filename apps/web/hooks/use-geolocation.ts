"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { GeolocationError, getCurrentPosition } from "@/lib/geolocation"
import type { MapCoordinates } from "@/lib/map-types"

export type GeolocationStatus =
  | "idle"
  | "locating"
  | "ready"
  | "denied"
  | "unavailable"

export interface GeolocationState {
  coordinates: MapCoordinates | null
  status: GeolocationStatus
  error: string | null
  updatedAt: string | null
  refresh: () => void
}

export function useGeolocation({
  enabled,
  intervalMs = 0,
}: {
  enabled: boolean
  intervalMs?: number
}): GeolocationState {
  const [coordinates, setCoordinates] = useState<MapCoordinates | null>(null)
  const [status, setStatus] = useState<GeolocationStatus>("idle")
  const [error, setError] = useState<string | null>(null)
  const [updatedAt, setUpdatedAt] = useState<string | null>(null)
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true

    return () => {
      mounted.current = false
    }
  }, [])

  const requestFix = useCallback(async () => {
    setStatus("locating")

    try {
      const next = await getCurrentPosition()

      if (!mounted.current) {
        return
      }

      setCoordinates(next)
      setUpdatedAt(new Date().toISOString())
      setStatus("ready")
      setError(null)
    } catch (cause) {
      if (!mounted.current) {
        return
      }

      setStatus(
        cause instanceof GeolocationError && cause.reason === "denied"
          ? "denied"
          : "unavailable",
      )
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to get your location.",
      )
    }
  }, [])

  useEffect(() => {
    if (!enabled) {
      setStatus("idle")
      return
    }

    let timer: ReturnType<typeof setInterval> | undefined
    const poll = () => {
      if (document.hidden) {
        return
      }

      void requestFix()
    }

    void requestFix()

    if (intervalMs > 0) {
      timer = setInterval(poll, intervalMs)
    }

    const onVisibilityChange = () => {
      if (!document.hidden) {
        void requestFix()
      }
    }

    document.addEventListener("visibilitychange", onVisibilityChange)

    return () => {
      if (timer) {
        clearInterval(timer)
      }

      document.removeEventListener("visibilitychange", onVisibilityChange)
    }
  }, [enabled, intervalMs, requestFix])

  const refresh = useCallback(() => {
    void requestFix()
  }, [requestFix])

  return { coordinates, status, error, updatedAt, refresh }
}
