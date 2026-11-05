import { renderHook, waitFor } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { useGeolocation } from "./use-geolocation"

type PositionSuccess = (position: {
  coords: { latitude: number; longitude: number }
}) => void
type PositionError = (error: { code: number; message?: string }) => void
type GetPosition = (
  success: PositionSuccess,
  error: PositionError,
  options?: PositionOptions,
) => void

const getCurrentPosition = vi.fn<GetPosition>()

beforeEach(() => {
  getCurrentPosition.mockReset()
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition },
  })
})

describe("useGeolocation", () => {
  it("resolves a position and exposes ready coordinates", async () => {
    getCurrentPosition.mockImplementation((success) =>
      success({ coords: { latitude: 30.011, longitude: 31.022 } }),
    )

    const { result } = renderHook(() =>
      useGeolocation({ enabled: true, intervalMs: 0 }),
    )

    await waitFor(() => expect(result.current.status).toBe("ready"))
    expect(result.current.coordinates).toEqual({
      latitude: 30.011,
      longitude: 31.022,
    })
    expect(result.current.updatedAt).toEqual(expect.any(String))
    expect(getCurrentPosition).toHaveBeenCalledTimes(1)
  })

  it("exposes denied with a permission message", async () => {
    getCurrentPosition.mockImplementation((_success, error) =>
      error({ code: 1 }),
    )

    const { result } = renderHook(() =>
      useGeolocation({ enabled: true, intervalMs: 0 }),
    )

    await waitFor(() => expect(result.current.status).toBe("denied"))
    expect(result.current.error).toMatch(/permission/i)
    expect(result.current.coordinates).toBeNull()
  })

  it("does not request a fix when disabled", () => {
    const { result } = renderHook(() =>
      useGeolocation({ enabled: false, intervalMs: 1_000 }),
    )

    expect(result.current.status).toBe("idle")
    expect(getCurrentPosition).not.toHaveBeenCalled()
  })
})
