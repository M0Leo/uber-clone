import { describe, expect, it, vi } from "vitest"

import { animateMarkerTo } from "./map-marker-animation"

function createMarker() {
  return {
    getLngLat: vi.fn(() => ({ lng: 0, lat: 0 })),
    setLngLat: vi.fn(),
  }
}

describe("animateMarkerTo", () => {
  it("interpolates marker positions over the configured duration", () => {
    const marker = createMarker()
    const frames: Array<(time: number) => void> = []
    const clock = { now: 0 }

    animateMarkerTo(marker, [10, 20], {
      durationMs: 100,
      now: () => clock.now,
      requestFrame: (callback) => {
        frames.push(callback)
        return frames.length
      },
      cancelFrame: vi.fn(),
    })

    clock.now = 50
    frames.shift()?.(50)
    expect(marker.setLngLat).toHaveBeenLastCalledWith([5, 10])

    clock.now = 100
    frames.shift()?.(100)
    expect(marker.setLngLat).toHaveBeenLastCalledWith([10, 20])
  })

  it("stops animating after cancellation", () => {
    const marker = createMarker()
    const frames: Array<(time: number) => void> = []
    const clock = { now: 0 }
    const cancel = animateMarkerTo(marker, [10, 20], {
      durationMs: 100,
      now: () => clock.now,
      requestFrame: (callback) => {
        frames.push(callback)
        return frames.length
      },
      cancelFrame: vi.fn(),
    })

    cancel()
    const pending = frames.shift()
    pending?.(100)

    expect(marker.setLngLat).not.toHaveBeenCalled()
  })

  it("moves immediately when the marker has no current position", () => {
    const marker = { setLngLat: vi.fn() }

    animateMarkerTo(marker, [10, 20])

    expect(marker.setLngLat).toHaveBeenCalledWith([10, 20])
  })
})
