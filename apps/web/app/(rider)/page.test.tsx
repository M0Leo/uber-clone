import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import HomePage from "@/app/(rider)/page"
import type { Place, Ride, RouteGeometry } from "@/lib/ride-types"

const mocks = vi.hoisted(() => ({
  mapProps: vi.fn(),
  routerPush: vi.fn(),
  usePaymentReturnNotice: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.routerPush }),
}))

vi.mock("@/components/app/ride-map", () => ({
  RideMap: (props: unknown) => {
    mocks.mapProps(props)
    return null
  },
}))

vi.mock("@/components/app/active-ride-card", () => ({
  ActiveRideCard: () => null,
}))
vi.mock("@/components/app/driver-location-status", () => ({
  DriverLocationStatus: () => null,
}))
vi.mock("@/components/app/pending-payment-card", () => ({
  PendingPaymentCard: () => null,
}))
vi.mock("@/components/app/place-search", () => ({
  PlaceSearch: () => null,
}))
vi.mock("@/components/rider/recent-rides-card", () => ({
  RecentRidesCard: () => null,
}))

vi.mock("@/hooks/use-map-place-picker", () => ({
  useMapPlacePicker: () => ({
    activeTarget: "pickup",
    setActiveTarget: vi.fn(),
    isResolving: false,
    handleMapClick: vi.fn(),
  }),
}))

vi.mock("@/hooks/use-payment-return", () => ({
  usePaymentReturnNotice: () => mocks.usePaymentReturnNotice(),
}))

vi.mock("@/hooks/use-payments", () => ({
  usePendingPayment: vi.fn(),
}))

vi.mock("@/hooks/use-realtime", () => ({
  useRideRealtimeSync: vi.fn(),
}))

vi.mock("@/hooks/use-rides", () => ({
  useActiveRide: vi.fn(),
  useNearbyDrivers: vi.fn(),
  useRideEstimate: vi.fn(),
  useRiderDriverLocation: vi.fn(),
}))

vi.mock("@/stores/auth-store", () => ({
  useAuthStore: () => ({
    id: "rider-1",
    fullName: "Mona Hassan",
    role: "RIDER",
  }),
}))

import { usePendingPayment } from "@/hooks/use-payments"
import {
  useActiveRide,
  useNearbyDrivers,
  useRideEstimate,
  useRiderDriverLocation,
} from "@/hooks/use-rides"

const pickup: Place = {
  latitude: 30,
  longitude: 31,
  address: "Pickup",
}
const dropoff: Place = {
  latitude: 30.1,
  longitude: 31.1,
  address: "Dropoff",
}

const persistedRoute: RouteGeometry = {
  type: "LineString",
  coordinates: [
    [31, 30],
    [31.05, 30.02],
    [31.1, 30.1],
  ],
}
const estimateRoute: RouteGeometry = {
  type: "LineString",
  coordinates: [
    [31, 30],
    [31.2, 30.2],
  ],
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.usePaymentReturnNotice.mockReturnValue(false)

  vi.mocked(useActiveRide).mockReturnValue({
    data: { ride: null },
    isLoading: false,
    isError: false,
  } as never)
  vi.mocked(useNearbyDrivers).mockReturnValue({
    data: { drivers: [] },
  } as never)
  vi.mocked(useRiderDriverLocation).mockReturnValue({
    data: undefined,
    isError: false,
  } as never)
  vi.mocked(useRideEstimate).mockReturnValue({
    data: { route: estimateRoute },
    isFetching: false,
  } as never)
  vi.mocked(usePendingPayment).mockReturnValue({
    data: undefined,
    isLoading: false,
  } as never)
})

describe("rider home map", () => {
  it("uses the active ride's persisted route instead of the estimate", () => {
    vi.mocked(useActiveRide).mockReturnValue({
      data: {
        ride: {
          id: "ride-1",
          status: "ACCEPTED",
          pickup,
          dropoff,
          route: persistedRoute,
        } as Ride,
      },
      isLoading: false,
      isError: false,
    } as never)

    render(<HomePage />)

    expect(mocks.mapProps).toHaveBeenCalledWith(
      expect.objectContaining({
        pickup,
        dropoff,
        route: persistedRoute,
      })
    )
  })
})

describe("rider home payment return", () => {
  it("shows a checking message while a returned payment is still pending", () => {
    mocks.usePaymentReturnNotice.mockReturnValue(true)
    vi.mocked(usePendingPayment).mockReturnValue({
      data: { payment: { id: "payment-1" }, ride: { id: "ride-1" } },
      isLoading: false,
      isFetching: false,
    } as never)

    render(<HomePage />)

    expect(screen.getByRole("status")).toHaveTextContent(
      "Confirming your payment"
    )
  })
})
