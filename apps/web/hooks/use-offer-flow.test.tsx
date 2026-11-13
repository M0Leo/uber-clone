import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, renderHook, waitFor } from "@testing-library/react"
import type { ReactNode } from "react"
import { REALTIME_EVENTS, type RideOfferPayload } from "@repo/shared"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { ApiError } from "@/lib/api-client"
import { driversApi } from "@/lib/drivers-api"
import type { Ride } from "@/lib/ride-types"
import { ridesApi } from "@/lib/rides-api"
import { useAuthStore } from "@/stores/auth-store"
import { driverKeys } from "./use-driver-profile"
import { rideKeys } from "./use-rides"
import { useOfferFlow } from "./use-offer-flow"

const realtimeHandlers = new Map<string, (payload: unknown) => void>()

vi.mock("./use-realtime", () => ({
  useRealtimeEvent: (event: string, handler: (payload: unknown) => void) => {
    realtimeHandlers.set(event, handler)
  },
}))

vi.mock("@/lib/rides-api", () => ({
  ridesApi: {
    declineOffer: vi.fn(),
    accept: vi.fn(),
  },
}))

vi.mock("@/lib/drivers-api", () => ({
  driversApi: {
    currentOffer: vi.fn(),
  },
}))

const declineOfferMock = vi.mocked(ridesApi.declineOffer)
const acceptMock = vi.mocked(ridesApi.accept)
const currentOfferMock = vi.mocked(driversApi.currentOffer)

interface FlowProps {
  enabled: boolean
  onAccepted: (ride: Ride) => void
  onOpenChange?: (open: boolean) => void
}

function emitRealtime(event: string, payload: unknown): void {
  act(() => {
    realtimeHandlers.get(event)?.(payload)
  })
}

function offerPayload(
  overrides: Partial<RideOfferPayload> = {}
): RideOfferPayload {
  return {
    rideId: "ride-1",
    fare: "45.00",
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
    distanceToPickupKm: 2.4,
    requestedAt: "2026-11-05T10:00:00.000Z",
    shownAt: "2026-11-05T10:00:01.000Z",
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

const clients: QueryClient[] = []

function createClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: Infinity },
    },
  })
  clients.push(client)

  return client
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
  realtimeHandlers.clear()

  declineOfferMock.mockReset()
  acceptMock.mockReset()
  currentOfferMock.mockReset()

  currentOfferMock.mockResolvedValue({ offer: null })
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

afterEach(() => {
  for (const client of clients.splice(0)) {
    client.clear()
  }
})

describe("useOfferFlow", () => {
  it("does not show a polled offer while disabled", async () => {
    currentOfferMock.mockResolvedValue({ offer: offerPayload() })
    const { result } = setup({ enabled: false })

    emitRealtime(REALTIME_EVENTS.rideOffer, offerPayload())

    await act(async () => {
      await Promise.resolve()
    })

    expect(currentOfferMock).not.toHaveBeenCalled()
    expect(result.current.offer).toBeNull()
  })

  it("shows a pushed socket offer and opens once", async () => {
    const onOpenChange = vi.fn()
    const { result } = setup({ onOpenChange })

    expect(onOpenChange).not.toHaveBeenCalled()

    emitRealtime(REALTIME_EVENTS.rideOffer, offerPayload())

    await waitFor(() => expect(result.current.offer).toEqual(offerPayload()))
    expect(onOpenChange).toHaveBeenCalledTimes(1)
    expect(onOpenChange).toHaveBeenCalledWith(true)
  })

  it("shows a polled offer when no socket event arrives", async () => {
    currentOfferMock.mockResolvedValue({ offer: offerPayload() })
    const onOpenChange = vi.fn()
    const { result } = setup({ onOpenChange })

    await waitFor(() => expect(result.current.offer).toEqual(offerPayload()))

    expect(currentOfferMock).toHaveBeenCalledWith("token")
    expect(onOpenChange).toHaveBeenCalledWith(true)
  })

  it("accepts with the displayed fare and refreshes ride state", async () => {
    const ride = acceptedRide()
    const onAccepted = vi.fn()
    const onOpenChange = vi.fn()
    const { result, client } = setup({ onAccepted, onOpenChange })

    emitRealtime(REALTIME_EVENTS.rideOffer, offerPayload())
    await waitFor(() => expect(result.current.offer).toEqual(offerPayload()))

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
    expect(client.getQueryData(rideKeys.active("driver-1"))).toEqual({
      ride,
      dispatchState: null,
    })
    expect(invalidateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: driverKeys.all })
    )
    expect(invalidateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: rideKeys.all })
    )
    expect(onOpenChange).toHaveBeenLastCalledWith(false)
  })

  it("rejects the offer and declines with REJECTED", async () => {
    const onOpenChange = vi.fn()
    const { result } = setup({ onOpenChange })

    emitRealtime(REALTIME_EVENTS.rideOffer, offerPayload())
    await waitFor(() => expect(result.current.offer).toEqual(offerPayload()))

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

  it("expires the offer and declines with EXPIRED", async () => {
    const onOpenChange = vi.fn()
    const { result } = setup({ onOpenChange })

    emitRealtime(REALTIME_EVENTS.rideOffer, offerPayload())
    await waitFor(() => expect(result.current.offer).toEqual(offerPayload()))

    act(() => result.current.expire())

    await waitFor(() =>
      expect(declineOfferMock).toHaveBeenCalledWith(
        "ride-1",
        "EXPIRED",
        "token"
      )
    )
    await waitFor(() => expect(result.current.offer).toBeNull())
    expect(onOpenChange).toHaveBeenLastCalledWith(false)
  })

  it("closes the offer only for a matching rideId", async () => {
    const onOpenChange = vi.fn()
    const { result } = setup({ onOpenChange })

    emitRealtime(REALTIME_EVENTS.rideOffer, offerPayload())
    await waitFor(() => expect(result.current.offer).toEqual(offerPayload()))

    emitRealtime(REALTIME_EVENTS.offerClosed, {
      rideId: "ride-2",
      reason: "FARE_CHANGED",
    })
    expect(result.current.offer).toEqual(offerPayload())

    emitRealtime(REALTIME_EVENTS.offerClosed, {
      rideId: "ride-1",
      reason: "FARE_CHANGED",
    })
    await waitFor(() => expect(result.current.offer).toBeNull())
    expect(onOpenChange).toHaveBeenLastCalledWith(false)
  })

  it("replaces the offer when a new fare is pushed", async () => {
    const onOpenChange = vi.fn()
    const { result } = setup({ onOpenChange })

    emitRealtime(REALTIME_EVENTS.rideOffer, offerPayload())
    await waitFor(() => expect(result.current.offer).toEqual(offerPayload()))

    emitRealtime(REALTIME_EVENTS.rideOffer, offerPayload({ fare: "52.00" }))

    await waitFor(() => expect(result.current.offer?.fare).toBe("52.00"))
    expect(onOpenChange).toHaveBeenCalledTimes(1)
    expect(onOpenChange).toHaveBeenCalledWith(true)
  })

  it("recovers from a failed poll after refreshOffer", async () => {
    currentOfferMock
      .mockRejectedValueOnce(new Error("Network down"))
      .mockResolvedValue({ offer: offerPayload() })
    const { result, client } = setup()

    await waitFor(() =>
      expect(
        client.getQueryState(driverKeys.offer("driver-1"))?.status
      ).toBe("error")
    )
    expect(result.current.offer).toBeNull()

    const invalidateSpy = vi.spyOn(client, "invalidateQueries")

    act(() => result.current.refreshOffer())

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: driverKeys.offer("driver-1"),
    })
    await waitFor(() => expect(result.current.offer).toEqual(offerPayload()))
  })

  it("shows an error and refreshes queries when the fare changed on accept", async () => {
    acceptMock.mockRejectedValue(
      new ApiError("The fare changed.", 409, {}, "RIDE_OFFER_CHANGED")
    )
    const { result, client } = setup()

    emitRealtime(REALTIME_EVENTS.rideOffer, offerPayload())
    await waitFor(() => expect(result.current.offer).toEqual(offerPayload()))

    const invalidateSpy = vi.spyOn(client, "invalidateQueries")

    act(() => result.current.accept())

    await waitFor(() => expect(result.current.error).toBe("The fare changed."))
    expect(result.current.offer).toBeNull()
    expect(invalidateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: driverKeys.all })
    )
    expect(invalidateSpy).toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: rideKeys.all })
    )
  })
})
