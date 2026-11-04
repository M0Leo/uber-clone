import Link from "next/link"
import { ArrowLeft, CarFront, MapPin, Navigation } from "lucide-react"

import { AppHeader } from "@/components/app/app-header"
import { Button, buttonVariants } from "@/components/ui/button"
import { Card } from "@/components/ui/card"

type NewRideSearchParams = Promise<{
  pickup?: string | string[]
  destination?: string | string[]
}>

function firstValue(value: string | string[] | undefined) {
  return Array.isArray(value) ? value[0] : value
}

export default async function NewRidePage({
  searchParams,
}: {
  searchParams: NewRideSearchParams
}) {
  const params = await searchParams
  const pickup = firstValue(params.pickup)?.trim()
  const destination = firstValue(params.destination)?.trim()

  return (
    <div className="min-h-svh bg-background">
      <AppHeader />

      <main className="mx-auto w-full max-w-2xl px-5 py-8 sm:px-8 sm:py-12">
        <Link
          href="/"
          className={buttonVariants({
            variant: "ghost",
            size: "sm",
            className: "-ml-2.5",
          })}
        >
          <ArrowLeft aria-hidden className="size-4" />
          Back to home
        </Link>

        <h1 className="mt-6 text-3xl font-semibold tracking-[-0.03em]">
          Your ride
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Review your route. Ride requests are coming soon.
        </p>

        <Card className="mt-6 rounded-2xl p-6">
          <div className="space-y-5">
            <RoutePoint
              icon={MapPin}
              label="Pickup"
              value={pickup || "Current location"}
            />
            <div
              aria-hidden
              className="ml-4 h-6 border-l border-dashed border-border"
            />
            <RoutePoint
              icon={Navigation}
              label="Destination"
              value={destination || "Not set"}
            />
          </div>

          <Button disabled className="mt-6 h-11 w-full rounded-xl">
            <CarFront aria-hidden className="size-4" />
            Request ride — coming soon
          </Button>
        </Card>
      </main>
    </div>
  )
}

function RoutePoint({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof MapPin
  label: string
  value: string
}) {
  return (
    <div className="flex items-start gap-3">
      <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-muted text-muted-foreground">
        <Icon aria-hidden className="size-4" />
      </span>
      <div className="min-w-0 pt-0.5">
        <p className="text-xs font-medium tracking-[0.12em] text-muted-foreground uppercase">
          {label}
        </p>
        <p className="mt-0.5 truncate text-sm font-medium">{value}</p>
      </div>
    </div>
  )
}
