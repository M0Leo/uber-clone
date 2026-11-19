import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, render } from "@testing-library/react"
import type { ReactNode } from "react"
import { REALTIME_EVENTS } from "@repo/shared"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  RealtimeProvider,
  useRealtime,
} from "@/components/app/realtime-provider"
import { API_BASE_URL } from "@/lib/api-client"
import { initialAuthState, useAuthStore } from "@/stores/auth-store"
import { paymentKeys } from "@/lib/payment-types"
import { driverKeys } from "./use-driver-profile"
import { rideKeys } from "./use-rides"
import { useRealtimeEvent, useRideRealtimeSync } from "./use-realtime"

interface Listener {
  (payload?: unknown): void
}

const realtime = vi.hoisted(() => {
  const listeners = new Map<string, Array<(payload?: unknown) => void>>()

  const socket = {
    on: vi.fn((event: string, handler: (payload?: unknown) => void) => {
      listeners.set(event, [...(listeners.get(event) ?? []), handler])
    }),
    off: vi.fn((event: string, handler: (payload?: unknown) => void) => {
      listeners.set(
        event,
        (listeners.get(event) ?? []).filter((candidate) => candidate !== handler)
      )
    }),
    removeAllListeners: vi.fn(() => {
      listeners.clear()
    }),
    disconnect: vi.fn(),
  }

  return {
    io: vi.fn(() => socket),
    socket,
    emit: (event: string, payload?: unknown) => {
      for (const handler of [...(listeners.get(event) ?? [])]) {
        handler(payload)
      }
    },
    registered: (event: string) => listeners.get(event) ?? [],
    reset: () => {
      listeners.clear()
      socket.on.mockClear()
      socket.off.mockClear()
      socket.removeAllListeners.mockClear()
      socket.disconnect.mockClear()
    },
  }
})

vi.mock("socket.io-client", () => ({
  io: realtime.io,
}))

function connectUser(token = "token-1"): void {
  act(() => {
    useAuthStore.setState({
      accessToken: token,
      user: {
        id: "rider-1",
        fullName: "Ali Hassan",
        email: "ali@example.com",
        phone: "+201000000001",
        photoUrl: null,
        role: "RIDER",
        createdAt: "2026-11-05T10:00:00.000Z",
        updatedAt: "2026-11-05T10:00:00.000Z",
      },
      status: "authenticated",
    })
  })
}

function renderProvider(children: ReactNode = null) {
  const state: { socket: unknown; connected: boolean } = {
    socket: null,
    connected: false,
  }

  function Probe() {
    const value = useRealtime()
    state.socket = value.socket
    state.connected = value.connected
    return null
  }

  const view = render(
    <RealtimeProvider>
      <Probe />
      {children}
    </RealtimeProvider>
  )

  return { ...view, state }
}

function registeredCalls(event: string) {
  return realtime.socket.on.mock.calls.filter(([name]) => name === event)
}

afterEach(() => {
  vi.restoreAllMocks()
})

beforeEach(() => {
  realtime.reset()
  realtime.io.mockImplementation(() => realtime.socket)
  useAuthStore.setState(initialAuthState)
})

describe("RealtimeProvider", () => {
  it("does not connect without an access token", () => {
    const { state } = renderProvider()

    expect(realtime.io).not.toHaveBeenCalled()
    expect(state.socket).toBeNull()
    expect(state.connected).toBe(false)
  })

  it("connects to the realtime namespace with the access token", () => {
    const { state } = renderProvider()

    connectUser()

    expect(realtime.io).toHaveBeenCalledTimes(1)
    expect(realtime.io).toHaveBeenCalledWith("http://localhost:4000/realtime", {
      auth: { token: "token-1" },
      transports: ["websocket"],
      reconnection: true,
    })
    expect(realtime.io).toHaveBeenCalledWith(
      `${API_BASE_URL}/realtime`,
      expect.objectContaining({ auth: { token: "token-1" } })
    )
    expect(state.socket).toBe(realtime.socket)
    expect(state.connected).toBe(false)

    act(() => {
      realtime.emit("connect")
    })
    expect(state.connected).toBe(true)

    act(() => {
      realtime.emit("disconnect")
    })
    expect(state.connected).toBe(false)
  })

  it("disconnects and clears state when the token is removed", () => {
    const { state } = renderProvider()

    connectUser()
    act(() => {
      realtime.emit("connect")
    })
    expect(state.connected).toBe(true)

    act(() => {
      useAuthStore.setState(initialAuthState)
    })

    expect(realtime.socket.removeAllListeners).toHaveBeenCalled()
    expect(realtime.socket.disconnect).toHaveBeenCalled()
    expect(state.socket).toBeNull()
    expect(state.connected).toBe(false)
    expect(realtime.io).toHaveBeenCalledTimes(1)
  })
})

describe("useRealtimeEvent", () => {
  function EventProbe({
    event,
    handler,
  }: {
    event: string
    handler: (payload: unknown) => void
  }) {
    useRealtimeEvent(event, handler)
    return null
  }

  it("registers a handler once the socket exists and removes the exact wrapper on unmount", () => {
    const handlerOne = vi.fn()
    const handlerTwo = vi.fn()

    const view = render(
      <RealtimeProvider>
        <EventProbe event={REALTIME_EVENTS.rideUpdated} handler={handlerOne} />
      </RealtimeProvider>
    )

    expect(realtime.registered(REALTIME_EVENTS.rideUpdated)).toHaveLength(0)

    connectUser()

    expect(
      registeredCalls(REALTIME_EVENTS.rideUpdated)
    ).toHaveLength(1)

    act(() => {
      realtime.emit(REALTIME_EVENTS.rideUpdated, { rideId: "ride-1" })
    })
    expect(handlerOne).toHaveBeenCalledTimes(1)
    expect(handlerOne).toHaveBeenCalledWith({ rideId: "ride-1" })

    view.rerender(
      <RealtimeProvider>
        <EventProbe event={REALTIME_EVENTS.rideUpdated} handler={handlerTwo} />
      </RealtimeProvider>
    )

    expect(
      registeredCalls(REALTIME_EVENTS.rideUpdated)
    ).toHaveLength(1)

    act(() => {
      realtime.emit(REALTIME_EVENTS.rideUpdated, { rideId: "ride-2" })
    })
    expect(handlerOne).toHaveBeenCalledTimes(1)
    expect(handlerTwo).toHaveBeenCalledTimes(1)
    expect(handlerTwo).toHaveBeenCalledWith({ rideId: "ride-2" })

    const registration = registeredCalls(REALTIME_EVENTS.rideUpdated)[0]
    expect(registration).toBeDefined()

    view.unmount()

    expect(realtime.socket.off).toHaveBeenCalledWith(
      REALTIME_EVENTS.rideUpdated,
      registration?.[1]
    )
  })
})

describe("useRideRealtimeSync", () => {
  function SyncProbe() {
    useRideRealtimeSync()
    return null
  }

  function setup() {
    const client = new QueryClient({
      defaultOptions: {
        queries: { retry: false, gcTime: Infinity },
      },
    })
    const invalidateSpy = vi.spyOn(client, "invalidateQueries")

    connectUser()

    render(
      <QueryClientProvider client={client}>
        <RealtimeProvider>
          <SyncProbe />
        </RealtimeProvider>
      </QueryClientProvider>
    )

    return { invalidateSpy, client }
  }

  function setActiveRide(
    client: QueryClient,
    overrides: Record<string, unknown> = {}
  ) {
    client.setQueryData(rideKeys.active("rider-1"), {
      dispatchState: "SEARCHING",
      ride: {
        id: "ride-1",
        riderId: "rider-1",
        driverId: null,
        status: "REQUESTED",
        pickup: { latitude: 30, longitude: 31, address: "Pickup" },
        dropoff: { latitude: 30.1, longitude: 31.1, address: "Dropoff" },
        ...overrides,
      },
    })
  }

  it("invalidates ride and driver queries on ride:updated", () => {
    const { invalidateSpy } = setup()

    act(() => {
      realtime.emit(REALTIME_EVENTS.rideUpdated, {
        rideId: "ride-1",
        status: "ACCEPTED",
      })
    })

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: rideKeys.all })
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: driverKeys.all })
  })

  it("invalidates payment queries on payment:updated", () => {
    const { invalidateSpy } = setup()

    act(() => {
      realtime.emit(REALTIME_EVENTS.paymentUpdated, {
        paymentId: "payment-1",
        rideId: "ride-1",
        status: "PENDING",
      })
    })

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: paymentKeys.all })
  })

  it("invalidates ride queries on ride:searching", () => {
    const { invalidateSpy } = setup()

    act(() => {
      realtime.emit(REALTIME_EVENTS.rideSearching, { rideId: "ride-1" })
    })

    expect(invalidateSpy).toHaveBeenCalledTimes(1)
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: rideKeys.all })
    expect(invalidateSpy).not.toHaveBeenCalledWith({
      queryKey: driverKeys.all,
    })
  })

  it("adds a nearby driver from a realtime location event", () => {
    const { client, invalidateSpy } = setup()
    setActiveRide(client)
    client.setQueryData(rideKeys.nearbyDrivers("ride-1"), { drivers: [] })

    act(() => {
      realtime.emit(REALTIME_EVENTS.driverLocationUpdated, {
        driverId: "driver-1",
        latitude: 30.01,
        longitude: 31.01,
        updatedAt: "2026-11-19T16:00:00.000Z",
        available: true,
      })
    })

    expect(client.getQueryData(rideKeys.nearbyDrivers("ride-1"))).toEqual({
      drivers: [
        {
          driverId: "driver-1",
          latitude: 30.01,
          longitude: 31.01,
          updatedAt: "2026-11-19T16:00:00.000Z",
        },
      ],
    })
    expect(invalidateSpy).not.toHaveBeenCalled()
  })

  it("ignores a nearby location outside the search radius", () => {
    const { client } = setup()
    setActiveRide(client)
    client.setQueryData(rideKeys.nearbyDrivers("ride-1"), { drivers: [] })

    act(() => {
      realtime.emit(REALTIME_EVENTS.driverLocationUpdated, {
        driverId: "driver-1",
        latitude: 31,
        longitude: 32,
        updatedAt: "2026-11-19T16:00:00.000Z",
        available: true,
      })
    })

    expect(client.getQueryData(rideKeys.nearbyDrivers("ride-1"))).toEqual({
      drivers: [],
    })
  })

  it("removes a nearby driver when it becomes unavailable", () => {
    const { client } = setup()
    setActiveRide(client)
    client.setQueryData(rideKeys.nearbyDrivers("ride-1"), {
      drivers: [
        {
          driverId: "driver-1",
          latitude: 30.01,
          longitude: 31.01,
          updatedAt: "2026-11-19T15:59:00.000Z",
        },
      ],
    })

    act(() => {
      realtime.emit(REALTIME_EVENTS.driverLocationUpdated, {
        driverId: "driver-1",
        latitude: 30.01,
        longitude: 31.01,
        updatedAt: "2026-11-19T16:00:00.000Z",
        available: false,
      })
    })

    expect(client.getQueryData(rideKeys.nearbyDrivers("ride-1"))).toEqual({
      drivers: [],
    })
  })

  it("updates the assigned driver location from realtime events", () => {
    const { client } = setup()
    setActiveRide(client, {
      status: "ACCEPTED",
      driverId: "driver-1",
    })
    client.setQueryData(rideKeys.driverLocation("ride-1"), { location: null })

    act(() => {
      realtime.emit(REALTIME_EVENTS.driverLocationUpdated, {
        driverId: "driver-1",
        latitude: 30.02,
        longitude: 31.02,
        updatedAt: "2026-11-19T16:00:00.000Z",
        available: false,
      })
    })

    expect(client.getQueryData(rideKeys.driverLocation("ride-1"))).toEqual({
      location: {
        latitude: 30.02,
        longitude: 31.02,
        updatedAt: "2026-11-19T16:00:00.000Z",
      },
    })
  })
})
