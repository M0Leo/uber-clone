import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { Ride, RidePayment } from "@/lib/ride-types"

const mocks = vi.hoisted(() => ({
  history: vi.fn(),
  pending: vi.fn(),
}))

vi.mock("@/hooks/use-payments", () => ({
  usePendingPayment: () => mocks.pending(),
}))

vi.mock("@/hooks/use-rides", () => ({
  useRideHistory: () => mocks.history(),
}))

vi.mock("@/components/app/pending-payment-card", () => ({
  PendingPaymentCard: ({ payment }: { payment?: RidePayment }) => (
    <div data-testid="payment-card">{payment?.id ?? "default"}</div>
  ),
}))

import { OutstandingPaymentsCard } from "./outstanding-payments-card"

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
    method: "STRIPE",
    status: "PENDING",
    stripePaymentIntentId: null,
    failureReason: null,
    processedAt: null,
    createdAt: "2026-11-18T10:00:00.000Z",
    updatedAt: "2026-11-18T10:00:00.000Z",
    ...overrides,
  }
}

function ride(id: string, nextPayment: RidePayment | null): Ride {
  return {
    id,
    riderId: "rider-1",
    driverId: "driver-1",
    status: "COMPLETED",
    pickup: { latitude: 30, longitude: 31, address: `${id} pickup` },
    dropoff: { latitude: 30.1, longitude: 31.1, address: `${id} dropoff` },
    route: null,
    estimatedDistance: "5.00",
    estimatedDuration: 15,
    estimatedFare: "120.00",
    actualDistance: null,
    actualDuration: null,
    finalFare: "120.00",
    surgeMultiplier: "1.00",
    currency: "EGP",
    requestedAt: "2026-11-18T10:00:00.000Z",
    acceptedAt: null,
    arrivedAt: null,
    startedAt: null,
    completedAt: "2026-11-18T10:20:00.000Z",
    cancelledAt: null,
    cancellationReason: null,
    rating: null,
    feedback: null,
    rider: {} as Ride["rider"],
    driver: null,
    payment: nextPayment,
    createdAt: "2026-11-18T10:00:00.000Z",
    updatedAt: "2026-11-18T10:20:00.000Z",
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.pending.mockReturnValue({ data: { payment: null, ride: null } })
  mocks.history.mockReturnValue({ data: { data: [] } })
})

describe("OutstandingPaymentsCard", () => {
  it("renders nothing when there are no outstanding payments", () => {
    render(<OutstandingPaymentsCard />)

    expect(screen.queryByTestId("payment-card")).toBeNull()
  })

  it("renders a single outstanding payment through the existing card", () => {
    mocks.pending.mockReturnValue({
      data: { payment: payment(), ride: ride("ride-1", payment()) },
    })

    render(<OutstandingPaymentsCard />)

    expect(screen.getAllByTestId("payment-card")).toHaveLength(1)
    expect(screen.getByTestId("payment-card")).toHaveTextContent("payment-1")
  })

  it("renders one card per outstanding payment and deduplicates the latest", () => {
    mocks.pending.mockReturnValue({
      data: { payment: payment(), ride: ride("ride-1", payment()) },
    })
    mocks.history.mockReturnValue({
      data: {
        data: [
          ride("ride-1", payment()),
          ride("ride-2", payment({ id: "payment-2", rideId: "ride-2" })),
          ride("ride-3", payment({ id: "payment-3", status: "SUCCEEDED" })),
          ride("ride-4", payment({ id: "payment-4", method: "CASH" })),
        ],
      },
    })

    render(<OutstandingPaymentsCard />)

    const cards = screen.getAllByTestId("payment-card")
    expect(cards).toHaveLength(2)
    expect(cards[0]).toHaveTextContent("payment-1")
    expect(cards[1]).toHaveTextContent("payment-2")
    expect(screen.getByText("2 rides need attention")).toBeVisible()
  })
})
