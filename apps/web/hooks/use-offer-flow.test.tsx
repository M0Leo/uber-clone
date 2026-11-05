import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "@/lib/api-client"
import type { RideRequestSummary } from "@/lib/driver-types"
import type { Ride, RideOfferWindow } from "@/lib/ride-types"
import { ridesApi } from "@/lib/rides-api"
import { useAuthStore } from "@/stores/auth-store"
import { driverKeys } from "./use-driver-profile"
import { rideKeys } from "./use-rides"
import { useOfferFlow } from "./use-offer-flow"

vi.mock("@/lib/rides-api", () => ({
  ridesApi: {
    openOffer: vi.fn(),
    declineOffer: vi.fn(),
    accept: vi.fn(),
  },
}))

const openOfferMock = vi.mocked(ridesApi.openOffer)
const declineOfferMock = vi.mocked(ridesApi.declineOffer)
const acceptMock = vi.mocked(ridesApi.accept)

interface FlowProps {
  enabled: boolean
  requests: RideRequestSummary[]
  onAccepted: (ride: Ride) => void
  onOpenChange?: (open: boolean) => void
}

function request(
  overrides: Partial<RideRequestSummary> = {}
): RideRequestSummary {
  return {
    rideId: "ride-1",
    pickup: {
      latitude: 30.0444,
      longitude: 31.2357,
      address: "12 Tahrir Square",
    },
    dropoff: {
      latitude: 30.0756,
      longitude: 31.3445,
      address: "Cairo Festival City",
    },
    estimatedDistance: "8.4",
    estimatedDuration: 22,
    estimatedFare: "45.00",
    distanceToPickupKm: 2.4,
    requestedAt: "2026-11-05T10:00:00.000Z",
    ...overrides,
  }
}

function offerWindow(
  overrides: Partial<RideOfferWindow> = {}
): RideOfferWindow {
  return {
    rideId: "ride-1",
    fare: "45.00",
    shownAt: "2026-11-05T10:00:00.000Z",
    expiresAt: "2026-11-05T10:00:15.000Z",
    ...overrides,
  }
}

function acceptedRide(): Ride {
  return {
    id: "ride-1",
    status: "ACCEPTED",
    estimatedFare: "45.00",
  } as Ride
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

function setup(
  overrides: Partial<FlowProps> = {},
  client: QueryClient = createClient()
) {
  const initialProps: FlowProps = {
    enabled: true,
    requests: [request()],
    onAccepted: vi.fn(),
    onOpenChange: vi.fn(),
    ...overrides,
  }
  const rendered = renderHook((props: FlowProps) => useOfferFlow(props), {
    initialProps,
    wrapper: wrapper(client),
  })

  return { ...rendered, initialProps, client }
}

beforeEach(() => {
  openOfferMock.mockReset()
  declineOfferMock.mockReset()
  acceptMock.mockReset()

  openOfferMock.mockResolvedValue(offerWindow())
  declineOfferMock.mockResolvedValue(undefined)
  acceptMock.mockResolvedValue(acceptedRide())

  useAuthStore.setState({
    accessToken: "token",
    user: {
      id: "driver-1",
      fullName: "Mona Hassan",
      email: "mona@example.com",
      phone: "+201001234567",
      photoUrl: null,
      role: "DRIVER",
      createdAt: "2026-11-05T10:00:00.000Z",
      updatedAt: "2026-11-05T10:00:00.000Z",
    },
    status: "authenticated",
  })
})

describe("useOfferFlow", () => {
  it("does not open an offer while disabled", async () => {
    const { result } = setup({ enabled: false })

    await act(async () => {
      await Promise.resolve()
    })

    expect(openOfferMock).not.toHaveBeenCalled()
    expect(result.current.offer).toBeNull()
    expect(result.current.isOpening).toBe(false)
  })

  it("opens the first request and exposes its server window", async () => {
    const onOpenChange = vi.fn()
    const { result } = setup({ onOpenChange })

    await waitFor(() => expect(result.current.offer).toEqual(offerWindow()))

    expect(openOfferMock).toHaveBeenCalledTimes(1)
    expect(openOfferMock).toHaveBeenCalledWith("ride-1", "token")
    expect(onOpenChange).toHaveBeenCalledWith(true)
  })

  it("retries the remembered ride after an open failure", async () => {
    openOfferMock
      .mockRejectedValueOnce(new Error("Offer could not open"))
      .mockResolvedValueOnce(offerWindow())

    const { result } = setup()

    await waitFor(() =>
      expect(result.current.error).toBe("Offer could not open")
    )
    expect(result.current.offer).toBeNull()
    expect(result.current.isOpening).toBe(false)

    act(() => result.current.retry())

    await waitFor(() => expect(openOfferMock).toHaveBeenCalledTimes(2))
    expect(openOfferMock).toHaveBeenLastCalledWith("ride-1", "token")
    await waitFor(() => expect(result.current.offer).toEqual(offerWindow()))
  })

  it("accepts with the displayed fare and refreshes ride state", async () => {
    const ride = acceptedRide()
    const onAccepted = vi.fn()
    const onOpenChange = vi.fn()
    const { result, client } = setup({ onAccepted, onOpenChange })

    await waitFor(() => expect(result.current.offer).toEqual(offerWindow()))
    const invalidateSpy = vi.spyOn(client, "invalidateQueries")

    act(() => result.current.accept())

    await waitFor(() =>
      expect(acceptMock).toHaveBeenCalledWith(
        "ride-1",
        { expectedFare: 45 },
        "token"
      )
    )
    await waitFor(() => expect(onAccepted).toHaveBeenCalledWith(ride))
    await waitFor(() => expect(result.current.offer).toBeNull())

    expect(result.current.isAccepting).toBe(false)
    expect(client.getQueryData(rideKeys.active("driver-1"))).toEqual({ ride })
    expect(invalidateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: driverKeys.all })
    )
    expect(invalidateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: rideKeys.all })
    )
    expect(onOpenChange).toHaveBeenLastCalledWith(false)
  })

  it("rejects the offer and closes it", async () => {
    const onOpenChange = vi.fn()
    const { result } = setup({ onOpenChange })

    await waitFor(() => expect(result.current.offer).toEqual(offerWindow()))

    act(() => result.current.reject())

    await waitFor(() =>
      expect(declineOfferMock).toHaveBeenCalledWith(
        "ride-1",
        "REJECTED",
        "token"
      )
    )
    await waitFor(() => expect(result.current.offer).toBeNull())
    expect(onOpenChange).toHaveBeenLastCalledWith(false)
  })

  it("suppresses a rejected fare but opens a changed fare", async () => {
    const { result, rerender, initialProps } = setup()

    await waitFor(() => expect(result.current.offer).toEqual(offerWindow()))
    act(() => result.current.reject())
    await waitFor(() =>
      expect(declineOfferMock).toHaveBeenCalledWith(
        "ride-1",
        "REJECTED",
        "token"
      )
    )
    expect(result.current.offer).toBeNull()

    openOfferMock.mockClear()
    rerender({ ...initialProps, requests: [request()] })

    await act(async () => {
      await Promise.resolve()
    })
    expect(openOfferMock).not.toHaveBeenCalled()

    openOfferMock.mockResolvedValue(offerWindow({ fare: "52.00" }))
    rerender({
      ...initialProps,
      requests: [request({ estimatedFare: "52.00" })],
    })

    await waitFor(() => expect(openOfferMock).toHaveBeenCalledTimes(1))
    expect(openOfferMock).toHaveBeenCalledWith("ride-1", "token")
    await waitFor(() =>
      expect(result.current.offer).toEqual(offerWindow({ fare: "52.00" }))
    )
  })

  it("expires the offer", async () => {
    const { result } = setup()

    await waitFor(() => expect(result.current.offer).toEqual(offerWindow()))

    act(() => result.current.expire())

    await waitFor(() =>
      expect(declineOfferMock).toHaveBeenCalledWith(
        "ride-1",
        "EXPIRED",
        "token"
      )
    )
    await waitFor(() => expect(result.current.offer).toBeNull())
  })

  it("closes and refreshes requests when the fare changed on accept", async () => {
    acceptMock.mockRejectedValue(
      new ApiError("The fare changed.", 409, {}, "RIDE_OFFER_CHANGED")
    )
    const { result, client } = setup()

    await waitFor(() => expect(result.current.offer).toEqual(offerWindow()))
    const invalidateSpy = vi.spyOn(client, "invalidateQueries")

    act(() => result.current.accept())

    await waitFor(() => expect(result.current.error).toBe("The fare changed."))
    expect(result.current.offer).toBeNull()
    expect(invalidateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: driverKeys.all })
    )
  })
})
