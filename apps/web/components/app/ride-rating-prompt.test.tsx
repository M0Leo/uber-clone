import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  activeRide: vi.fn(),
  mutateAsync: vi.fn(),
}))

vi.mock("@/hooks/use-rides", () => ({
  useActiveRide: () => ({ data: mocks.activeRide() }),
  useRateRide: () => ({
    mutateAsync: mocks.mutateAsync,
    isPending: false,
  }),
}))

import { RideRatingPrompt } from "./ride-rating-prompt"

function completedRide(overrides: Record<string, unknown> = {}) {
  return {
    id: "ride-1",
    status: "COMPLETED",
    rating: null,
    driver: { id: "driver-1", fullName: "Amina Ali" },
    ...overrides,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  window.sessionStorage.clear()
  mocks.activeRide.mockReturnValue({ ride: completedRide() })
  mocks.mutateAsync.mockResolvedValue({ rating: "4" })
})

describe("RideRatingPrompt", () => {
  it("opens for a just-completed unrated ride without a comment box", () => {
    render(<RideRatingPrompt />)

    expect(screen.getByRole("dialog")).toBeTruthy()
    expect(screen.getByText(/Amina Ali/)).toBeTruthy()
    expect(screen.queryByRole("textbox")).toBeNull()
  })

  it("opens while the automatic charge is still pending", () => {
    mocks.activeRide.mockReturnValue({
      ride: completedRide({ payment: { status: "PENDING" } }),
    })
    render(<RideRatingPrompt />)

    expect(screen.getByRole("dialog")).toBeTruthy()
  })

  it("does not open for a ride that is already rated", () => {
    mocks.activeRide.mockReturnValue({ ride: completedRide({ rating: 4 }) })
    render(<RideRatingPrompt />)

    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("ignores only the current ride", async () => {
    const user = userEvent.setup()
    const { rerender } = render(<RideRatingPrompt />)

    await user.click(screen.getByRole("button", { name: /ignore/i }))

    expect(screen.queryByRole("dialog")).toBeNull()

    mocks.activeRide.mockReturnValue({
      ride: completedRide({ id: "ride-2" }),
    })
    rerender(<RideRatingPrompt />)

    expect(screen.getByRole("dialog")).toBeTruthy()
  })

  it("submits a star rating and closes", async () => {
    const user = userEvent.setup()
    render(<RideRatingPrompt />)

    await user.click(screen.getByRole("radio", { name: /4 stars/i }))
    await user.click(screen.getByRole("button", { name: /submit rating/i }))

    await waitFor(() => {
      expect(mocks.mutateAsync).toHaveBeenCalledWith({
        rideId: "ride-1",
        rating: 4,
      })
    })
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull()
    })
  })

  it("keeps the modal open and shows a failed submission", async () => {
    const user = userEvent.setup()
    mocks.mutateAsync.mockRejectedValue(new Error("Rating failed"))
    render(<RideRatingPrompt />)

    await user.click(screen.getByRole("radio", { name: /3 stars/i }))
    await user.click(screen.getByRole("button", { name: /submit rating/i }))

    expect(await screen.findByRole("alert")).toBeTruthy()
    expect(screen.getByText("Rating failed")).toBeTruthy()
    expect(screen.getByRole("dialog")).toBeTruthy()
  })
})
