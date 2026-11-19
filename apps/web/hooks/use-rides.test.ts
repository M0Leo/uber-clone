import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  invalidateQueries: vi.fn(),
  rateRide: vi.fn(),
  useAuthStore: vi.fn(),
  useMutation: vi.fn(),
}))

vi.mock("@tanstack/react-query", () => ({
  keepPreviousData: vi.fn(),
  useQuery: vi.fn(),
  useMutation: mocks.useMutation,
  useQueryClient: vi.fn(() => ({ invalidateQueries: mocks.invalidateQueries })),
}))

vi.mock("@/stores/auth-store", () => ({
  useAuthStore: mocks.useAuthStore,
}))

vi.mock("@/lib/rides-api", () => ({
  ridesApi: {
    rateRide: mocks.rateRide,
  },
}))

vi.mock("./use-driver-profile", () => ({
  driverKeys: { all: ["drivers"] },
}))

import { useRateRide } from "./use-rides"

describe("useRateRide", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.useAuthStore.mockReturnValue("token-1")
    mocks.rateRide.mockResolvedValue({ rating: "4" })
  })

  it("submits the rating and refreshes ride data", async () => {
    let onSuccess: (() => void) | null = null
    mocks.useMutation.mockImplementation((options) => {
      onSuccess = options.onSuccess
      return { mutateAsync: options.mutationFn }
    })

    const result = useRateRide() as unknown as {
      mutateAsync: (input: { rideId: string; rating: number }) => Promise<unknown>
    }
    await result.mutateAsync({ rideId: "ride-1", rating: 4 })

    expect(mocks.rateRide).toHaveBeenCalledWith("ride-1", 4, "token-1")
    const captured = onSuccess as unknown as (() => void) | null
    captured?.()
    expect(mocks.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ["rides"],
    })
  })
})
