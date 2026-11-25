import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import DriverActiveRidePage from "@/app/(driver)/driver/ride/page"
import type {
  Ride,
  RideCompletionResponse,
  RidePayment,
  RouteGeometry,
} from "@/lib/ride-types"
import { ActiveDrive } from "./active-drive"

const {
  pushMock,
  activeRideQueryMock,
  arrivalRouteQueryMock,
  arriveMutateMock,
  startMutateMock,
  completeMutateAsyncMock,
  locationMock,
  refreshLocationMock,
  rideMapPropsMock,
} = vi.hoisted(() => ({
  pushMock: vi.fn(),
  activeRideQueryMock: vi.fn(),
  arrivalRouteQueryMock: vi.fn(),
  arriveMutateMock: vi.fn(),
  startMutateMock: vi.fn(),
  completeMutateAsyncMock: vi.fn(),
  locationMock: vi.fn(),
  refreshLocationMock: vi.fn(),
  rideMapPropsMock: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    replace: vi.fn(),
    refresh: vi.fn(),
  }),
}))

vi.mock("@/components/app/ride-map", () => ({
  RideMap: (props: unknown) => {
    rideMapPropsMock(props)
    return <div data-testid="ride-map" />
  },
}))

vi.mock("@/components/driver/driver-location-context", () => ({
  useDriverLocation: locationMock,
}))

vi.mock("@/hooks/use-rides", () => ({
  useActiveRide: activeRideQueryMock,
  useArrivalRoute: arrivalRouteQueryMock,
  useArriveRide: () => ({
    mutate: arriveMutateMock,
    isPending: false,
    error: null,
  }),
  useStartRide: () => ({
    mutate: startMutateMock,
    isPending: false,
    error: null,
  }),
  useCompleteRide: () => ({
    mutateAsync: completeMutateAsyncMock,
    isPending: false,
    error: null,
  }),
}))

vi.mock("@/hooks/use-payouts", () => ({
  usePayoutStatus: () => ({
    data: {
      accountId: null,
      onboarded: false,
      chargesEnabled: false,
      payoutsEnabled: false,
      detailsSubmitted: false,
    },
    isLoading: false,
    isError: false,
  }),
  useCreatePayoutAccount: () => ({
    mutateAsync: vi.fn(),
    isPending: false,
  }),
}))

const now = "2026-11-05T10:00:00.000Z"
const route: RouteGeometry = {
  type: "LineString",
  coordinates: [
    [31.2357, 30.0444],
    [31.2427, 30.0535],
    [31.2497, 30.0626],
  ],
}
const arrivalRoute: RouteGeometry = {
  type: "LineString",
  coordinates: [
    [31.24, 30.05],
    [31.2357, 30.0444],
  ],
}

function ride(overrides: Partial<Ride> = {}): Ride {
  return {
    id: "ride-1",
    riderId: "rider-1",
    driverId: "driver-1",
    status: "ACCEPTED",
    pickup: {
      latitude: 30.0444,
      longitude: 31.2357,
      address: "Tahrir Square, Cairo",
    },
    dropoff: {
      latitude: 30.0626,
      longitude: 31.2497,
      address: "Ramses Station, Cairo",
    },
    route,
    estimatedDistance: "5.25",
    estimatedDuration: 18,
    estimatedFare: "120.00",
    actualDistance: null,
    actualDuration: null,
    finalFare: null,
    surgeMultiplier: "1.00",
    currency: "EGP",
    requestedAt: "2026-11-05T09:55:00.000Z",
    acceptedAt: "2026-11-05T09:56:00.000Z",
    arrivedAt: null,
    startedAt: null,
    completedAt: null,
    cancelledAt: null,
    cancellationReason: null,
    cancelledById: null,
    rating: null,
    feedback: null,
    rider: {
      id: "rider-1",
      fullName: "Nour Adel",
      email: "nour@example.com",
      phone: "+201001234567",
      photoUrl: null,
      role: "RIDER",
      createdAt: now,
      updatedAt: now,
    },
    driver: {
      id: "driver-1",
      fullName: "Mona Hassan",
      photoUrl: null,
      rating: "4.80",
      totalRides: 10,
      vehicle: {
        make: "Toyota",
        model: "Corolla",
        color: "White",
        plateNumber: "ABC-123",
      },
    },
    payment: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

function payment(overrides: Partial<RidePayment> = {}): RidePayment {
  return {
    id: "payment-1",
    rideId: "ride-1",
    riderId: "rider-1",
    driverId: "driver-1",
    attempt: 1,
    amount: "120.00",
    currency: "EGP",
    commission: "24.00",
    driverEarnings: "96.00",
    method: "CASH",
    status: "SUCCEEDED",
    stripePaymentIntentId: null,
    failureReason: null,
    processedAt: null,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  }
}

function completionResult(): RideCompletionResponse {
  return {
    ride: ride({
      status: "COMPLETED",
      arrivedAt: "2026-11-05T09:58:00.000Z",
      startedAt: "2026-11-05T10:00:00.000Z",
      completedAt: "2026-11-05T10:18:00.000Z",
      actualDistance: "5.25",
      actualDuration: 18,
      finalFare: "120.00",
    }),
    payment: payment(),
  }
}

function recentLocation() {
  return {
    coordinates: { latitude: 30.05, longitude: 31.24 },
    status: "ready" as const,
    error: null,
    updatedAt: new Date().toISOString(),
    lastSharedAt: new Date().toISOString(),
    refresh: refreshLocationMock,
  }
}

beforeEach(() => {
  pushMock.mockReset()
  activeRideQueryMock.mockReset()
  arrivalRouteQueryMock.mockReset()
  arrivalRouteQueryMock.mockReturnValue({ data: { route: arrivalRoute } })
  arriveMutateMock.mockReset()
  startMutateMock.mockReset()
  completeMutateAsyncMock.mockReset()
  locationMock.mockReset()
  refreshLocationMock.mockReset()
  rideMapPropsMock.mockReset()

  activeRideQueryMock.mockReturnValue({
    data: { ride: null },
    isLoading: false,
    isError: false,
    error: null,
  })
  completeMutateAsyncMock.mockResolvedValue(completionResult())
  locationMock.mockReturnValue(recentLocation())
})

describe("driver active ride page", () => {
  it("shows the empty state and a link back to driver home", () => {
    render(<DriverActiveRidePage />)

    expect(screen.getByText(/no active ride/i)).toBeVisible()
    expect(
      screen.getByRole("link", { name: /back to driver home/i })
    ).toHaveAttribute("href", "/driver")
  })
})

describe("ActiveDrive", () => {
  it("passes the persisted ride route to the map", () => {
    render(<ActiveDrive ride={ride()} />)

    expect(rideMapPropsMock).toHaveBeenCalledWith(
      expect.objectContaining({ route })
    )
  })

  it("passes the driver-to-pickup route to the map while heading to pickup", () => {
    const activeRide = ride()
    render(<ActiveDrive ride={activeRide} />)

    expect(arrivalRouteQueryMock).toHaveBeenCalledWith(
      activeRide,
      recentLocation().coordinates
    )
    expect(rideMapPropsMock).toHaveBeenCalledWith(
      expect.objectContaining({ arrivalRoute })
    )
  })

  it("does not show an arrival route after the driver has arrived", () => {
    render(
      <ActiveDrive ride={ride({ arrivedAt: "2026-11-05T09:58:00.000Z" })} />
    )

    expect(rideMapPropsMock).toHaveBeenCalledWith(
      expect.objectContaining({ arrivalRoute: null })
    )
  })

  it("shows pickup actions for an accepted ride without arrival", () => {
    render(<ActiveDrive ride={ride()} />)

    expect(
      screen.getByRole("heading", { name: "Heading to pickup" })
    ).toBeVisible()
    expect(screen.getByRole("link", { name: /navigate/i })).toHaveAttribute(
      "href",
      "https://www.google.com/maps/dir/?api=1&origin=30.05,31.24&destination=30.0444,31.2357"
    )
    expect(
      screen.getByRole("button", { name: /mark as arrived/i })
    ).toBeVisible()
    expect(
      screen.queryByRole("button", { name: /start ride/i })
    ).not.toBeInTheDocument()
  })

  it("shows arrival and makes start the primary action after arriving", () => {
    render(
      <ActiveDrive ride={ride({ arrivedAt: "2026-11-05T09:58:00.000Z" })} />
    )

    expect(screen.getByRole("heading", { name: "At pickup" })).toBeVisible()
    expect(screen.getByRole("button", { name: /start ride/i })).toBeVisible()
    expect(
      screen.queryByRole("button", { name: /mark as arrived/i })
    ).not.toBeInTheDocument()
  })

  it("marks the ride as arrived", async () => {
    const user = userEvent.setup()
    render(<ActiveDrive ride={ride()} />)

    await user.click(screen.getByRole("button", { name: /mark as arrived/i }))

    expect(arriveMutateMock).toHaveBeenCalledWith("ride-1")
  })

  it("starts the ride only after arrival", async () => {
    const user = userEvent.setup()
    render(
      <ActiveDrive ride={ride({ arrivedAt: "2026-11-05T09:58:00.000Z" })} />
    )

    await user.click(screen.getByRole("button", { name: /start ride/i }))

    expect(startMutateMock).toHaveBeenCalledWith("ride-1")
  })

  it("shows completion for an in-progress ride", () => {
    render(
      <ActiveDrive
        ride={ride({
          status: "IN_PROGRESS",
          arrivedAt: "2026-11-05T09:58:00.000Z",
          startedAt: "2026-11-05T10:00:00.000Z",
        })}
      />
    )

    expect(screen.getByRole("heading", { name: "On the way" })).toBeVisible()
    expect(screen.getByRole("button", { name: /complete ride/i })).toBeVisible()
  })

  it("prefills completion distance and elapsed minutes", async () => {
    const user = userEvent.setup()
    render(
      <ActiveDrive
        ride={ride({
          status: "IN_PROGRESS",
          arrivedAt: "2026-11-05T09:58:00.000Z",
          startedAt: new Date(Date.now() - 150_000).toISOString(),
        })}
      />
    )

    await user.click(screen.getByRole("button", { name: /complete ride/i }))

    const dialog = screen.getByRole("dialog")
    expect(within(dialog).getByLabelText(/distance/i)).toHaveValue("5.25")
    expect(within(dialog).getByLabelText(/duration/i)).toHaveValue("3")
  })

  it("submits the edited completion values", async () => {
    const user = userEvent.setup()
    render(
      <ActiveDrive
        ride={ride({
          status: "IN_PROGRESS",
          arrivedAt: "2026-11-05T09:58:00.000Z",
          startedAt: "2026-11-05T10:00:00.000Z",
        })}
      />
    )

    await user.click(screen.getByRole("button", { name: /complete ride/i }))
    const dialog = screen.getByRole("dialog")
    const distance = within(dialog).getByLabelText(/distance/i)
    const duration = within(dialog).getByLabelText(/duration/i)

    await user.clear(distance)
    await user.type(distance, "7.50")
    await user.clear(duration)
    await user.type(duration, "12")
    await user.click(
      within(dialog).getByRole("button", { name: /complete ride/i })
    )

    await waitFor(() =>
      expect(completeMutateAsyncMock).toHaveBeenCalledWith({
        rideId: "ride-1",
        input: { actualDistance: "7.50", actualDuration: 12 },
      })
    )
  })

  it("renders the completion receipt and returns to driver home", async () => {
    const user = userEvent.setup()
    render(
      <ActiveDrive
        ride={ride({
          status: "IN_PROGRESS",
          arrivedAt: "2026-11-05T09:58:00.000Z",
          startedAt: "2026-11-05T10:00:00.000Z",
        })}
      />
    )

    await user.click(screen.getByRole("button", { name: /complete ride/i }))
    const dialog = screen.getByRole("dialog")
    await user.click(
      within(dialog).getByRole("button", { name: /complete ride/i })
    )

    expect(await screen.findByText(/ride complete/i)).toBeVisible()
    expect(screen.getByText(/final fare/i)).toBeVisible()
    expect(screen.getByText(/commission/i)).toBeVisible()
    expect(screen.getByText(/your earnings/i)).toBeVisible()
    expect(screen.getByText("SUCCEEDED")).toBeVisible()
    expect(screen.getByText(/EGP 120\.00/)).toBeVisible()
    expect(screen.getByText(/EGP 24\.00/)).toBeVisible()
    expect(screen.getByText(/EGP 96\.00/)).toBeVisible()

    await user.click(
      screen.getByRole("button", { name: /back to driver home/i })
    )

    expect(pushMock).toHaveBeenCalledWith("/driver")
  })

  it("reports a location error without blocking start or completion", async () => {
    const user = userEvent.setup()
    locationMock.mockReturnValue({
      coordinates: null,
      status: "denied",
      error: "Location permission denied",
      updatedAt: null,
      lastSharedAt: null,
      refresh: refreshLocationMock,
    })

    const { rerender } = render(
      <ActiveDrive ride={ride({ arrivedAt: "2026-11-05T09:58:00.000Z" })} />
    )

    expect(
      screen.getByText(/rider can't see your live location/i)
    ).toBeVisible()
    expect(screen.getByRole("button", { name: /start ride/i })).toBeEnabled()

    await user.click(screen.getByRole("button", { name: /retry location/i }))
    expect(refreshLocationMock).toHaveBeenCalled()

    rerender(
      <ActiveDrive
        ride={ride({
          status: "IN_PROGRESS",
          arrivedAt: "2026-11-05T09:58:00.000Z",
          startedAt: "2026-11-05T10:00:00.000Z",
        })}
      />
    )

    expect(screen.getByRole("button", { name: /complete ride/i })).toBeEnabled()
  })
})
