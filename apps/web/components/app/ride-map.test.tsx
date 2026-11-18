import { act, render, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { RouteGeometry } from "@/lib/ride-types"
import { RideMap } from "./ride-map"

const { mapInstances, markerInstances } = vi.hoisted(() => ({
  mapInstances: [] as Array<{
    emit: (event: string) => void
    fitBoundsCalls: unknown[]
    sourceIds: string[]
    layerIds: string[]
    setDataCalls: Array<{ id: string; data: unknown }>
  }>,
  markerInstances: [] as Array<{
    lngLat: [number, number] | null
    element: HTMLElement | null
    removed: boolean
  }>,
}))

vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "light" }),
}))

vi.mock("maplibre-gl", () => {
  class MockLngLatBounds {
    extend() {
      return this
    }
  }

  class MockMap {
    private listeners = new Map<string, Set<() => void>>()
    private sources = new Map<string, { setData: (data: unknown) => void }>()
    fitBoundsCalls: unknown[] = []
    sourceIds: string[] = []
    layerIds: string[] = []
    setDataCalls: Array<{ id: string; data: unknown }> = []

    constructor(_options: unknown) {
      mapInstances.push(this)
    }

    on(event: string, handler: () => void) {
      const handlers = this.listeners.get(event) ?? new Set()
      handlers.add(handler)
      this.listeners.set(event, handlers)
      return this
    }

    once(event: string, handler: () => void) {
      return this.on(event, handler)
    }

    off(event: string, handler: () => void) {
      this.listeners.get(event)?.delete(handler)
      return this
    }

    emit(event: string) {
      for (const handler of this.listeners.get(event) ?? []) {
        handler()
      }
    }

    addControl() {}
    getCanvas() {
      return { style: {} }
    }
    isStyleLoaded() {
      return true
    }
    getSource(id: string) {
      return this.sources.get(id)
    }
    addSource(id: string, spec: { data: unknown }) {
      this.sourceIds.push(id)
      this.sources.set(id, {
        setData: (data: unknown) => {
          this.setDataCalls.push({ id, data })
        },
      })
      this.setDataCalls.push({ id, data: spec.data })
    }
    addLayer(options: { id: string }) {
      this.layerIds.push(options.id)
    }
    fitBounds(bounds: unknown, options?: unknown) {
      this.fitBoundsCalls.push({ bounds, options })
    }
    easeTo() {}
    remove() {}
  }

  class MockMarker {
    lngLat: [number, number] | null = null
    element: HTMLElement | null
    removed = false

    constructor(options: { element?: HTMLElement }) {
      this.element = options.element ?? null
      markerInstances.push(this)
    }

    setLngLat(lngLat: [number, number]) {
      this.lngLat = lngLat
      return this
    }

    addTo(_map: MockMap) {
      // MapLibre's Marker.addTo calls Marker._update, which reads this._lngLat.lng.
      if (!this.lngLat) {
        throw new Error("Cannot read properties of undefined (reading 'lng')")
      }

      return this
    }

    remove() {
      this.removed = true
      return this
    }
  }

  return {
    GeolocateControl: class {},
    LngLatBounds: MockLngLatBounds,
    Map: MockMap,
    Marker: MockMarker,
    NavigationControl: class {},
    setWorkerUrl: () => {},
  }
})

beforeEach(() => {
  mapInstances.length = 0
  markerInstances.length = 0
})

describe("RideMap", () => {
  it("sets the driver marker position before adding it to the map", async () => {
    render(<RideMap driverLocation={{ latitude: 30.05, longitude: 31.24 }} />)

    act(() => {
      mapInstances[0]?.emit("load")
    })

    await waitFor(() => expect(markerInstances).toHaveLength(1))
    expect(markerInstances[0]?.lngLat).toEqual([31.24, 30.05])
  })

  it("renders nearby drivers and updates their positions", async () => {
    const { rerender } = render(
      <RideMap
        nearbyDrivers={[
          {
            driverId: "driver-1",
            latitude: 30.01,
            longitude: 31.01,
            updatedAt: "2026-11-08T10:00:00.000Z",
          },
          {
            driverId: "driver-2",
            latitude: 30.02,
            longitude: 31.02,
            updatedAt: "2026-11-08T10:00:00.000Z",
          },
        ]}
      />
    )

    act(() => {
      mapInstances[0]?.emit("load")
    })

    await waitFor(() => expect(markerInstances).toHaveLength(2))
    expect(markerInstances.map((marker) => marker.lngLat)).toEqual([
      [31.01, 30.01],
      [31.02, 30.02],
    ])
    expect(
      markerInstances.every(
        (marker) =>
          marker.element?.getAttribute("aria-label") ===
          "Available driver nearby"
      )
    ).toBe(true)

    rerender(
      <RideMap
        nearbyDrivers={[
          {
            driverId: "driver-1",
            latitude: 30.03,
            longitude: 31.03,
            updatedAt: "2026-11-08T10:00:10.000Z",
          },
          {
            driverId: "driver-2",
            latitude: 30.02,
            longitude: 31.02,
            updatedAt: "2026-11-08T10:00:10.000Z",
          },
        ]}
      />
    )

    await waitFor(() =>
      expect(markerInstances[0]?.lngLat).toEqual([31.03, 30.03])
    )
    expect(markerInstances).toHaveLength(2)
  })

  it("refits when the route changes while its endpoints stay the same", async () => {
    const firstRoute: RouteGeometry = {
      type: "LineString",
      coordinates: [
        [31, 30],
        [31.05, 30.02],
        [31.1, 30.1],
      ],
    }
    const secondRoute: RouteGeometry = {
      type: "LineString",
      coordinates: [
        [31, 30],
        [31.07, 30.04],
        [31.1, 30.1],
      ],
    }

    const { rerender } = render(<RideMap route={firstRoute} />)

    act(() => {
      mapInstances[0]?.emit("load")
    })

    await waitFor(() =>
      expect(mapInstances[0]?.fitBoundsCalls).toHaveLength(1)
    )

    rerender(<RideMap route={secondRoute} />)

    await waitFor(() =>
      expect(mapInstances[0]?.fitBoundsCalls).toHaveLength(2)
    )
    expect(
      mapInstances[0]?.setDataCalls.filter(
        (call) => call.id === "ride-route"
      ).at(-1)?.data
    ).toEqual({
      type: "Feature",
      properties: {},
      geometry: secondRoute,
    })
  })

  it("removes nearby driver markers when the list empties", async () => {
    const { rerender } = render(
      <RideMap
        nearbyDrivers={[
          {
            driverId: "driver-1",
            latitude: 30.01,
            longitude: 31.01,
            updatedAt: "2026-11-08T10:00:00.000Z",
          },
          {
            driverId: "driver-2",
            latitude: 30.02,
            longitude: 31.02,
            updatedAt: "2026-11-08T10:00:00.000Z",
          },
        ]}
      />
    )

    act(() => {
      mapInstances[0]?.emit("load")
    })

    await waitFor(() => expect(markerInstances).toHaveLength(2))

    rerender(<RideMap nearbyDrivers={[]} />)

    await waitFor(() =>
      expect(markerInstances.every((marker) => marker.removed)).toBe(true)
    )
  })

  it("adds a distinct arrival route layer from the supplied geometry", async () => {
    const arrivalRoute: RouteGeometry = {
      type: "LineString",
      coordinates: [
        [31.2, 30.0],
        [31.2357, 30.0444],
      ],
    }

    render(<RideMap arrivalRoute={arrivalRoute} />)

    act(() => {
      mapInstances[0]?.emit("load")
    })

    await waitFor(() =>
      expect(mapInstances[0]?.sourceIds).toContain("ride-arrival-route")
    )
    expect(mapInstances[0]?.layerIds).toContain("ride-arrival-route-line")
    expect(
      mapInstances[0]?.setDataCalls.find(
        (call) => call.id === "ride-arrival-route"
      )?.data
    ).toEqual({
      type: "Feature",
      properties: {},
      geometry: arrivalRoute,
    })
  })

  it("refits once when the arrival route first appears", async () => {
    const arrivalRoute: RouteGeometry = {
      type: "LineString",
      coordinates: [
        [31.2, 30.0],
        [31.2357, 30.0444],
      ],
    }
    const pickup = {
      latitude: 30.0444,
      longitude: 31.2357,
      address: "Pickup",
    }
    const dropoff = {
      latitude: 30.0626,
      longitude: 31.2497,
      address: "Dropoff",
    }
    const { rerender } = render(<RideMap pickup={pickup} dropoff={dropoff} />)

    act(() => {
      mapInstances[0]?.emit("load")
    })

    await waitFor(() =>
      expect(mapInstances[0]?.fitBoundsCalls).toHaveLength(1)
    )

    rerender(
      <RideMap
        pickup={pickup}
        dropoff={dropoff}
        arrivalRoute={arrivalRoute}
      />
    )

    await waitFor(() =>
      expect(mapInstances[0]?.fitBoundsCalls).toHaveLength(2)
    )
  })
})
