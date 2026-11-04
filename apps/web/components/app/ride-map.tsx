"use client"

import { useEffect, useRef, useState } from "react"
import { useTheme } from "next-themes"
import {
  GeolocateControl,
  Map,
  NavigationControl,
  setWorkerUrl,
  type MapLibreMap,
} from "maplibre-gl"
import "maplibre-gl/dist/maplibre-gl.css"

const LIGHT_STYLE = "https://tiles.openfreemap.org/styles/positron"
const DARK_STYLE = "https://tiles.openfreemap.org/styles/dark"
const DEFAULT_CENTER: [number, number] = [32.716, 26.155]
const DEFAULT_ZOOM = 12

export function RideMap() {
  const mapContainer = useRef<HTMLDivElement>(null)
  const mapInstance = useRef<MapLibreMap | null>(null)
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

    mapInstance.current = map

    return () => {
      map.remove()
      mapInstance.current = null
    }
  }, [])

  useEffect(() => {
    if (currentStyle.current === styleUrl) return

    currentStyle.current = styleUrl
    mapInstance.current?.setStyle(styleUrl)
  }, [styleUrl])

  return (
    <div className="relative h-full min-h-125 w-full">
      <div
        ref={mapContainer}
        role="region"
        aria-label="Interactive map"
        className="h-full min-h-125 w-full"
      />

      {hasError && (
        <div className="absolute inset-0 grid place-items-center bg-background/90 p-6 text-center backdrop-blur-sm">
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
