import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"
import type { UserRole } from "@/lib/auth-types"
import { initialAuthState, useAuthStore } from "@/stores/auth-store"
import { DriverBottomNav } from "@/components/driver/driver-bottom-nav"
import { AppHeader } from "./app-header"

const { pathnameMock } = vi.hoisted(() => ({
  pathnameMock: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  usePathname: pathnameMock,
}))

vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "light", setTheme: vi.fn() }),
}))

function authenticate(role: UserRole) {
  useAuthStore.setState({
    accessToken: "access-token",
    user: {
      id: "user-1",
      fullName: "Mona Hassan",
      email: "mona@example.com",
      phone: "+201001234567",
      photoUrl: null,
      role,
      createdAt: "2026-10-31T10:15:00.000Z",
      updatedAt: "2026-10-31T10:15:00.000Z",
    },
    status: "authenticated",
  })
}

function renderWithQuery(ui: React.ReactNode) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })

  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>)
}

beforeEach(() => {
  useAuthStore.setState(initialAuthState)
  pathnameMock.mockReset()
})

describe("AppHeader", () => {
  it("keeps the rider navigation on mobile", () => {
    authenticate("RIDER")
    pathnameMock.mockReturnValue("/")

    renderWithQuery(<AppHeader />)

    expect(screen.getByRole("link", { name: "Home" })).toHaveAttribute(
      "href",
      "/"
    )
    expect(screen.getByRole("link", { name: "History" })).toHaveAttribute(
      "href",
      "/history"
    )
    expect(screen.getByRole("link", { name: "Profile" })).toHaveAttribute(
      "href",
      "/profile"
    )
    expect(screen.getByRole("link", { name: "Relay home" })).toHaveAttribute(
      "href",
      "/"
    )

    const nav = screen.getByRole("navigation", { name: "Main navigation" })
    expect(nav.className.split(/\s+/)).not.toContain("hidden")
  })

  it("marks rider history active without marking home active", () => {
    authenticate("RIDER")
    pathnameMock.mockReturnValue("/history")

    renderWithQuery(<AppHeader />)

    expect(screen.getByRole("link", { name: "History" })).toHaveAttribute(
      "aria-current",
      "page"
    )
    expect(screen.getByRole("link", { name: "Home" })).not.toHaveAttribute(
      "aria-current"
    )
  })

  it("shows the driver navigation with a desktop-only top nav", () => {
    authenticate("DRIVER")
    pathnameMock.mockReturnValue("/driver")

    renderWithQuery(<AppHeader />)

    expect(screen.getByRole("link", { name: "Drive" })).toHaveAttribute(
      "href",
      "/driver"
    )
    expect(screen.getByRole("link", { name: "Earnings" })).toHaveAttribute(
      "href",
      "/driver/earnings"
    )
    expect(screen.getByRole("link", { name: "History" })).toHaveAttribute(
      "href",
      "/driver/history"
    )
    expect(screen.getByRole("link", { name: "Profile" })).toHaveAttribute(
      "href",
      "/driver/profile"
    )
    expect(screen.getByRole("link", { name: "Relay home" })).toHaveAttribute(
      "href",
      "/driver"
    )

    const nav = screen.getByRole("navigation", { name: "Main navigation" })
    expect(nav.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["hidden", "md:flex"])
    )
  })

  it("marks only the exact driver profile route active", () => {
    authenticate("DRIVER")
    pathnameMock.mockReturnValue("/driver/profile")

    renderWithQuery(<AppHeader />)

    expect(screen.getByRole("link", { name: "Profile" })).toHaveAttribute(
      "aria-current",
      "page"
    )
    expect(screen.getByRole("link", { name: "Drive" })).not.toHaveAttribute(
      "aria-current"
    )
  })
})

describe("DriverBottomNav", () => {
  it("marks the exact active driver route", () => {
    pathnameMock.mockReturnValue("/driver/profile")

    render(<DriverBottomNav />)

    expect(screen.getByRole("link", { name: "Profile" })).toHaveAttribute(
      "aria-current",
      "page"
    )
    expect(screen.getByRole("link", { name: "Drive" })).not.toHaveAttribute(
      "aria-current"
    )
    expect(screen.getByRole("link", { name: "Earnings" })).toHaveAttribute(
      "href",
      "/driver/earnings"
    )
    expect(screen.getByRole("link", { name: "History" })).toHaveAttribute(
      "href",
      "/driver/history"
    )

    const nav = screen.getByRole("navigation", { name: "Driver navigation" })
    expect(nav.className.split(/\s+/)).toEqual(
      expect.arrayContaining(["fixed", "md:hidden"])
    )
  })
})
