import { renderHook } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { payoutKeys } from "@/lib/payment-types"

const mocks = vi.hoisted(() => ({
  createPayoutAccount: vi.fn(),
  invalidateQueries: vi.fn(),
  mutationOptions: vi.fn(),
  payoutStatus: vi.fn(),
  queryOptions: vi.fn(),
}))

vi.mock("@tanstack/react-query", () => ({
  useMutation: (options: unknown) => {
    mocks.mutationOptions(options)
    return { mutateAsync: vi.fn() }
  },
  useQuery: (options: unknown) => {
    mocks.queryOptions(options)
    return { data: undefined, isLoading: false, isError: false }
  },
  useQueryClient: () => ({ invalidateQueries: mocks.invalidateQueries }),
}))

vi.mock("@/stores/auth-store", () => ({
  useAuthStore: (selector: (state: unknown) => unknown) =>
    selector({ accessToken: "token-1" }),
}))

vi.mock("@/lib/payments-api", () => ({
  paymentsApi: {
    createPayoutAccount: mocks.createPayoutAccount,
    payoutStatus: mocks.payoutStatus,
  },
}))

import { useCreatePayoutAccount, usePayoutStatus } from "./use-payouts"

beforeEach(() => {
  vi.clearAllMocks()
  mocks.payoutStatus.mockResolvedValue({
    accountId: null,
    onboarded: false,
    chargesEnabled: false,
    payoutsEnabled: false,
    detailsSubmitted: false,
  })
  mocks.createPayoutAccount.mockResolvedValue({
    url: "https://connect.stripe.com/setup",
  })
})

describe("usePayouts", () => {
  it("loads payout status with the driver token", async () => {
    renderHook(() => usePayoutStatus())

    const options = mocks.queryOptions.mock.calls[0][0] as {
      queryKey: unknown
      queryFn: () => Promise<unknown>
    }
    expect(options.queryKey).toEqual(payoutKeys.status())

    await options.queryFn()

    expect(mocks.payoutStatus).toHaveBeenCalledWith("token-1")
  })

  it("creates an onboarding account and invalidates payout status", async () => {
    renderHook(() => useCreatePayoutAccount())

    const options = mocks.mutationOptions.mock.calls[0][0] as {
      mutationFn: () => Promise<unknown>
      onSuccess: () => void
    }

    await expect(options.mutationFn()).resolves.toEqual({
      url: "https://connect.stripe.com/setup",
    })
    expect(mocks.createPayoutAccount).toHaveBeenCalledWith("token-1")

    options.onSuccess()
    expect(mocks.invalidateQueries).toHaveBeenCalledWith({
      queryKey: payoutKeys.all,
    })
  })
})
