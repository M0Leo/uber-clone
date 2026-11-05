import { Check } from "lucide-react"

import type { Ride } from "@/lib/ride-types"
import { cn } from "@/lib/utils"

const steps = [
  { label: "Heading to pickup" },
  { label: "Arrived" },
  { label: "In progress" },
  { label: "Complete" },
] as const

function currentStep(ride: Ride): number {
  if (ride.status === "COMPLETED") {
    return steps.length
  }

  if (ride.status === "IN_PROGRESS") {
    return 2
  }

  if (ride.status === "ACCEPTED" && ride.arrivedAt) {
    return 1
  }

  return 0
}

export function RideProgress({ ride }: { ride: Ride }) {
  const current = currentStep(ride)

  return (
    <section aria-label="Ride progress" className="mt-5 border-t pt-5">
      <p className="text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
        Ride progress
      </p>

      <ol className="mt-3">
        {steps.map((step, index) => {
          const isComplete = index < current
          const isCurrent = index === current

          return (
            <li
              key={step.label}
              aria-current={isCurrent ? "step" : undefined}
              className="relative flex gap-3 pb-4 last:pb-0"
            >
              {index < steps.length - 1 && (
                <span
                  aria-hidden="true"
                  className={cn(
                    "absolute top-7 left-[13px] h-[calc(100%-1.25rem)] w-px",
                    isComplete ? "bg-signal/60" : "bg-border"
                  )}
                />
              )}

              <span
                className={cn(
                  "relative z-10 grid size-7 shrink-0 place-items-center rounded-full border text-[11px] font-semibold",
                  isComplete &&
                    "border-signal bg-signal text-signal-foreground",
                  isCurrent &&
                    "border-signal bg-background text-signal ring-4 ring-signal/15",
                  !isComplete &&
                    !isCurrent &&
                    "border-border bg-background text-muted-foreground"
                )}
              >
                {isComplete ? (
                  <Check aria-hidden="true" className="size-3.5" />
                ) : (
                  index + 1
                )}
              </span>

              <div className="min-w-0 pt-0.5">
                <p
                  className={cn(
                    "text-sm",
                    isCurrent && "font-semibold text-foreground",
                    isComplete && "font-medium text-foreground",
                    !isComplete && !isCurrent && "text-muted-foreground"
                  )}
                >
                  {step.label}
                  {isCurrent && (
                    <span className="sr-only"> (current step)</span>
                  )}
                </p>
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
