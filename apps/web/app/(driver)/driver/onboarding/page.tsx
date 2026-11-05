"use client"

import { Suspense } from "react"
import { useSearchParams } from "next/navigation"

import { AuthLoading } from "@/components/auth/auth-loading"
import { OnboardingFlow } from "@/components/driver/onboarding-flow"

export function safeDriverNextPath(value: string | null): string {
  if (
    !value ||
    value.includes("//") ||
    (value !== "/driver" && !value.startsWith("/driver/"))
  ) {
    return "/driver"
  }

  return value
}

function OnboardingContent() {
  const searchParams = useSearchParams()

  return (
    <OnboardingFlow nextPath={safeDriverNextPath(searchParams.get("next"))} />
  )
}

export default function DriverOnboardingPage() {
  return (
    <main className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8 sm:py-12">
      <Suspense
        fallback={<AuthLoading compact label="Preparing driver setup" />}
      >
        <OnboardingContent />
      </Suspense>
    </main>
  )
}
