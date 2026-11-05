import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { DriverStatusCard } from "./driver-status-card"

function renderCard(
  availability: Parameters<typeof DriverStatusCard>[0]["availability"],
  overrides: Partial<Parameters<typeof DriverStatusCard>[0]> = {}
) {
  return render(
    <DriverStatusCard
      availability={availability}
      onToggle={vi.fn()}
      onRetryLocation={vi.fn()}
      {...overrides}
    />
  )
}

describe("DriverStatusCard", () => {
  it("blocks a missing vehicle and links to the profile", () => {
    renderCard("vehicle-missing")

    expect(screen.getByRole("button", { name: /go online/i })).toBeDisabled()
    expect(screen.getByText(/need an approved vehicle/i)).toBeVisible()
    expect(
      screen.getByRole("link", { name: /review vehicle profile/i })
    ).toHaveAttribute("href", "/driver/profile")
  })

  it("explains that a pending vehicle needs approval", () => {
    renderCard("vehicle-pending")

    expect(screen.getByRole("button", { name: /go online/i })).toBeDisabled()
    expect(screen.getByText(/waiting for approval/i)).toBeVisible()
    expect(
      screen.getByRole("link", { name: /review vehicle profile/i })
    ).toHaveAttribute("href", "/driver/profile")
  })

  it("explains a denied location permission and offers a retry", async () => {
    const user = userEvent.setup()
    const onRetryLocation = vi.fn()
    renderCard("location-denied", { onRetryLocation })

    expect(screen.getByRole("button", { name: /go online/i })).toBeDisabled()
    expect(screen.getByText(/location permission is required/i)).toBeVisible()

    await user.click(screen.getByRole("button", { name: /try again/i }))
    expect(onRetryLocation).toHaveBeenCalled()
  })

  it("offers going online while offline", async () => {
    const user = userEvent.setup()
    const onToggle = vi.fn()
    renderCard("offline", { onToggle })

    const toggle = screen.getByRole("button", { name: /go online/i })
    expect(toggle).toBeEnabled()

    await user.click(toggle)
    expect(onToggle).toHaveBeenCalled()
  })

  it("shows the online waiting state", () => {
    renderCard("online")

    expect(screen.getByText("You're online")).toBeVisible()
    expect(screen.getByText("Waiting for nearby requests")).toBeVisible()
    expect(screen.getByRole("button", { name: /go offline/i })).toBeEnabled()
  })

  it("shows an active ride and blocks going offline", () => {
    renderCard("on-ride")

    expect(screen.getByText("On a ride")).toBeVisible()
    expect(
      screen.getByRole("link", { name: /open active ride/i })
    ).toHaveAttribute("href", "/driver/ride")
    expect(screen.getByRole("button", { name: /go offline/i })).toBeDisabled()
  })
})
