import type { UserRole } from "./auth-types"

export function isNavItemActive(
  role: UserRole,
  pathname: string,
  href: string,
): boolean {
  if (role === "DRIVER") {
    if (href === "/driver") {
      return pathname === "/driver" || pathname === "/driver/ride"
    }

    return pathname === href
  }

  if (href === "/") {
    return pathname === "/" || pathname === "/rides" || pathname.startsWith("/rides/")
  }

  return pathname === href
}
