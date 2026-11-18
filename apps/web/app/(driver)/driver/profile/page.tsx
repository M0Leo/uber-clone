"use client"

import { Route, ShieldCheck, Star } from "lucide-react"

import { Card } from "@/components/ui/card"
import { LicenseEditor } from "@/components/driver/license-editor"
import { PayoutSetupCard } from "@/components/driver/payout-setup-card"
import { VehicleEditor } from "@/components/driver/vehicle-editor"
import { useDriverProfile } from "@/hooks/use-driver-profile"
import { formatMemberSince, initials } from "@/lib/format"

export default function DriverProfilePage() {
  const profileQuery = useDriverProfile()
  const profile = profileQuery.data

  if (!profile) {
    return null
  }

  const { user, vehicle } = profile

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8 sm:py-12">
      <div className="mb-7">
        <p className="text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
          Driver profile
        </p>
        <h1 className="mt-2 text-[2rem] leading-[1.05] font-medium tracking-[-0.045em]">
          Profile & vehicle
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
          Keep your license and vehicle details current. Vehicle changes are
          reviewed before you can go online again.
        </p>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <Card className="h-fit rounded-3xl p-6 sm:p-7">
          <div className="flex items-start justify-between gap-4">
            <div className="flex min-w-0 items-center gap-3.5">
              <div className="grid size-14 shrink-0 place-items-center rounded-2xl bg-foreground text-sm font-semibold text-background">
                {initials(user.fullName)}
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
                  Personal information
                </p>
                <h2 className="mt-1 truncate text-xl font-medium tracking-[-0.03em]">
                  {user.fullName}
                </h2>
              </div>
            </div>

            <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-border bg-muted/40 px-2.5 py-1 text-[11px] text-muted-foreground">
              <ShieldCheck aria-hidden="true" className="size-3" />
              Read-only
            </span>
          </div>

          <dl className="mt-6 divide-y divide-border border-y border-border text-sm">
            <div className="flex items-center justify-between gap-4 py-3.5">
              <dt className="text-muted-foreground">Email</dt>
              <dd className="max-w-[62%] truncate text-right">{user.email}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3.5">
              <dt className="text-muted-foreground">Phone</dt>
              <dd className="text-right">{user.phone}</dd>
            </div>
            <div className="flex items-center justify-between gap-4 py-3.5">
              <dt className="text-muted-foreground">Member since</dt>
              <dd className="text-right">
                {formatMemberSince(user.createdAt)}
              </dd>
            </div>
          </dl>

          <div className="mt-4 grid grid-cols-2 gap-2">
            <div className="rounded-xl border border-border/70 px-3 py-2.5">
              <p className="flex items-center gap-1.5 text-[10px] font-medium tracking-[0.1em] text-muted-foreground uppercase">
                <Star aria-hidden="true" className="size-3 text-signal" />
                Rating
              </p>
              <p className="mt-1 text-sm font-semibold">{profile.rating}</p>
            </div>
            <div className="rounded-xl border border-border/70 px-3 py-2.5">
              <p className="flex items-center gap-1.5 text-[10px] font-medium tracking-[0.1em] text-muted-foreground uppercase">
                <Route aria-hidden="true" className="size-3 text-signal" />
                Rides
              </p>
              <p className="mt-1 text-sm font-semibold">{profile.totalRides}</p>
            </div>
          </div>

          <p className="mt-4 text-xs leading-relaxed text-muted-foreground">
            Contact support to change your name, email, or phone number.
          </p>
        </Card>

        <div className="space-y-5">
          <PayoutSetupCard />
          <LicenseEditor licenseNumber={profile.licenseNumber} />
          <VehicleEditor vehicle={vehicle} />
        </div>
      </div>
    </div>
  )
}
