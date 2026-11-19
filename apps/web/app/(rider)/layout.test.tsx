import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

vi.mock("@/components/auth/auth-guard", () => ({
  AuthGuard: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))

vi.mock("@/components/auth/role-guard", () => ({
  RoleGuard: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))

vi.mock("@/components/app/app-header", () => ({
  AppHeader: () => <header>Header</header>,
}))

vi.mock("@/components/app/ride-rating-prompt", () => ({
  RideRatingPrompt: () => <div data-testid="rating-prompt" />,
}))

import RiderLayout from "./layout"

describe("RiderLayout", () => {
  it("mounts the rating prompt inside the rider area", () => {
    render(
      <RiderLayout>
        <main>Page content</main>
      </RiderLayout>
    )

    expect(screen.getByTestId("rating-prompt")).toBeTruthy()
    expect(screen.getByText("Page content")).toBeTruthy()
  })
})
