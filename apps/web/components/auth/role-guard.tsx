"use client"

import { useEffect, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import type { UserRole } from "@/lib/auth-types"
import { useAuthStore } from "@/stores/auth-store"
import { AuthLoading } from "./auth-loading"

export function RoleGuard({
  role,
  redirectTo,
  children,
}: {
  role: UserRole
  redirectTo: string
  children: ReactNode
}) {
  const status = useAuthStore((state) => state.status)
  const user = useAuthStore((state) => state.user)
  const router = useRouter()
  const wrongRole = status === "authenticated" && user !== null && user.role !== role

  useEffect(() => {
    if (wrongRole) {
      router.replace(redirectTo)
    }
  }, [redirectTo, router, wrongRole])

  if (status === "authenticated" && user?.role === role) {
    return <>{children}</>
  }

  return <AuthLoading />
}
