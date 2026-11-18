import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  useQuery: vi.fn(),
}))

vi.mock("@tanstack/react-query", () => ({
  useQuery: mocks.useQuery,
  useMutation: vi.fn(),
  useQueryClient: vi.fn(() => ({ invalidateQueries: vi.fn() })),
}))

vi.mock("@/stores/auth-store", () => ({
  useAuthStore: () => "token-1",
}))

import { useSavedCard } from "./use-payments"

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
