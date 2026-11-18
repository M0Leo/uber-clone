import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/stores/auth-store", () => ({
  useAuthStore: (selector: (state: unknown) => unknown) =>
    selector({
      user: {
        id: "rider-1",
        fullName: "Mona Hassan",
        email: "mona@example.com",
        phone: "+20 100 000 0000",
        role: "RIDER",
        createdAt: "2026-01-01T00:00:00.000Z",
      },
    }),
}))

vi.mock("@/components/app/logout-button", () => ({
  LogoutButton: () => null,
}))

vi.mock("@/hooks/use-payments", () => ({
  usePendingPayment: vi.fn(),
}))

import { usePendingPayment } from "@/hooks/use-payments"
import ProfilePage from "@/app/(rider)/profile/page"

beforeEach(() => {
  vi.mocked(usePendingPayment).mockReturnValue({
    data: {
      payment: {
        id: "payment-1",
        status: "PENDING",
        method: "STRIPE",
        amount: "120.00",
        currency: "EGP",
      },
      ride: { id: "ride-1", status: "COMPLETED" },
    },
    isLoading: false,
  } as never)
})

describe("rider profile payment guidance", () => {
  it("links to the outstanding payment and explains secure card entry", () => {
    render(<ProfilePage />)

    expect(
      screen.getByRole("link", { name: /Complete outstanding payment/ })
    ).toHaveAttribute("href", "/")
    expect(
      screen.getByText("Card details are entered in Stripe's secure form.")
    ).toBeVisible()
  })
})
