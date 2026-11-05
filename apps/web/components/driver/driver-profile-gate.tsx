"use client"

import { useEffect, type ReactNode } from "react"
import { usePathname, useRouter } from "next/navigation"
import { RotateCcw } from "lucide-react"

import { AuthLoading } from "@/components/auth/auth-loading"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { useDriverProfile } from "@/hooks/use-driver-profile"
import { ApiError } from "@/lib/api-client"

const ONBOARDING_PATH = "/driver/onboarding"

export function DriverProfileGate({ children }: { children: ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const profileQuery = useDriverProfile()
  const isOnboarding = pathname === ONBOARDING_PATH
  const isMissingProfile =
    profileQuery.isError &&
    profileQuery.error instanceof ApiError &&
    profileQuery.error.code === "DRIVER_PROFILE_NOT_FOUND"

  useEffect(() => {
    if (isMissingProfile && !isOnboarding) {
      router.replace(`${ONBOARDING_PATH}?next=${encodeURIComponent(pathname)}`)
    }
  }, [isMissingProfile, isOnboarding, pathname, router])

  if (profileQuery.isLoading) {
    return <AuthLoading compact label="Loading your driver profile" />
  }

  if (isMissingProfile) {
    if (isOnboarding) {
      return <>{children}</>
    }

    return <AuthLoading compact label="Preparing your driver setup" />
  }

  if (profileQuery.isError) {
    return (
      <Card
        role="alert"
        className="mx-auto mt-8 w-full max-w-xl rounded-2xl p-6"
      >
        <h1 className="text-lg font-semibold tracking-[-0.02em]">
          Couldn&apos;t load your driver profile
        </h1>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
          Check your connection and try again before continuing.
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={() => void profileQuery.refetch()}
          disabled={profileQuery.isFetching}
          className="mt-5 h-10 w-full rounded-xl"
        >
          <RotateCcw className="size-4" />
          Try again
        </Button>
      </Card>
    )
  }

  return <>{children}</>
}
