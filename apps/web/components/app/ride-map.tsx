"use client"

import { useEffect, useRef, useState } from "react"
import { useTheme } from "next-themes"
import {
  GeolocateControl,
  LngLatBounds,
  Map,
  Marker,
  NavigationControl,
  setWorkerUrl,
  type MapLibreMap,
} from "maplibre-gl"
import "maplibre-gl/dist/maplibre-gl.css"

import type { Place } from "@/lib/ride-types"

const LIGHT_STYLE = "https://tiles.openfreemap.org/styles/positron"
const DARK_STYLE = "https://tiles.openfreemap.org/styles/dark"
const DEFAULT_CENTER: [number, number] = [32.716, 26.155]
const DEFAULT_ZOOM = 12

interface RideMapProps {
  pickup?: Place | null
  dropoff?: Place | null
}

function createMarkerElement(className: string, label: string): HTMLDivElement {
  const element = document.createElement("div")

  element.className = className
  element.setAttribute("role", "img")
  element.setAttribute("aria-label", label)

  return element
}

export function RideMap({ pickup, dropoff }: RideMapProps) {
  const mapContainer = useRef<HTMLDivElement>(null)
  const mapInstance = useRef<MapLibreMap | null>(null)
  const pickupMarker = useRef<Marker | null>(null)
  const dropoffMarker = useRef<Marker | null>(null)
  const [isReady, setIsReady] = useState(false)
  const [hasError, setHasError] = useState(false)
  const { resolvedTheme } = useTheme()

  const styleUrl = resolvedTheme === "dark" ? DARK_STYLE : LIGHT_STYLE
  const currentStyle = useRef(styleUrl)

  useEffect(() => {
    if (!mapContainer.current || mapInstance.current) return

    setWorkerUrl(
      new URL(
        "maplibre-gl/dist/maplibre-gl-worker.mjs",
        import.meta.url,
      ).toString(),
    )

    let map: MapLibreMap

    try {
      map = new Map({
        container: mapContainer.current,
        style: currentStyle.current,
        center: DEFAULT_CENTER,
        zoom: DEFAULT_ZOOM,
      })
    } catch {
      queueMicrotask(() => setHasError(true))
      return
    }

    map.addControl(new NavigationControl(), "top-right")
    map.addControl(
      new GeolocateControl({
        positionOptions: { enableHighAccuracy: true },
        trackUserLocation: true,
        showAccuracyCircle: false,
      }),
      "bottom-right",
    )

    let loadTimeout: number | undefined

    const clearLoadTimeout = () => {
      if (loadTimeout !== undefined) {
        window.clearTimeout(loadTimeout)
        loadTimeout = undefined
      }
    }

    const handleLoad = () => {
      clearLoadTimeout()
      setHasError(false)
      setIsReady(true)
    }

    const handleStyleLoad = () => {
      setHasError(false)
    }

    const handleError = () => {
      // Tile errors after a successful style load are transient; a style or
      // network failure before load leaves the map unusable, so surface it.
      if (!map.isStyleLoaded()) {
        setHasError(true)
      }
    }

    loadTimeout = window.setTimeout(() => {
      if (!map.loaded()) {
        setHasError(true)
      }
    }, 12_000)

    map.once("load", handleLoad)
    map.on("style.load", handleStyleLoad)
    map.on("error", handleError)
    mapInstance.current = map

    return () => {
      clearLoadTimeout()
      map.off("load", handleLoad)
      map.off("style.load", handleStyleLoad)
      map.off("error", handleError)
      map.remove()
      mapInstance.current = null
    }
  }, [])

  useEffect(() => {
    if (currentStyle.current === styleUrl) return

    currentStyle.current = styleUrl
    mapInstance.current?.setStyle(styleUrl)
  }, [styleUrl])

  useEffect(() => {
    if (!isReady) return

    const map = mapInstance.current

    if (!map) return

    pickupMarker.current?.remove()
    dropoffMarker.current?.remove()
    pickupMarker.current = null
    dropoffMarker.current = null

    const coordinates: [number, number][] = []

    if (pickup) {
      const element = createMarkerElement(
        "size-4 rounded-full border-2 border-background bg-signal shadow-md",
        "Pickup",
      )

      pickupMarker.current = new Marker({ element })
        .setLngLat([pickup.longitude, pickup.latitude])
        .addTo(map)
      coordinates.push([pickup.longitude, pickup.latitude])
    }

    if (dropoff) {
      const element = createMarkerElement(
        "size-4 rounded-full border-2 border-background bg-foreground shadow-md",
        "Destination",
      )

      dropoffMarker.current = new Marker({ element })
        .setLngLat([dropoff.longitude, dropoff.latitude])
        .addTo(map)
      coordinates.push([dropoff.longitude, dropoff.latitude])
    }

    const [first, second] = coordinates

    if (first && second) {
      map.fitBounds(new LngLatBounds(first, second), {
        padding: 64,
        maxZoom: 14,
        duration: 600,
      })
    } else if (first) {
      map.easeTo({ center: first, zoom: 14, duration: 600 })
    }

    return () => {
      pickupMarker.current?.remove()
      dropoffMarker.current?.remove()
      pickupMarker.current = null
      dropoffMarker.current = null
    }
  }, [dropoff, isReady, pickup])

  return (
    <div className="relative h-full min-h-125 w-full">
      <div
        ref={mapContainer}
        role="region"
        aria-label="Interactive map"
        className="h-full min-h-125 w-full"
      />

      {hasError && (
        <div
          role="alert"
          className="absolute inset-0 grid place-items-center bg-background/90 p-6 text-center backdrop-blur-sm"
        >
          <div>
            <p className="font-medium">Map unavailable</p>
            <p className="mt-1 max-w-xs text-sm text-muted-foreground">
              Your browser could not load the map. You can still enter your
              route in the booking panel.
            </p>
          </div>
        </div>
      )}
    </div>
  )
}
