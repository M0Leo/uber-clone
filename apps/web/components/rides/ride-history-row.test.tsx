import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"
import type { Ride, RidePayment } from "@/lib/ride-types"
import { RideHistoryRow } from "./ride-history-row"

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
    processedAt: "2026-11-08T14:30:00.000Z",
    createdAt: "2026-11-08T14:30:00.000Z",
    updatedAt: "2026-11-08T14:30:00.000Z",
    ...overrides,
  }
}

function ride(overrides: Partial<Ride> = {}): Ride {
  return {
    id: "ride-1",
    riderId: "rider-1",
    driverId: "driver-1",
    status: "COMPLETED",
    pickup: { latitude: 30, longitude: 31, address: "Pickup address" },
    dropoff: { latitude: 30.05, longitude: 31.05, address: "Dropoff address" },
    route: null,
    estimatedDistance: "8.40",
    estimatedDuration: 22,
    estimatedFare: "96.00",
    actualDistance: "8.50",
    actualDuration: 24,
    finalFare: "96.00",
    surgeMultiplier: "1.00",
    currency: "EGP",
    requestedAt: "2026-11-08T14:05:00.000Z",
    acceptedAt: "2026-11-08T14:06:00.000Z",
    arrivedAt: "2026-11-08T14:10:00.000Z",
    startedAt: "2026-11-08T14:12:00.000Z",
    completedAt: "2026-11-08T14:30:00.000Z",
    cancelledAt: null,
    cancellationReason: null,
    cancelledById: null,
    rating: null,
    feedback: null,
    rider: {
      id: "rider-1",
      fullName: "Rider One",
      email: "rider@example.com",
      phone: "+201001234567",
      photoUrl: null,
      role: "RIDER",
      createdAt: "2026-11-01T00:00:00.000Z",
      updatedAt: "2026-11-01T00:00:00.000Z",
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
    payment: payment(),
    createdAt: "2026-11-08T14:05:00.000Z",
    updatedAt: "2026-11-08T14:30:00.000Z",
    ...overrides,
  }
}

describe("RideHistoryRow", () => {
  it("renders a completed rider trip with route, driver, and fare", () => {
    render(<RideHistoryRow role="RIDER" ride={ride()} />)

    expect(screen.getByText("Completed")).toBeVisible()
    expect(screen.getByText("Pickup address")).toBeVisible()
    expect(screen.getByText("Dropoff address")).toBeVisible()
    expect(screen.getByText("Mona Hassan")).toBeVisible()
    expect(screen.getByText("EGP 96.00")).toBeVisible()
  })

  it("shows the rider's rating for a completed trip", () => {
    render(<RideHistoryRow role="RIDER" ride={ride({ rating: 4 })} />)

    expect(screen.getByText("Rated 4/5")).toBeVisible()
  })

  it("does not show a fare for a cancelled rider trip", () => {
    render(
      <RideHistoryRow
        role="RIDER"
        ride={ride({
          status: "CANCELLED",
          payment: null,
          finalFare: null,
          cancelledAt: "2026-11-08T14:08:00.000Z",
        })}
      />
    )

    expect(screen.getByText("Cancelled")).toBeVisible()
    expect(screen.queryByText("EGP 96.00")).not.toBeInTheDocument()
  })

  it("renders a completed driver trip with fare, net earnings, and payment status", () => {
    render(
      <RideHistoryRow
        role="DRIVER"
        ride={ride({
          payment: payment({
            amount: "120.00",
            commission: "24.00",
            driverEarnings: "96.00",
            status: "SUCCEEDED",
          }),
        })}
      />
    )

    expect(screen.getByText("Rider One")).toBeVisible()
    expect(screen.getByText(/Fare.*EGP 120\.00/)).toBeVisible()
    expect(screen.getByText("EGP 96.00")).toBeVisible()
    expect(screen.getByText("Paid")).toBeVisible()
  })

  it("renders an em dash when a driver trip has no payment", () => {
    render(
      <RideHistoryRow
        role="DRIVER"
        ride={ride({ status: "CANCELLED", payment: null, finalFare: null })}
      />
    )

    expect(screen.getByText("—")).toBeVisible()
  })
})
