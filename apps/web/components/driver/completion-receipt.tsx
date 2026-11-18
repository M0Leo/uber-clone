"use client"

import { ArrowRight, CheckCircle2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { usePayoutStatus } from "@/hooks/use-payouts"
import type { RideCompletionResponse } from "@/lib/ride-types"

export function CompletionReceipt({
  result,
  onDone,
}: {
  result: RideCompletionResponse
  onDone: () => void
}) {
  const { ride, payment } = result
  const payoutQuery = usePayoutStatus()
  const currency = ride.currency || payment.currency
  const finalFare = ride.finalFare ?? payment.amount
  const payoutReady = payoutQuery.data?.onboarded === true
  const payoutLabel =
    payment.method === "CASH"
      ? "Paid in cash"
      : payoutReady
        ? "Stripe payouts ready"
        : payoutQuery.isLoading
          ? "Checking payout setup…"
          : "Payout setup needed in Earnings"

  return (
    <Card className="mx-auto w-full max-w-2xl rounded-3xl p-6 sm:p-8">
      <div className="flex items-start gap-4">
        <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-signal/15 text-signal">
          <CheckCircle2 aria-hidden="true" className="size-6" />
        </span>
        <div>
          <p className="text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
            Trip finished
          </p>
          <h1 className="mt-1 text-[1.75rem] leading-tight font-medium tracking-[-0.04em]">
            Ride complete
          </h1>
          <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
            Your fare summary is ready.
          </p>
        </div>
      </div>

      <dl className="mt-6 divide-y divide-border border-y border-border text-sm">
        <ReceiptRow
          label="Final fare"
          value={formatAmount(finalFare, currency)}
        />
        <ReceiptRow
          label="Commission"
          value={formatAmount(payment.commission, currency)}
        />
        <ReceiptRow
          label="Your earnings"
          value={formatAmount(payment.driverEarnings, currency)}
          emphasized
        />
        <ReceiptRow label="Payment" value={payment.status} />
        <ReceiptRow label="Payout" value={payoutLabel} />
      </dl>

      {payment.method === "STRIPE" && payment.status === "SUCCEEDED" && (
        <div className="mt-3 text-xs leading-relaxed text-muted-foreground">
          <p>Card payment received</p>
          <p>Stripe handles card settlement and payouts.</p>
        </div>
      )}

      <div className="mt-5 grid grid-cols-2 gap-2">
        <Detail label="Distance" value={`${ride.actualDistance ?? "—"} km`} />
        <Detail
          label="Duration"
          value={
            ride.actualDuration !== null ? `${ride.actualDuration} min` : "—"
          }
        />
      </div>

      <Button
        type="button"
        onClick={onDone}
        className="mt-6 h-11 w-full rounded-xl bg-signal font-semibold text-signal-foreground hover:bg-signal/90"
      >
        Back to Driver Home
        <ArrowRight aria-hidden="true" className="size-4" />
      </Button>
    </Card>
  )
}

function ReceiptRow({
  label,
  value,
  emphasized = false,
}: {
  label: string
  value: string
  emphasized?: boolean
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-3.5">
      <dt className="text-muted-foreground">{label}</dt>
      <dd
        className={
          emphasized ? "text-base font-semibold" : "font-medium text-foreground"
        }
      >
        {value}
      </dd>
    </div>
  )
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border/70 px-3 py-2.5">
      <p className="text-[10px] font-medium tracking-[0.1em] text-muted-foreground uppercase">
        {label}
      </p>
      <p className="mt-1 text-xs font-semibold">{value}</p>
    </div>
  )
}

function formatAmount(value: string | number, currency: string): string {
  const amount = Number(value)

  if (!Number.isFinite(amount)) {
    return `${currency} ${value}`
  }

  return `${currency} ${amount.toFixed(2)}`
}
