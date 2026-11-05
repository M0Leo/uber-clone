import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { Ride, RideStatus } from "@/lib/ride-types"
import { ridesApi } from "@/lib/rides-api"
import { useAuthStore } from "@/stores/auth-store"
import { rideKeys, useRiderDriverLocation } from "./use-rides"

vi.mock("@/lib/rides-api", () => ({
  ridesApi: {
    driverLocation: vi.fn(),
  },
}))

const driverLocationMock = vi.mocked(ridesApi.driverLocation)
const locationResponse = {
  location: {
    latitude: 30.011,
    longitude: 31.022,
    updatedAt: "2026-11-05T10:00:00.000Z",
  },
}

function ride(status: RideStatus): Ride {
  return { id: "ride-1", status } as Ride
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
    return (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    )
  }
}

beforeEach(() => {
  driverLocationMock.mockReset()
  driverLocationMock.mockResolvedValue(locationResponse)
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

describe("useRiderDriverLocation", () => {
  it.each(["REQUESTED", "COMPLETED"] as const)(
    "is disabled for %s rides",
    async (status) => {
      const client = createClient()
      const { result } = renderHook(
        () => useRiderDriverLocation(ride(status)),
        { wrapper: wrapper(client) },
      )

      await waitFor(() => expect(result.current.fetchStatus).toBe("idle"))
      expect(driverLocationMock).not.toHaveBeenCalled()
    },
  )

  it.each(["ACCEPTED", "IN_PROGRESS"] as const)(
    "loads the driver location for %s rides",
    async (status) => {
      const client = createClient()
      const { result } = renderHook(
        () => useRiderDriverLocation(ride(status)),
        { wrapper: wrapper(client) },
      )

      await waitFor(() =>
        expect(result.current.data).toEqual(locationResponse),
      )
      expect(driverLocationMock).toHaveBeenCalledWith("ride-1", "token")
    },
  )

  it("forces a cached location to null after completion", async () => {
    const client = createClient()
    client.setQueryData(rideKeys.driverLocation("ride-1"), locationResponse)

    const { result } = renderHook(
      () => useRiderDriverLocation(ride("COMPLETED")),
      { wrapper: wrapper(client) },
    )

    await waitFor(() =>
      expect(result.current.data).toEqual({ location: null }),
    )
    expect(driverLocationMock).not.toHaveBeenCalled()
  })
})
