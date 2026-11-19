"use client"

import { useEffect, useRef, useState } from "react"
import { animateMarkerTo } from "@/lib/map-marker-animation"
import { useTheme } from "next-themes"
import {
  GeolocateControl,
  LngLatBounds,
  Map,
  Marker,
  NavigationControl,
  setWorkerUrl,
  type GeoJSONSource,
  type MapLibreMap,
  type MapMouseEvent,
} from "maplibre-gl"
import "maplibre-gl/dist/maplibre-gl.css"

import { arrivalRouteKey, routeGeometryKey } from "@/lib/map-route"
import type { MapCoordinates, MapTarget } from "@/lib/map-types"
import type {
  NearbyDriverLocation,
  Place,
  RouteGeometry,
} from "@/lib/ride-types"
import { cn } from "@/lib/utils"

const LIGHT_STYLE = "https://tiles.openfreemap.org/styles/positron"
const DARK_STYLE = "https://tiles.openfreemap.org/styles/dark"
const DEFAULT_CENTER: [number, number] = [32.716, 26.155]
const DEFAULT_ZOOM = 12
const ROUTE_SOURCE_ID = "ride-route"
const ROUTE_CASING_LAYER_ID = "ride-route-casing"
const ROUTE_LAYER_ID = "ride-route-line"
const ARRIVAL_ROUTE_SOURCE_ID = "ride-arrival-route"
const ARRIVAL_ROUTE_LAYER_ID = "ride-arrival-route-line"

const EMPTY_ROUTE = {
  type: "FeatureCollection" as const,
  features: [],
}

const EMPTY_NEARBY_DRIVERS: NearbyDriverLocation[] = []

interface RideMapProps {
  pickup?: Place | null
  dropoff?: Place | null
  route?: RouteGeometry | null
  arrivalRoute?: RouteGeometry | null
  driverLocation?: MapCoordinates | null
  nearbyDrivers?: NearbyDriverLocation[]
  activeTarget?: MapTarget
  onActiveTargetChange?: (target: MapTarget) => void
  onMapClick?: (coordinates: MapCoordinates) => void
  isResolving?: boolean
}

function createMarkerElement(className: string, label: string): HTMLDivElement {
  const element = document.createElement("div")

  element.className = className
  element.setAttribute("role", "img")
  element.setAttribute("aria-label", label)

  return element
}

function fitMapToCoordinates(
  map: MapLibreMap,
  coordinates: [number, number][]
): void {
  const first = coordinates[0]

  if (!first) {
    return
  }

  if (coordinates.length === 1) {
    map.easeTo({ center: first, zoom: 14, duration: 600 })
    return
  }

  const bounds = new LngLatBounds()

  for (const coordinate of coordinates) {
    bounds.extend(coordinate)
  }

  map.fitBounds(bounds, {
    padding: 64,
    maxZoom: 14,
    duration: 600,
  })
}

export function RideMap({
  pickup = null,
  dropoff = null,
  route = null,
  arrivalRoute = null,
  driverLocation = null,
  nearbyDrivers = EMPTY_NEARBY_DRIVERS,
  activeTarget = "pickup",
  onActiveTargetChange,
  onMapClick,
  isResolving = false,
}: RideMapProps) {
  const mapContainer = useRef<HTMLDivElement>(null)
  const mapInstance = useRef<MapLibreMap | null>(null)
  const pickupMarker = useRef<Marker | null>(null)
  const dropoffMarker = useRef<Marker | null>(null)
  const driverMarker = useRef<Marker | null>(null)
  const driverAnimation = useRef<(() => void) | null>(null)
  const nearbyDriverMarkers = useRef(new globalThis.Map<string, Marker>())
  const nearbyDriverAnimations = useRef(
    new globalThis.Map<string, () => void>()
  )
  const hasCenteredOnDriver = useRef(false)
  const lastFitKey = useRef("")
  const onMapClickRef = useRef(onMapClick)
  const latestPlaces = useRef({ pickup, dropoff })
  const latestRoute = useRef(route)
  const latestArrivalRoute = useRef(arrivalRoute)
  const [isReady, setIsReady] = useState(false)
  const [hasError, setHasError] = useState(false)
  const [styleVersion, setStyleVersion] = useState(0)
  const { resolvedTheme } = useTheme()

  const styleUrl = resolvedTheme === "dark" ? DARK_STYLE : LIGHT_STYLE
  const currentStyle = useRef(styleUrl)
  const pickupKey = pickup ? `${pickup.latitude},${pickup.longitude}` : ""
  const dropoffKey = dropoff ? `${dropoff.latitude},${dropoff.longitude}` : ""
  const driverKey = driverLocation
    ? `${driverLocation.latitude},${driverLocation.longitude}`
    : ""
  const nearbyKey = nearbyDrivers
    .map(
      (driver) =>
        `${driver.driverId}:${driver.latitude},${driver.longitude}:${driver.updatedAt}`
    )
    .join("|")
  const routeKey = routeGeometryKey(route)
  const arrivalKey = arrivalRouteKey(arrivalRoute)

  useEffect(() => {
    onMapClickRef.current = onMapClick
  }, [onMapClick])

  useEffect(() => {
    latestPlaces.current = { pickup, dropoff }
  }, [dropoff, pickup])

  useEffect(() => {
    latestRoute.current = route
  }, [route])

  useEffect(() => {
    latestArrivalRoute.current = arrivalRoute
  }, [arrivalRoute])

  useEffect(() => {
    if (!mapContainer.current || mapInstance.current) return

    setWorkerUrl(
      new URL(
        "maplibre-gl/dist/maplibre-gl-worker.mjs",
        import.meta.url
      ).toString()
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
      "bottom-right"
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
      setStyleVersion((version) => version + 1)
    }

    const handleError = () => {
      // Tile errors after a successful style load are transient; a style or
      // network failure before load leaves the map unusable, so surface it.
      if (!map.isStyleLoaded()) {
        setHasError(true)
      }
    }

    const handleClick = (event: MapMouseEvent) => {
      onMapClickRef.current?.({
        latitude: event.lngLat.lat,
        longitude: event.lngLat.lng,
      })
    }

    loadTimeout = window.setTimeout(() => {
      if (!map.loaded()) {
        setHasError(true)
      }
    }, 12_000)

    map.once("load", handleLoad)
    map.on("style.load", handleStyleLoad)
    map.on("error", handleError)
    map.on("click", handleClick)
    mapInstance.current = map

    return () => {
      clearLoadTimeout()
      map.off("load", handleLoad)
      map.off("style.load", handleStyleLoad)
      map.off("error", handleError)
      map.off("click", handleClick)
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

    map.getCanvas().style.cursor = onMapClick ? "crosshair" : ""
  }, [isReady, onMapClick])

  useEffect(() => {
    if (!isReady) return

    const map = mapInstance.current

    if (!map || !map.isStyleLoaded()) return

    const dark = resolvedTheme === "dark"
    const routeData = route
      ? {
          type: "Feature" as const,
          properties: {},
          geometry: route,
        }
      : EMPTY_ROUTE
    const existing = map.getSource(ROUTE_SOURCE_ID) as GeoJSONSource | undefined

    if (existing) {
      existing.setData(routeData)
      return
    }

    map.addSource(ROUTE_SOURCE_ID, {
      type: "geojson",
      data: routeData,
    })

    map.addLayer({
      id: ROUTE_CASING_LAYER_ID,
      type: "line",
      source: ROUTE_SOURCE_ID,
      layout: {
        "line-cap": "round",
        "line-join": "round",
      },
      paint: {
        "line-color": dark ? "#0b0b0b" : "#ffffff",
        "line-width": ["interpolate", ["linear"], ["zoom"], 8, 6, 14, 9],
        "line-opacity": 0.9,
      },
    })

    map.addLayer({
      id: ROUTE_LAYER_ID,
      type: "line",
      source: ROUTE_SOURCE_ID,
      layout: {
        "line-cap": "round",
        "line-join": "round",
      },
      paint: {
        "line-color": dark ? "#d9ff4a" : "#111827",
        "line-width": ["interpolate", ["linear"], ["zoom"], 8, 3, 14, 4.5],
        "line-opacity": 0.95,
      },
    })
  }, [isReady, resolvedTheme, route, styleVersion])

  useEffect(() => {
    if (!isReady) return

    const map = mapInstance.current

    if (!map || !map.isStyleLoaded()) return

    const dark = resolvedTheme === "dark"
    const arrivalData = arrivalRoute
      ? {
          type: "Feature" as const,
          properties: {},
          geometry: arrivalRoute,
        }
      : EMPTY_ROUTE
    const existing = map.getSource(
      ARRIVAL_ROUTE_SOURCE_ID
    ) as GeoJSONSource | undefined

    if (existing) {
      existing.setData(arrivalData)
      return
    }

    map.addSource(ARRIVAL_ROUTE_SOURCE_ID, {
      type: "geojson",
      data: arrivalData,
    })

    map.addLayer({
      id: ARRIVAL_ROUTE_LAYER_ID,
      type: "line",
      source: ARRIVAL_ROUTE_SOURCE_ID,
      layout: {
        "line-cap": "round",
        "line-join": "round",
      },
      paint: {
        "line-color": dark ? "#fbbf24" : "#b45309",
        "line-width": ["interpolate", ["linear"], ["zoom"], 8, 3, 14, 4.5],
        "line-opacity": 0.95,
        "line-dasharray": [2, 2],
      },
    })
  }, [arrivalRoute, isReady, resolvedTheme, styleVersion])

  useEffect(() => {
    if (!isReady) return

    const map = mapInstance.current

    if (!map) return

    const currentPickup = latestPlaces.current.pickup
    const currentDropoff = latestPlaces.current.dropoff

    pickupMarker.current?.remove()
    dropoffMarker.current?.remove()
    pickupMarker.current = null
    dropoffMarker.current = null

    if (currentPickup) {
      const element = createMarkerElement(
        "size-4 rounded-full border-2 border-background bg-signal shadow-md",
        "Pickup"
      )

      pickupMarker.current = new Marker({ element })
        .setLngLat([currentPickup.longitude, currentPickup.latitude])
        .addTo(map)
    }

    if (currentDropoff) {
      const element = createMarkerElement(
        "size-4 rounded-full border-2 border-background bg-foreground shadow-md",
        "Destination"
      )

      dropoffMarker.current = new Marker({ element })
        .setLngLat([currentDropoff.longitude, currentDropoff.latitude])
        .addTo(map)
    }

    return () => {
      pickupMarker.current?.remove()
      dropoffMarker.current?.remove()
      pickupMarker.current = null
      dropoffMarker.current = null
    }
  }, [dropoffKey, isReady, pickupKey])

  useEffect(() => {
    if (!isReady) return

    const map = mapInstance.current

    if (!map) return

    driverAnimation.current?.()

    if (!driverLocation) {
      driverMarker.current?.remove()
      driverMarker.current = null
      driverAnimation.current = null
      return
    }

    const lngLat: [number, number] = [
      driverLocation.longitude,
      driverLocation.latitude,
    ]

    if (!driverMarker.current) {
      const element = createMarkerElement(
        "size-4 rounded-full border-2 border-background bg-[#0b0b0b] shadow-md ring-2 ring-signal/40",
        "Driver location"
      )
      driverMarker.current = new Marker({ element })
        .setLngLat(lngLat)
        .addTo(map)
      driverAnimation.current = null
    } else {
      driverAnimation.current = animateMarkerTo(driverMarker.current, lngLat)
    }
  }, [driverKey, driverLocation, isReady])

  useEffect(() => {
    if (!isReady) return

    const map = mapInstance.current

    if (!map) return

    const activeDriverIds = new Set(
      nearbyDrivers.map((driver) => driver.driverId)
    )

    for (const [driverId, marker] of nearbyDriverMarkers.current) {
      if (!activeDriverIds.has(driverId)) {
        nearbyDriverAnimations.current.get(driverId)?.()
        nearbyDriverAnimations.current.delete(driverId)
        marker.remove()
        nearbyDriverMarkers.current.delete(driverId)
      }
    }

    for (const driver of nearbyDrivers) {
      const lngLat: [number, number] = [driver.longitude, driver.latitude]
      const existing = nearbyDriverMarkers.current.get(driver.driverId)

      if (existing) {
        nearbyDriverAnimations.current.get(driver.driverId)?.()
        nearbyDriverAnimations.current.set(
          driver.driverId,
          animateMarkerTo(existing, lngLat)
        )
        continue
      }

      const element = createMarkerElement(
        "size-3.5 rounded-full border-2 border-background bg-[#0b0b0b]/85 shadow-md ring-2 ring-signal/25",
        "Available driver nearby"
      )
      const marker = new Marker({ element }).setLngLat(lngLat).addTo(map)

      nearbyDriverMarkers.current.set(driver.driverId, marker)
    }
  }, [isReady, nearbyDrivers, nearbyKey])

  useEffect(() => {
    const markers = nearbyDriverMarkers.current
    const animations = nearbyDriverAnimations.current

    return () => {
      for (const stop of animations.values()) {
        stop()
      }
      animations.clear()

      for (const marker of markers.values()) {
        marker.remove()
      }

      markers.clear()
    }
  }, [])

  useEffect(() => {
    return () => {
      driverAnimation.current?.()
    }
  }, [])

  useEffect(() => {
    if (!isReady || !driverLocation || hasCenteredOnDriver.current) return

    const currentPickup = latestPlaces.current.pickup
    const currentDropoff = latestPlaces.current.dropoff

    if (currentPickup || currentDropoff) return

    mapInstance.current?.easeTo({
      center: [driverLocation.longitude, driverLocation.latitude],
      zoom: 14,
      duration: 600,
    })
    hasCenteredOnDriver.current = true
  }, [driverKey, driverLocation, isReady])

  useEffect(() => {
    if (!isReady) return

    const map = mapInstance.current

    if (!map) return

    const currentPickup = latestPlaces.current.pickup
    const currentDropoff = latestPlaces.current.dropoff
    const routeCoordinates = latestRoute.current?.coordinates
    const arrivalCoordinates = latestArrivalRoute.current?.coordinates ?? []
    const endpointCoordinates = [currentPickup, currentDropoff]
      .filter((place): place is Place => place !== null)
      .map((place): [number, number] => [place.longitude, place.latitude])
    const baseCoordinates =
      routeCoordinates && routeCoordinates.length >= 2
        ? routeCoordinates
        : endpointCoordinates
    const coordinates = [...baseCoordinates, ...arrivalCoordinates]

    if (coordinates.length === 0) {
      return
    }

    const nextFitKey = `${pickupKey}|${dropoffKey}|${routeKey}|${arrivalKey}`

    if (lastFitKey.current === nextFitKey) {
      return
    }

    lastFitKey.current = nextFitKey
    fitMapToCoordinates(map, coordinates)
  }, [arrivalKey, dropoffKey, isReady, pickupKey, routeKey])

  return (
    <div className="relative h-full min-h-125 w-full">
      <div
        ref={mapContainer}
        role="region"
        aria-label="Interactive map"
        className="h-full min-h-125 w-full"
      />

      {onMapClick && !hasError && (
        <div className="absolute top-3 left-3 z-10 max-w-[calc(100%-4.5rem)] rounded-xl border border-border bg-background/90 p-1.5 shadow-lg backdrop-blur-md">
          <div
            role="group"
            aria-label="Choose the location to set on the map"
            className="flex items-center gap-0.5"
          >
            {(["pickup", "dropoff"] as const).map((target) => (
              <button
                key={target}
                type="button"
                aria-pressed={activeTarget === target}
                onClick={() => onActiveTargetChange?.(target)}
                className={cn(
                  "rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors",
                  activeTarget === target
                    ? "bg-foreground text-background shadow-sm"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground"
                )}
              >
                {target === "pickup" ? "Pickup" : "Destination"}
              </button>
            ))}
          </div>
          <p
            aria-live="polite"
            className="px-2 pt-1 text-[11px] leading-4 text-muted-foreground"
          >
            {isResolving
              ? "Finding address…"
              : `Tap the map to set ${
                  activeTarget === "pickup" ? "pickup" : "destination"
                }`}
          </p>
        </div>
      )}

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
