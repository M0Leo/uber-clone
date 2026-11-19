import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Ride, RideStatus } from "@/lib/ride-types"
import { ridesApi } from "@/lib/rides-api"
import { useAuthStore } from "@/stores/auth-store"
import {
  rideKeys,
  useArrivalRoute,
  useNearbyDrivers,
  useRideHistory,
  useRiderDriverLocation,
} from "./use-rides"

vi.mock("@/lib/rides-api", () => ({
  ridesApi: {
    arrivalRoute: vi.fn(),
    driverLocation: vi.fn(),
    history: vi.fn(),
    nearbyDrivers: vi.fn(),
  },
}))

const arrivalRouteMock = vi.mocked(ridesApi.arrivalRoute)
const driverLocationMock = vi.mocked(ridesApi.driverLocation)
const historyMock = vi.mocked(ridesApi.history)
const nearbyDriversMock = vi.mocked(ridesApi.nearbyDrivers)
const locationResponse = {
  location: {
    latitude: 30.011,
    longitude: 31.022,
    updatedAt: "2026-11-05T10:00:00.000Z",
  },
}
const nearbyDriversResponse = {
  drivers: [
    {
      driverId: "driver-1",
      latitude: 30.011,
      longitude: 31.022,
      updatedAt: "2026-11-05T10:00:00.000Z",
    },
  ],
}
const historyResponse = {
  data: [
    {
      id: "ride-1",
      status: "COMPLETED",
      finalFare: "96.00",
      currency: "EGP",
    },
  ],
  meta: { page: 1, limit: 3, total: 1, totalPages: 1 },
}
const arrivalRouteResponse = {
  route: {
    type: "LineString" as const,
    coordinates: [
      [31.2, 30.0],
      [31.2357, 30.0444],
    ] as [number, number][],
  },
}

function ride(status: RideStatus, arrivedAt: string | null = null): Ride {
  return { id: "ride-1", status, arrivedAt } as Ride
}

function createClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
    },
  })
}

function wrapper(client: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>
  }
}

beforeEach(() => {
  arrivalRouteMock.mockReset()
  arrivalRouteMock.mockResolvedValue(arrivalRouteResponse)
  driverLocationMock.mockReset()
  driverLocationMock.mockResolvedValue(locationResponse)
  historyMock.mockReset()
  historyMock.mockResolvedValue(historyResponse as never)
  nearbyDriversMock.mockReset()
  nearbyDriversMock.mockResolvedValue(nearbyDriversResponse)
  useAuthStore.setState({
    accessToken: "token",
    user: {
      id: "rider-1",
      fullName: "Rider One",
      email: "rider@example.com",
      phone: "+201001234567",
      photoUrl: null,
      role: "RIDER",
      createdAt: "2026-11-05T10:00:00.000Z",
      updatedAt: "2026-11-05T10:00:00.000Z",
    },
    status: "authenticated",
  })
})

describe("useRideHistory", () => {
  it("loads rider history with the requested page and limit", async () => {
    const client = createClient()
    const { result } = renderHook(() => useRideHistory({ page: 1, limit: 3 }), {
      wrapper: wrapper(client),
    })

    await waitFor(() => expect(result.current.data).toEqual(historyResponse))
    expect(historyMock).toHaveBeenCalledWith(
      { page: 1, limit: 3, status: undefined },
      "token"
    )
  })

  it("is disabled without an authenticated rider", async () => {
    useAuthStore.setState({ accessToken: null, user: null })
    const client = createClient()
    const { result } = renderHook(() => useRideHistory({ page: 1, limit: 3 }), {
      wrapper: wrapper(client),
    })

    await waitFor(() => expect(result.current.fetchStatus).toBe("idle"))
    expect(historyMock).not.toHaveBeenCalled()
  })
})

describe("useRiderDriverLocation", () => {
  it.each(["REQUESTED", "COMPLETED"] as const)(
    "is disabled for %s rides",
    async (status) => {
      const client = createClient()
      const { result } = renderHook(
        () => useRiderDriverLocation(ride(status)),
        { wrapper: wrapper(client) }
      )

      await waitFor(() => expect(result.current.fetchStatus).toBe("idle"))
      expect(driverLocationMock).not.toHaveBeenCalled()
    }
  )

  it.each(["ACCEPTED", "IN_PROGRESS"] as const)(
    "loads the driver location for %s rides",
    async (status) => {
      const client = createClient()
      const { result } = renderHook(
        () => useRiderDriverLocation(ride(status)),
        { wrapper: wrapper(client) }
      )

      await waitFor(() => expect(result.current.data).toEqual(locationResponse))
      expect(driverLocationMock).toHaveBeenCalledWith("ride-1", "token")
    }
  )

  it("forces a cached location to null after completion", async () => {
    const client = createClient()
    client.setQueryData(rideKeys.driverLocation("ride-1"), locationResponse)

    const { result } = renderHook(
      () => useRiderDriverLocation(ride("COMPLETED")),
      { wrapper: wrapper(client) }
    )

    await waitFor(() => expect(result.current.data).toEqual({ location: null }))
    expect(driverLocationMock).not.toHaveBeenCalled()
  })
})

describe("useNearbyDrivers", () => {
  it.each(["ACCEPTED", "IN_PROGRESS", "COMPLETED", "CANCELLED"] as const)(
    "is disabled for %s rides",
    async (status) => {
      const client = createClient()
      const { result } = renderHook(() => useNearbyDrivers(ride(status)), {
        wrapper: wrapper(client),
      })

      await waitFor(() => expect(result.current.fetchStatus).toBe("idle"))
      expect(nearbyDriversMock).not.toHaveBeenCalled()
    }
  )

  it("loads nearby drivers while the ride is searching", async () => {
    const client = createClient()
    const { result } = renderHook(() => useNearbyDrivers(ride("REQUESTED")), {
      wrapper: wrapper(client),
    })

    await waitFor(() =>
      expect(result.current.data).toEqual(nearbyDriversResponse)
    )
    expect(nearbyDriversMock).toHaveBeenCalledWith("ride-1", "token")
  })

  it("keeps polling nearby drivers slowly as a realtime fallback", async () => {
    vi.useFakeTimers()

    try {
      const client = createClient()
      const { result } = renderHook(() => useNearbyDrivers(ride("REQUESTED")), {
        wrapper: wrapper(client),
      })

      await vi.waitFor(() =>
        expect(result.current.data).toEqual(nearbyDriversResponse)
      )
      expect(nearbyDriversMock).toHaveBeenCalledTimes(1)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000)
      })

      await vi.waitFor(() => expect(nearbyDriversMock).toHaveBeenCalledTimes(2))
    } finally {
      vi.useRealTimers()
    }
  })

  it("forces cached nearby drivers to empty after acceptance", async () => {
    const client = createClient()
    client.setQueryData(rideKeys.nearbyDrivers("ride-1"), nearbyDriversResponse)

    const { result } = renderHook(() => useNearbyDrivers(ride("ACCEPTED")), {
      wrapper: wrapper(client),
    })

    await waitFor(() => expect(result.current.data).toEqual({ drivers: [] }))
    expect(nearbyDriversMock).not.toHaveBeenCalled()
  })
})

describe("useArrivalRoute", () => {
  const driverLocation = { latitude: 30, longitude: 31.2 }

  it.each(["REQUESTED", "IN_PROGRESS", "COMPLETED", "CANCELLED"] as const)(
    "is disabled for %s rides",
    async (status) => {
      const client = createClient()
      const { result } = renderHook(
        () => useArrivalRoute(ride(status), driverLocation),
        { wrapper: wrapper(client) }
      )

      await waitFor(() => expect(result.current.fetchStatus).toBe("idle"))
      expect(arrivalRouteMock).not.toHaveBeenCalled()
    }
  )

  it("is disabled after the driver has arrived", async () => {
    const client = createClient()
    const { result } = renderHook(
      () =>
        useArrivalRoute(
          ride("ACCEPTED", "2026-11-18T10:00:00.000Z"),
          driverLocation
        ),
      { wrapper: wrapper(client) }
    )

    await waitFor(() => expect(result.current.fetchStatus).toBe("idle"))
    expect(arrivalRouteMock).not.toHaveBeenCalled()
  })

  it("is disabled without a live driver location", async () => {
    const client = createClient()
    const { result } = renderHook(
      () => useArrivalRoute(ride("ACCEPTED"), null),
      { wrapper: wrapper(client) }
    )

    await waitFor(() => expect(result.current.fetchStatus).toBe("idle"))
    expect(arrivalRouteMock).not.toHaveBeenCalled()
  })

  it("loads the route for an accepted ride before arrival", async () => {
    const client = createClient()
    const { result } = renderHook(
      () => useArrivalRoute(ride("ACCEPTED"), driverLocation),
      { wrapper: wrapper(client) }
    )

    await waitFor(() => expect(result.current.data).toEqual(arrivalRouteResponse))
    expect(arrivalRouteMock).toHaveBeenCalledWith(
      "ride-1",
      driverLocation,
      "token"
    )
  })

  it("keeps the same query until the driver moves at least 50 metres", async () => {
    const client = createClient()
    const activeRide = ride("ACCEPTED")
    const { rerender } = renderHook(
      ({ location }: { location: { latitude: number; longitude: number } }) =>
        useArrivalRoute(activeRide, location),
      {
        wrapper: wrapper(client),
        initialProps: { location: { latitude: 30, longitude: 31.2 } },
      }
    )

    await waitFor(() => expect(arrivalRouteMock).toHaveBeenCalledTimes(1))

    rerender({ location: { latitude: 30.0002, longitude: 31.2 } })
    await waitFor(() => expect(arrivalRouteMock).toHaveBeenCalledTimes(1))

    rerender({ location: { latitude: 30.0006, longitude: 31.2 } })
    await waitFor(() => expect(arrivalRouteMock).toHaveBeenCalledTimes(2))
  })
})
