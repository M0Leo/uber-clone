"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"

import { Logo } from "@/components/brand/logo"
import type { UserRole } from "@/lib/auth-types"
import { isNavItemActive } from "@/lib/navigation"
import { cn } from "@/lib/utils"
import { useAuthStore } from "@/stores/auth-store"
import { LogoutButton } from "./logout-button"
import { ThemeToggle } from "./theme-toggle"

const riderNavigation = [
  { href: "/", label: "Home" },
  { href: "/history", label: "History" },
  { href: "/profile", label: "Profile" },
]

const driverNavigation = [
  { href: "/driver", label: "Drive" },
  { href: "/driver/earnings", label: "Earnings" },
  { href: "/driver/history", label: "History" },
  { href: "/driver/profile", label: "Profile" },
]

export function AppHeader() {
  const pathname = usePathname()
  const user = useAuthStore((state) => state.user)
  const role: UserRole = user?.role ?? "RIDER"
  const isDriver = role === "DRIVER"
  const navigation = isDriver ? driverNavigation : riderNavigation
  const logoHref = isDriver ? "/driver" : "/"

  return (
    <header className="sticky top-0 z-20 border-b border-border/70 bg-background/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-5 sm:px-8">
        <Link
          href={logoHref}
          aria-label="Relay home"
          className="rounded-xl focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
        >
          <Logo />
        </Link>

        <nav
          aria-label="Main navigation"
          className={cn(
            "items-center gap-1 text-sm font-medium text-muted-foreground",
            isDriver ? "hidden md:flex" : "flex"
          )}
        >
          {navigation.map((item) => {
            const isActive = isNavItemActive(role, pathname, item.href)

            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={cn(
                  "rounded-lg px-2.5 py-1.5 transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none",
                  isActive && "bg-muted text-foreground"
                )}
              >
                {item.label}
              </Link>
            )
          })}
        </nav>

        <div className="flex items-center gap-2">
          <ThemeToggle />
          <LogoutButton />
        </div>
      </div>
    </header>
  )
}
