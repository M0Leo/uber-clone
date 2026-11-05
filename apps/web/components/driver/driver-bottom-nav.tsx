"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { CarFront, UserRound } from "lucide-react"
import { isNavItemActive } from "@/lib/navigation"
import { cn } from "@/lib/utils"

const navigation = [
  { href: "/driver", label: "Drive", icon: CarFront },
  { href: "/driver/profile", label: "Profile", icon: UserRound },
]

export function DriverBottomNav() {
  const pathname = usePathname()

  return (
    <nav
      aria-label="Driver navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border/70 bg-background/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden"
    >
      <div className="mx-auto flex h-16 max-w-md items-stretch justify-around px-3">
        {navigation.map((item) => {
          const isActive = isNavItemActive("DRIVER", pathname, item.href)
          const Icon = item.icon

          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "flex min-w-24 flex-col items-center justify-center gap-1 rounded-xl px-3 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                isActive && "text-foreground",
              )}
            >
              <Icon
                aria-hidden="true"
                className={cn("size-5", isActive && "text-signal")}
              />
              {item.label}
            </Link>
          )
        })}
      </div>
    </nav>
  )
}
