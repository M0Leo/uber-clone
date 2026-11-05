"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeft, CarFront } from "lucide-react"

import { AuthLoading } from "@/components/auth/auth-loading"
import { ActiveDrive } from "@/components/driver/active-drive"
import { CompletionReceipt } from "@/components/driver/completion-receipt"
import { buttonVariants } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { useActiveRide } from "@/hooks/use-rides"
import type { RideCompletionResponse } from "@/lib/ride-types"
import { cn } from "@/lib/utils"

export default function DriverActiveRidePage() {
  const router = useRouter()
  const activeRideQuery = useActiveRide()
  const ride = activeRideQuery.data?.ride ?? null
  const [completion, setCompletion] = useState<RideCompletionResponse | null>(
    null
  )
  const [showCancelledNotice, setShowCancelledNotice] = useState(false)
  const hasSeenRide = useRef(false)

  useEffect(() => {
    if (ride) {
      hasSeenRide.current = true
      const hideTimer = window.setTimeout(
        () => setShowCancelledNotice(false),
        0
      )

      return () => window.clearTimeout(hideTimer)
    }

    if (!hasSeenRide.current || completion) {
      return
    }

    hasSeenRide.current = false
    const showTimer = window.setTimeout(() => setShowCancelledNotice(true), 0)
    const hideTimer = window.setTimeout(
      () => setShowCancelledNotice(false),
      6_000
    )

    return () => {
      window.clearTimeout(showTimer)
      window.clearTimeout(hideTimer)
    }
  }, [ride, completion])

  if (completion) {
    return (
      <div className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8 sm:py-12">
        <CompletionReceipt
          result={completion}
          onDone={() => router.push("/driver")}
        />
      </div>
    )
  }

  if (activeRideQuery.isLoading && !ride) {
    return <AuthLoading compact label="Loading your ride" />
  }

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8 sm:py-12">
      {showCancelledNotice && (
        <div
          role="status"
          className="mb-5 rounded-2xl border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground"
        >
          This ride was cancelled.
        </div>
      )}

      <div className="mb-7 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
            Active ride
          </p>
          <h1 className="mt-2 text-[2rem] leading-[1.05] font-medium tracking-[-0.045em]">
            {ride ? "Your current ride" : "Between rides"}
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
            {ride
              ? "Keep this page open while you finish the trip. Rider updates happen automatically."
              : "Accepted ride requests will appear here with pickup and completion controls."}
          </p>
        </div>

        <Link
          href="/driver"
          className={cn(
            buttonVariants({ variant: "outline" }),
            "h-10 rounded-xl"
          )}
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          Driver home
        </Link>
      </div>

      {ride ? (
        <ActiveDrive key={ride.id} ride={ride} onCompleted={setCompletion} />
      ) : (
        <Card className="items-center rounded-3xl p-8 text-center sm:p-12">
          <span className="grid size-14 place-items-center rounded-2xl bg-muted text-muted-foreground">
            <CarFront aria-hidden="true" className="size-6" />
          </span>
          <h2 className="mt-4 text-xl font-medium tracking-[-0.03em]">
            No active ride
          </h2>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-muted-foreground">
            When you accept a ride request, the pickup route and ride actions
            will show up here.
          </p>
          <Link
            href="/driver"
            className={cn(
              buttonVariants(),
              "mt-5 h-10 rounded-xl bg-signal font-semibold text-signal-foreground hover:bg-signal/90"
            )}
          >
            Back to Driver Home
          </Link>
        </Card>
      )}
    </div>
  )
}
