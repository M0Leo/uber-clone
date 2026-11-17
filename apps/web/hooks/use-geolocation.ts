"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import {
  GeolocationError,
  getCurrentPosition,
  watchPosition,
} from "@/lib/geolocation"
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
}: {
  enabled: boolean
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

  const applyPosition = useCallback((next: MapCoordinates) => {
    if (!mounted.current) {
      return
    }

    setCoordinates(next)
    setUpdatedAt(new Date().toISOString())
    setStatus("ready")
    setError(null)
  }, [])

  const applyError = useCallback((cause: unknown) => {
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
  }, [])

  const requestFix = useCallback(async () => {
    setStatus("locating")

    try {
      applyPosition(await getCurrentPosition())
    } catch (cause) {
      applyError(cause)
    }
  }, [applyError, applyPosition])

  useEffect(() => {
    if (!enabled) {
      return
    }

    const clearWatch = watchPosition(applyPosition, applyError)
    const onVisibilityChange = () => {
      if (!document.hidden) {
        void requestFix()
      }
    }

    document.addEventListener("visibilitychange", onVisibilityChange)

    return () => {
      clearWatch()
      document.removeEventListener("visibilitychange", onVisibilityChange)
    }
  }, [enabled, applyError, applyPosition, requestFix])

  const refresh = useCallback(() => {
    void requestFix()
  }, [requestFix])

  return {
    coordinates,
    status: !enabled ? "idle" : status === "idle" ? "locating" : status,
    error: enabled ? error : null,
    updatedAt,
    refresh,
  }
}
