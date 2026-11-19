import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  useCreatePaymentIntent,
  usePaymentStatus,
  usePendingPayment,
} from "@/hooks/use-payments"
import { paymentKeys } from "@/lib/payment-types"
import type { CreatePaymentResponse } from "@/lib/payment-types"
import type { Ride, RidePayment } from "@/lib/ride-types"
import { PendingPaymentCard } from "./pending-payment-card"

const mocks = vi.hoisted(() => ({
  confirmPayment: vi.fn(),
  createIntent: vi.fn(),
  elementsProps: vi.fn(),
  invalidateQueries: vi.fn(),
  loadStripe: vi.fn(),
}))

vi.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mocks.invalidateQueries }),
}))

vi.mock("@/hooks/use-payments", () => ({
  usePendingPayment: vi.fn(),
  useCreatePaymentIntent: vi.fn(() => ({
    mutateAsync: mocks.createIntent,
    isPending: false,
  })),
  usePaymentStatus: vi.fn(() => ({ data: undefined, isFetching: false })),
}))

vi.mock("@stripe/stripe-js", () => ({
  loadStripe: (publishableKey: string) => {
    mocks.loadStripe(publishableKey)
    return Promise.resolve({ id: "stripe" })
  },
}))

vi.mock("@stripe/react-stripe-js", () => ({
  Elements: ({
    children,
    options,
  }: {
    children: React.ReactNode
    options: { clientSecret: string }
  }) => {
    mocks.elementsProps(options)
    return <div data-testid="elements">{children}</div>
  },
  PaymentElement: () => <div data-testid="payment-element" />,
  useStripe: () => ({ confirmPayment: mocks.confirmPayment }),
  useElements: () => ({}),
}))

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

function ride(): Ride {
  return {
    id: "ride-1",
    riderId: "rider-1",
    driverId: "driver-1",
    status: "COMPLETED",
    pickup: { latitude: 30, longitude: 31, address: "Pickup address" },
    dropoff: { latitude: 30.1, longitude: 31.1, address: "Dropoff address" },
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
    payment: null,
    createdAt: "2026-11-18T10:00:00.000Z",
    updatedAt: "2026-11-18T10:20:00.000Z",
  }
}

function intent(): CreatePaymentResponse {
  return {
    paymentId: "payment-1",
    rideId: "ride-1",
    attempt: 1,
    amount: "120.00",
    currency: "EGP",
    status: "PENDING",
    clientSecret: "pi_1_secret",
    publishableKey: "pk_test_123",
  }
}

function setPayment(next: RidePayment): void {
  vi.mocked(usePendingPayment).mockReturnValue({
    data: { payment: next, ride: ride() },
    isLoading: false,
  } as never)
}

beforeEach(() => {
  vi.clearAllMocks()
  setPayment(payment())
  vi.mocked(usePaymentStatus).mockReturnValue({
    data: undefined,
    isFetching: false,
  } as never)
  vi.mocked(useCreatePaymentIntent).mockReturnValue({
    mutateAsync: mocks.createIntent,
    isPending: false,
  } as never)
  mocks.createIntent.mockResolvedValue(intent())
  mocks.confirmPayment.mockResolvedValue({ paymentIntent: { status: "succeeded" } })
})

describe("PendingPaymentCard", () => {
  it("does not render for cash payments", () => {
    setPayment(payment({ method: "CASH", status: "SUCCEEDED" }))

    const { container } = render(<PendingPaymentCard />)

    expect(container).toBeEmptyDOMElement()
  })

  it("uses explicit payment and ride props instead of the pending query", () => {
    const otherPayment = payment({
      id: "payment-2",
      rideId: "ride-2",
      amount: "80.00",
    })
    const otherRide = {
      ...ride(),
      id: "ride-2",
      dropoff: { ...ride().dropoff, address: "Other address" },
    }

    render(<PendingPaymentCard payment={otherPayment} ride={otherRide} />)

    expect(screen.getByText(/Other address/)).toBeVisible()
    expect(screen.getByText("EGP 80.00")).toBeVisible()
  })

  it("creates an intent and mounts Payment Element when Pay is clicked", async () => {
    const user = userEvent.setup()
    render(<PendingPaymentCard />)

    await user.click(screen.getByRole("button", { name: "Pay EGP 120.00" }))

    expect(mocks.createIntent).toHaveBeenCalledWith("ride-1")
    expect(mocks.loadStripe).toHaveBeenCalledWith("pk_test_123")
    expect(mocks.elementsProps).toHaveBeenCalledWith({
      clientSecret: "pi_1_secret",
    })
    expect(screen.getByTestId("payment-element")).toBeVisible()
  })

  it("shows confirmation errors and retries a failed attempt", async () => {
    const user = userEvent.setup()
    setPayment(payment({ status: "FAILED", failureReason: "card_declined" }))
    mocks.confirmPayment.mockResolvedValue({
      error: { message: "Your card was declined." },
    })

    render(<PendingPaymentCard />)
    await user.click(screen.getByRole("button", { name: "Try again" }))

    expect(mocks.createIntent).toHaveBeenCalledWith("ride-1")

    await user.click(screen.getByRole("button", { name: "Confirm payment" }))

    expect(screen.getByText("Your card was declined.")).toBeVisible()
  })

  it("invalidates payment queries after confirmation without marking success locally", async () => {
    const user = userEvent.setup()
    render(<PendingPaymentCard />)

    await user.click(screen.getByRole("button", { name: "Pay EGP 120.00" }))
    await user.click(screen.getByRole("button", { name: "Confirm payment" }))

    expect(mocks.confirmPayment).toHaveBeenCalledWith(
      expect.objectContaining({
        redirect: "if_required",
        confirmParams: {
          return_url: "http://localhost:3000/?payment=return",
        },
      })
    )
    expect(mocks.invalidateQueries).toHaveBeenCalledWith({
      queryKey: paymentKeys.all,
    })
    expect(screen.getByText("Status: PENDING")).toBeVisible()
    expect(screen.queryByText("Status: SUCCEEDED")).not.toBeInTheDocument()
  })
})
