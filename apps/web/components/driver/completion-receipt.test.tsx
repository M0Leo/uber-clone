import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/hooks/use-payouts", () => ({
  usePayoutStatus: vi.fn(),
}))

import { usePayoutStatus } from "@/hooks/use-payouts"
import { CompletionReceipt } from "./completion-receipt"

beforeEach(() => {
  vi.mocked(usePayoutStatus).mockReturnValue({
    data: {
      accountId: null,
      onboarded: false,
      chargesEnabled: false,
      payoutsEnabled: false,
      detailsSubmitted: false,
    },
    isLoading: false,
    isError: false,
  } as never)
})

describe("CompletionReceipt payout status", () => {
  it("reports payout setup without claiming a bank deposit", () => {
    render(
      <CompletionReceipt
        result={{
          ride: {
            id: "ride-1",
            currency: "EGP",
            finalFare: "120.00",
            actualDistance: "5.00",
            actualDuration: 15,
          } as never,
          payment: {
            id: "payment-1",
            amount: "120.00",
            currency: "EGP",
            commission: "24.00",
            driverEarnings: "96.00",
            method: "STRIPE",
            status: "SUCCEEDED",
          } as never,
        }}
        onDone={vi.fn()}
      />
    )

    expect(screen.getByText("Card payment received")).toBeVisible()
    expect(screen.getByText("Payout setup needed in Earnings")).toBeVisible()
    expect(screen.queryByText(/Paid to your bank/)).not.toBeInTheDocument()
  })
})
