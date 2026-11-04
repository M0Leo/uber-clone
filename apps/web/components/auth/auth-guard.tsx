"use client"

import { useEffect, type ReactNode } from "react"
import { useRouter } from "next/navigation"
import { useAuthStore } from "@/stores/auth-store"
import { AuthLoading } from "./auth-loading"

export function AuthGuard({ children }: { children: ReactNode }) {
  const status = useAuthStore((state) => state.status)
  const router = useRouter()

  useEffect(() => {
    if (status === "unauthenticated") {
      router.replace("/login")
    }
  }, [router, status])

  if (status === "authenticated") {
    return <>{children}</>
  }

  return <AuthLoading />
}

export function GuestOnly({ children }: { children: ReactNode }) {
  const status = useAuthStore((state) => state.status)
  const router = useRouter()

  useEffect(() => {
    if (status === "authenticated") {
      router.replace("/")
    }
  }, [router, status])

  if (status === "unauthenticated") {
    return <>{children}</>
  }

  return (
    <AuthLoading
      compact
      label={
        status === "authenticated" ? "Taking you to your account" : undefined
      }
    />
  )
}
