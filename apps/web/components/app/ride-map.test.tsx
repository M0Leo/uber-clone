import { act, render, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { RideMap } from "./ride-map"

const { mapInstances, markerInstances } = vi.hoisted(() => ({
  mapInstances: [] as Array<{ emit: (event: string) => void }>,
  markerInstances: [] as Array<{ lngLat: [number, number] | null }>,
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

    constructor(_options: { element?: HTMLElement }) {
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
})
