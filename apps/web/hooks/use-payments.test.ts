import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  useQuery: vi.fn(),
  useMutation: vi.fn(),
  invalidateQueries: vi.fn(),
  verifySetupIntent: vi.fn(),
}))

vi.mock("@tanstack/react-query", () => ({
  useQuery: mocks.useQuery,
  useMutation: mocks.useMutation,
  useQueryClient: vi.fn(() => ({ invalidateQueries: mocks.invalidateQueries })),
}))

vi.mock("@/stores/auth-store", () => ({
  useAuthStore: () => "token-1",
}))

vi.mock("@/lib/payments-api", () => ({
  paymentsApi: {
    verifySetupIntent: mocks.verifySetupIntent,
  },
}))

import { useSavedCard, useVerifySetupIntent } from "./use-payments"

describe("useSavedCard", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.useQuery.mockImplementation((options) => options)
  })

  it("polls until the setup webhook records a saved card", () => {
    const options = useSavedCard() as unknown as {
      refetchInterval: (query: {
        state: { data: { card: unknown } | undefined }
      }) => number | false
    }

    expect(
      options.refetchInterval({ state: { data: { card: null } } })
    ).toBe(1500)
    expect(
      options.refetchInterval({
        state: { data: { card: { brand: "visa", last4: "4242" } } },
      })
    ).toBe(false)
  })
})

describe("useVerifySetupIntent", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.verifySetupIntent.mockResolvedValue({
      card: { brand: "visa", last4: "4242" },
    })
  })

  it("verifies the SetupIntent and refreshes the saved card", async () => {
    let mutationOptions: {
      mutationFn: (setupIntentId: string) => Promise<unknown>
      onSuccess: () => void
    } | null = null
    mocks.useMutation.mockImplementation((options) => {
      mutationOptions = options
      return { mutateAsync: options.mutationFn }
    })

    const result = useVerifySetupIntent() as unknown as {
      mutateAsync: (setupIntentId: string) => Promise<unknown>
    }
    await result.mutateAsync("seti_1")

    expect(mocks.verifySetupIntent).toHaveBeenCalledWith("seti_1", "token-1")
    const captured = mutationOptions as unknown as {
      onSuccess: () => void
    } | null
    captured?.onSuccess()
    expect(mocks.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ["payments", "card"],
    })
  })
})
