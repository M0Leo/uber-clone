"use client"

import { CheckCircle2, CreditCard } from "lucide-react"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { useCreatePayoutAccount, usePayoutStatus } from "@/hooks/use-payouts"

export function PayoutSetupCard() {
  const payoutQuery = usePayoutStatus()
  const createAccount = useCreatePayoutAccount()
  const [error, setError] = useState<string | null>(null)
  const status = payoutQuery.data

  if (payoutQuery.isLoading) {
    return (
      <Card role="status" className="animate-pulse rounded-3xl p-6">
        <span className="sr-only">Loading payout setup</span>
        <div aria-hidden className="space-y-3">
          <div className="h-4 w-32 rounded-full bg-muted" />
          <div className="h-7 w-48 rounded-full bg-muted" />
        </div>
      </Card>
    )
  }

  if (payoutQuery.isError || !status) {
    return (
      <Card role="alert" className="rounded-3xl p-6">
        <p className="font-medium">Couldn&apos;t load payout status</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Check your connection and try again.
        </p>
        <Button
          type="button"
          variant="outline"
          onClick={() => void payoutQuery.refetch()}
          disabled={payoutQuery.isFetching}
          className="mt-4 h-9 rounded-xl"
        >
          Try again
        </Button>
      </Card>
    )
  }

  async function startOnboarding(): Promise<void> {
    setError(null)

    try {
      const { url } = await createAccount.mutateAsync()
      console.log(url);
      window.location.assign(url)
    } catch {
      setError("Couldn't open Stripe onboarding. Please try again.")
    }
  }

  return (
    <Card className="rounded-3xl p-6">
      <div className="flex items-start gap-4">
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-signal/15 text-signal">
          {status.onboarded ? (
            <CheckCircle2 aria-hidden="true" className="size-5" />
          ) : (
            <CreditCard aria-hidden="true" className="size-5" />
          )}
        </span>
        <div className="min-w-0">
          <p className="text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
            Payouts
          </p>
          <h2 className="mt-1 text-xl font-medium tracking-[-0.03em]">
            {status.onboarded ? "Payouts ready" : "Get paid with Stripe"}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {status.onboarded
              ? "Verified by Stripe"
              : "Stripe securely collects your bank details."}
          </p>
        </div>
      </div>

      {!status.onboarded && (
        <Button
          type="button"
          onClick={() => void startOnboarding()}
          disabled={createAccount.isPending}
          className="mt-5 h-11 w-full rounded-xl bg-signal font-semibold text-signal-foreground hover:bg-signal/90"
        >
          {createAccount.isPending ? "Opening Stripe…" : "Set up payouts"}
        </Button>
      )}

      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      )}
    </Card>
  )
}
