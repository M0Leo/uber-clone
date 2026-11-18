import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  createAccount: vi.fn(),
}))

vi.mock("@/hooks/use-payouts", () => ({
  usePayoutStatus: vi.fn(),
  useCreatePayoutAccount: vi.fn(() => ({
    mutateAsync: mocks.createAccount,
    isPending: false,
  })),
}))

import { usePayoutStatus } from "@/hooks/use-payouts"
import { PayoutSetupCard } from "./payout-setup-card"

beforeEach(() => {
  vi.clearAllMocks()
  mocks.createAccount.mockResolvedValue({
    url: "https://connect.stripe.com/setup",
  })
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

describe("PayoutSetupCard", () => {
  it("offers Stripe onboarding when payouts are not ready", async () => {
    const user = userEvent.setup()
    render(<PayoutSetupCard />)

    expect(screen.getByText("Set up payouts")).toBeVisible()
    expect(
      screen.getByText("Stripe securely collects your bank details.")
    ).toBeVisible()

    await user.click(screen.getByRole("button", { name: "Set up payouts" }))

    expect(mocks.createAccount).toHaveBeenCalledOnce()
  })

  it("shows verified status when Stripe payouts are ready", () => {
    vi.mocked(usePayoutStatus).mockReturnValue({
      data: {
        accountId: "acct_1",
        onboarded: true,
        chargesEnabled: true,
        payoutsEnabled: true,
        detailsSubmitted: true,
      },
      isLoading: false,
      isError: false,
    } as never)

    render(<PayoutSetupCard />)

    expect(screen.getByText("Payouts ready")).toBeVisible()
    expect(screen.getByText("Verified by Stripe")).toBeVisible()
    expect(
      screen.queryByRole("button", { name: "Set up payouts" })
    ).not.toBeInTheDocument()
  })
})
