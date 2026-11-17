import { act, renderHook, waitFor } from "@testing-library/react"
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
type WatchPosition = (
  success: PositionSuccess,
  error: PositionError,
  options?: PositionOptions,
) => number

const getCurrentPosition = vi.fn<GetPosition>()
const watchPosition = vi.fn<WatchPosition>()
const clearWatch = vi.fn<(watchId: number) => void>()

beforeEach(() => {
  getCurrentPosition.mockReset()
  watchPosition.mockReset().mockReturnValue(1)
  clearWatch.mockReset()
  Object.defineProperty(navigator, "geolocation", {
    configurable: true,
    value: { getCurrentPosition, watchPosition, clearWatch },
  })
})

describe("useGeolocation", () => {
  it("watches position and exposes ready coordinates", async () => {
    let onSuccess: PositionSuccess | undefined
    watchPosition.mockImplementation((success) => {
      onSuccess = success
      return 7
    })

    const { result } = renderHook(() => useGeolocation({ enabled: true }))

    await waitFor(() => expect(watchPosition).toHaveBeenCalledTimes(1))
    expect(watchPosition).toHaveBeenCalledWith(
      expect.any(Function),
      expect.any(Function),
      expect.objectContaining({ enableHighAccuracy: true }),
    )

    act(() => {
      onSuccess?.({ coords: { latitude: 30.011, longitude: 31.022 } })
    })

    await waitFor(() => expect(result.current.status).toBe("ready"))
    expect(result.current.coordinates).toEqual({
      latitude: 30.011,
      longitude: 31.022,
    })
    expect(result.current.updatedAt).toEqual(expect.any(String))
    expect(getCurrentPosition).not.toHaveBeenCalled()
  })

  it("updates coordinates from later watch events without re-subscribing", async () => {
    let onSuccess: PositionSuccess | undefined
    watchPosition.mockImplementation((success) => {
      onSuccess = success
      return 8
    })

    const { result } = renderHook(() => useGeolocation({ enabled: true }))

    await waitFor(() => expect(watchPosition).toHaveBeenCalledTimes(1))

    act(() => {
      onSuccess?.({ coords: { latitude: 30.011, longitude: 31.022 } })
    })
    await waitFor(() =>
      expect(result.current.coordinates).toEqual({
        latitude: 30.011,
        longitude: 31.022,
      }),
    )

    act(() => {
      onSuccess?.({ coords: { latitude: 30.033, longitude: 31.044 } })
    })
    await waitFor(() =>
      expect(result.current.coordinates).toEqual({
        latitude: 30.033,
        longitude: 31.044,
      }),
    )
    expect(watchPosition).toHaveBeenCalledTimes(1)
  })

  it("clears the watch when disabled and resumes when enabled again", async () => {
    watchPosition.mockReturnValue(9)
    const { result, rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) => useGeolocation({ enabled }),
      { initialProps: { enabled: true } },
    )

    await waitFor(() => expect(watchPosition).toHaveBeenCalledTimes(1))

    rerender({ enabled: false })

    expect(clearWatch).toHaveBeenCalledWith(9)
    expect(result.current.status).toBe("idle")

    rerender({ enabled: true })

    await waitFor(() => expect(watchPosition).toHaveBeenCalledTimes(2))
  })

  it("clears the watch on unmount", async () => {
    watchPosition.mockReturnValue(13)
    const { unmount } = renderHook(() => useGeolocation({ enabled: true }))

    await waitFor(() => expect(watchPosition).toHaveBeenCalledTimes(1))

    unmount()

    expect(clearWatch).toHaveBeenCalledWith(13)
  })

  it("exposes denied with a permission message", async () => {
    let onError: PositionError | undefined
    watchPosition.mockImplementation((_success, error) => {
      onError = error
      return 2
    })

    const { result } = renderHook(() => useGeolocation({ enabled: true }))

    await waitFor(() => expect(watchPosition).toHaveBeenCalledTimes(1))

    act(() => {
      onError?.({ code: 1 })
    })

    await waitFor(() => expect(result.current.status).toBe("denied"))
    expect(result.current.error).toMatch(/permission/i)
    expect(result.current.coordinates).toBeNull()
  })

  it("does not watch when disabled", () => {
    const { result } = renderHook(() => useGeolocation({ enabled: false }))

    expect(result.current.status).toBe("idle")
    expect(watchPosition).not.toHaveBeenCalled()
  })

  it("requests a one-shot fix on refresh", async () => {
    getCurrentPosition.mockImplementation((success) =>
      success({ coords: { latitude: 30.055, longitude: 31.066 } }),
    )

    const { result } = renderHook(() => useGeolocation({ enabled: true }))

    await act(async () => {
      result.current.refresh()
    })

    expect(getCurrentPosition).toHaveBeenCalledTimes(1)
    expect(result.current.status).toBe("ready")

    await waitFor(() =>
      expect(result.current.coordinates).toEqual({
        latitude: 30.055,
        longitude: 31.066,
      }),
    )
    expect(getCurrentPosition).toHaveBeenCalledTimes(1)
  })

  it("requests an immediate fix when the page becomes visible", async () => {
    getCurrentPosition.mockImplementation((success) =>
      success({ coords: { latitude: 30.077, longitude: 31.088 } }),
    )
    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: true,
    })

    renderHook(() => useGeolocation({ enabled: true }))

    await waitFor(() => expect(watchPosition).toHaveBeenCalledTimes(1))

    Object.defineProperty(document, "hidden", {
      configurable: true,
      value: false,
    })
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"))
    })

    await waitFor(() => expect(getCurrentPosition).toHaveBeenCalledTimes(1))
  })
})
