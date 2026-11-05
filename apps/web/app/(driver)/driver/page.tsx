import Link from "next/link"
import { ArrowRight, CarFront } from "lucide-react"

import { buttonVariants } from "@/components/ui/button"
import { Card } from "@/components/ui/card"

export default function DriverHomePage() {
  return (
    <main className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8 sm:py-12">
      <Card className="mx-auto max-w-xl rounded-3xl p-7 sm:p-9">
        <span className="grid size-12 place-items-center rounded-2xl bg-muted text-muted-foreground">
          <CarFront className="size-5" />
        </span>
        <h1 className="mt-6 text-2xl font-medium tracking-[-0.03em]">
          Finish your driver setup
        </h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          Add your license and vehicle details so you can start accepting ride
          requests.
        </p>
        <Link
          href="/driver/onboarding"
          className={buttonVariants({
            className:
              "mt-6 h-11 w-full rounded-xl bg-signal text-[15px] font-semibold text-signal-foreground hover:bg-signal/90",
          })}
        >
          Continue setup
          <ArrowRight className="size-4" />
        </Link>
      </Card>
    </main>
  )
}
