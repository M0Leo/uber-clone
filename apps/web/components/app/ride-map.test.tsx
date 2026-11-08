import { act, render, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { RideMap } from "./ride-map"

const { mapInstances, markerInstances } = vi.hoisted(() => ({
  mapInstances: [] as Array<{ emit: (event: string) => void }>,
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
    getSource() {
      return undefined
    }
    addSource() {}
    addLayer() {}
    fitBounds() {}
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
})
