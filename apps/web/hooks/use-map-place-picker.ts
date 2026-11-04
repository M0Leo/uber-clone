"use client"

import { useEffect, useRef, useState } from "react"

import type { MapCoordinates, MapTarget } from "@/lib/map-types"
import { reverseGeocode } from "@/lib/places-api"
import type { Place } from "@/lib/ride-types"

interface UseMapPlacePickerOptions {
  dropoff: Place | null
  setPickup: (updater: (current: Place | null) => Place | null) => void
  setDropoff: (updater: (current: Place | null) => Place | null) => void
  onPlaceChange?: (target: MapTarget, place: Place) => void
}

interface UseMapPlacePickerResult {
  activeTarget: MapTarget
  setActiveTarget: (target: MapTarget) => void
  isResolving: boolean
  handleMapClick: (coordinates: MapCoordinates) => void
  reset: () => void
}

function sameCoordinates(first: Place, second: Place): boolean {
  return (
    first.latitude === second.latitude &&
    first.longitude === second.longitude
  )
}

function pinnedAddress({ latitude, longitude }: MapCoordinates): string {
  return `Pinned location (${latitude.toFixed(5)}, ${longitude.toFixed(5)})`
}

export function useMapPlacePicker({
  dropoff,
  setPickup,
  setDropoff,
  onPlaceChange,
}: UseMapPlacePickerOptions): UseMapPlacePickerResult {
  const [activeTarget, setActiveTarget] = useState<MapTarget>("pickup")
  const [isResolving, setIsResolving] = useState(false)
  const requestRef = useRef<AbortController | null>(null)

  useEffect(() => {
    return () => {
      requestRef.current?.abort()
      requestRef.current = null
    }
  }, [])

  function reset(): void {
    requestRef.current?.abort()
    requestRef.current = null

    setIsResolving(false)
    setActiveTarget("pickup")

    setPickup(() => null)
    setDropoff(() => null)
  }

  function handleMapClick(coordinates: MapCoordinates): void {
    const target = activeTarget
    const place: Place = {
      latitude: coordinates.latitude,
      longitude: coordinates.longitude,
      address: pinnedAddress(coordinates),
    }
    const setPlace = target === "pickup" ? setPickup : setDropoff

    setPlace(() => place)
    onPlaceChange?.(target, place)

    if (target === "pickup" && !dropoff) {
      setActiveTarget("dropoff")
    }

    requestRef.current?.abort()

    const controller = new AbortController()
    requestRef.current = controller
    setIsResolving(true)

    void reverseGeocode(
      coordinates.latitude,
      coordinates.longitude,
      controller.signal,
    )
      .then((resolved) => {
        if (!resolved || controller.signal.aborted) {
          return
        }

        setPlace((current) =>
          current && sameCoordinates(current, place)
            ? { ...current, address: resolved.address }
            : current,
        )
      })
      .catch(() => {
        // Keep the pinned coordinate label when reverse geocoding fails.
      })
      .finally(() => {
        if (requestRef.current === controller) {
          requestRef.current = null
          setIsResolving(false)
        }
      })
  }

  return {
    activeTarget,
    setActiveTarget,
    isResolving,
    handleMapClick,
    reset,
  }
}
