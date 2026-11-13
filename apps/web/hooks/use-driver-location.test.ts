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
