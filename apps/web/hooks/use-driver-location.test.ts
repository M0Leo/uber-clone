import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { initialAuthState, useAuthStore } from "@/stores/auth-store"

import type { DriverLocationMode } from "./use-driver-location"
import { useDriverLocationPublisher } from "./use-driver-location"

const { useGeolocationMock, shareLocationMock, heartbeatMock } = vi.hoisted(
  () => ({
    useGeolocationMock: vi.fn(),
    shareLocationMock: vi.fn(),
    heartbeatMock: vi.fn(),
  })
)

vi.mock("./use-geolocation", () => ({
  useGeolocation: useGeolocationMock,
}))

vi.mock("./use-driver-profile", () => ({
  useUpdateDriverLocation: () => ({ mutate: shareLocationMock }),
}))

vi.mock("@/lib/drivers-api", () => ({
  driversApi: { heartbeat: heartbeatMock },
}))

const geolocationState = {
  coordinates: { latitude: 30.0444, longitude: 31.2357 },
  status: "ready" as const,
  error: null,
  updatedAt: "2026-11-05T10:00:00.000Z",
  refresh: () => {},
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date("2026-11-17T00:00:00.000Z"))
  useGeolocationMock.mockReset()
  useGeolocationMock.mockReturnValue(geolocationState)
  shareLocationMock.mockReset()
  heartbeatMock.mockReset()
  heartbeatMock.mockResolvedValue({ status: "IDLE" })
  useAuthStore.setState({
    ...initialAuthState,
    accessToken: "token",
    status: "authenticated",
  })
})

afterEach(() => {
  useAuthStore.setState(initialAuthState)
  vi.useRealTimers()
})

describe("useDriverLocationPublisher heartbeat", () => {
  it("sends a heartbeat immediately and every 10 seconds while online", async () => {
    renderHook(() =>
      useDriverLocationPublisher({ mode: "online", locate: true })
    )

    expect(heartbeatMock).toHaveBeenCalledTimes(1)
    expect(heartbeatMock).toHaveBeenCalledWith("token")

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000)
    })
    expect(heartbeatMock).toHaveBeenCalledTimes(2)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000)
    })
    expect(heartbeatMock).toHaveBeenCalledTimes(3)
  })

  it("stops the heartbeat when the driver goes offline", async () => {
    const { rerender } = renderHook(
      ({ mode }: { mode: DriverLocationMode }) =>
        useDriverLocationPublisher({ mode, locate: true }),
      { initialProps: { mode: "online" as DriverLocationMode } }
    )

    expect(heartbeatMock).toHaveBeenCalledTimes(1)

    rerender({ mode: "off" })

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000)
    })

    expect(heartbeatMock).toHaveBeenCalledTimes(1)
  })

  it("surfaces a heartbeat error without disabling location sharing", async () => {
    heartbeatMock.mockRejectedValue(new Error("Signal lost"))

    const { result } = renderHook(() =>
      useDriverLocationPublisher({ mode: "online", locate: true })
    )

    await act(async () => {})

    expect(result.current.error).toBe("Signal lost")
    expect(shareLocationMock).toHaveBeenCalledWith(
      { latitude: 30.0444, longitude: 31.2357 },
      expect.anything()
    )
  })

  it("waits for an access token before sending a heartbeat", async () => {
    useAuthStore.setState({
      ...initialAuthState,
      accessToken: null,
      status: "unauthenticated",
    })

    renderHook(() =>
      useDriverLocationPublisher({ mode: "online", locate: true })
    )

    await act(async () => {})

    expect(heartbeatMock).not.toHaveBeenCalled()

    await act(async () => {
      useAuthStore.setState({ accessToken: "token", status: "authenticated" })
    })

    expect(heartbeatMock).toHaveBeenCalledTimes(1)
    expect(heartbeatMock).toHaveBeenCalledWith("token")
  })

  it("prefers the share error over the heartbeat error", async () => {
    heartbeatMock.mockRejectedValue(new Error("Signal lost"))

    const { result } = renderHook(() =>
      useDriverLocationPublisher({ mode: "online", locate: true })
    )

    await act(async () => {})

    expect(result.current.error).toBe("Signal lost")

    const shareOptions = shareLocationMock.mock.calls[0][1] as {
      onError: (error: unknown) => void
    }
    act(() => {
      shareOptions.onError(new Error("Share failed"))
    })

    expect(result.current.error).toBe("Share failed")
  })

  it("prefers the heartbeat error over the geolocation error", async () => {
    useGeolocationMock.mockReturnValue({
      ...geolocationState,
      error: "GPS unavailable",
    })
    heartbeatMock.mockRejectedValue(new Error("Signal lost"))

    const { result } = renderHook(() =>
      useDriverLocationPublisher({ mode: "online", locate: true })
    )

    await act(async () => {})

    expect(result.current.error).toBe("Signal lost")
  })
})

describe("useDriverLocationPublisher sharing", () => {
  it("shares the current location immediately", async () => {
    renderHook(() =>
      useDriverLocationPublisher({ mode: "online", locate: true })
    )

    await act(async () => {})

    expect(shareLocationMock).toHaveBeenCalledTimes(1)
    expect(shareLocationMock).toHaveBeenCalledWith(
      { latitude: 30.0444, longitude: 31.2357 },
      expect.anything()
    )
  })

  it("throttles online shares to 30 seconds", async () => {
    const { rerender } = renderHook(
      ({ mode }: { mode: DriverLocationMode }) =>
        useDriverLocationPublisher({ mode, locate: true }),
      { initialProps: { mode: "online" as DriverLocationMode } }
    )

    await act(async () => {})
    expect(shareLocationMock).toHaveBeenCalledTimes(1)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })
    useGeolocationMock.mockReturnValue({
      ...geolocationState,
      coordinates: { latitude: 30.05, longitude: 31.25 },
      updatedAt: "2026-11-17T00:00:05.000Z",
    })
    rerender({ mode: "online" })
    await act(async () => {})

    expect(shareLocationMock).toHaveBeenCalledTimes(1)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(24_000)
    })
    useGeolocationMock.mockReturnValue({
      ...geolocationState,
      coordinates: { latitude: 30.06, longitude: 31.26 },
      updatedAt: "2026-11-17T00:00:29.000Z",
    })
    rerender({ mode: "online" })
    await act(async () => {})

    expect(shareLocationMock).toHaveBeenCalledTimes(1)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1_000)
    })

    expect(shareLocationMock).toHaveBeenCalledTimes(2)
    expect(shareLocationMock).toHaveBeenLastCalledWith(
      { latitude: 30.06, longitude: 31.26 },
      expect.anything()
    )
  })

  it("throttles active-ride shares to 10 seconds", async () => {
    const { rerender } = renderHook(
      ({ mode }: { mode: DriverLocationMode }) =>
        useDriverLocationPublisher({ mode, locate: true }),
      { initialProps: { mode: "active" as DriverLocationMode } }
    )

    await act(async () => {})
    expect(shareLocationMock).toHaveBeenCalledTimes(1)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })
    useGeolocationMock.mockReturnValue({
      ...geolocationState,
      coordinates: { latitude: 30.05, longitude: 31.25 },
      updatedAt: "2026-11-17T00:00:05.000Z",
    })
    rerender({ mode: "active" })
    await act(async () => {})

    expect(shareLocationMock).toHaveBeenCalledTimes(1)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })
    useGeolocationMock.mockReturnValue({
      ...geolocationState,
      coordinates: { latitude: 30.06, longitude: 31.26 },
      updatedAt: "2026-11-17T00:00:10.000Z",
    })
    rerender({ mode: "active" })
    await act(async () => {})

    expect(shareLocationMock).toHaveBeenCalledTimes(2)
  })

  it("republishes the last known location every 30 seconds while stationary", async () => {
    renderHook(() =>
      useDriverLocationPublisher({ mode: "online", locate: true })
    )

    await act(async () => {})
    expect(shareLocationMock).toHaveBeenCalledTimes(1)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000)
    })
    expect(shareLocationMock).toHaveBeenCalledTimes(2)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000)
    })
    expect(shareLocationMock).toHaveBeenCalledTimes(3)
  })

  it("republishes the last known location every 10 seconds during an active ride", async () => {
    renderHook(() =>
      useDriverLocationPublisher({ mode: "active", locate: true })
    )

    await act(async () => {})
    expect(shareLocationMock).toHaveBeenCalledTimes(1)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000)
    })
    expect(shareLocationMock).toHaveBeenCalledTimes(2)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000)
    })
    expect(shareLocationMock).toHaveBeenCalledTimes(3)
  })

  it("does not share while offline", async () => {
    renderHook(() =>
      useDriverLocationPublisher({ mode: "off", locate: true })
    )

    await act(async () => {})

    expect(shareLocationMock).not.toHaveBeenCalled()
  })

  it("stops sharing when the driver goes offline", async () => {
    const { rerender } = renderHook(
      ({ mode }: { mode: DriverLocationMode }) =>
        useDriverLocationPublisher({ mode, locate: true }),
      { initialProps: { mode: "online" as DriverLocationMode } }
    )

    await act(async () => {})
    expect(shareLocationMock).toHaveBeenCalledTimes(1)

    rerender({ mode: "off" })
    useGeolocationMock.mockReturnValue({
      ...geolocationState,
      coordinates: { latitude: 30.05, longitude: 31.25 },
      updatedAt: "2026-11-17T00:00:05.000Z",
    })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000)
    })
    rerender({ mode: "off" })
    await act(async () => {})

    expect(shareLocationMock).toHaveBeenCalledTimes(1)
  })
})
