"use client"

import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js"
import { loadStripe } from "@stripe/stripe-js"
import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useMemo, useState, type FormEvent } from "react"

import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import {
  useCreatePaymentIntent,
  usePaymentStatus,
  usePendingPayment,
} from "@/hooks/use-payments"
import { paymentKeys, type CreatePaymentResponse } from "@/lib/payment-types"
import type { RidePayment } from "@/lib/ride-types"

const HIDDEN_STATUSES = new Set([
  "SUCCEEDED",
  "REFUNDED",
  "PARTIALLY_REFUNDED",
])

function isRetryable(status: RidePayment["status"]): boolean {
  return status === "FAILED" || status === "CANCELLED"
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Unable to start payment."
}

interface PaymentFormProps {
  amount: string
  currency: string
  onSuccess: () => void
  onError: (message: string) => void
}

function PaymentForm({ amount, currency, onSuccess, onError }: PaymentFormProps) {
  const stripe = useStripe()
  const elements = useElements()
  const [submitting, setSubmitting] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!stripe || !elements || submitting) {
      return
    }

    setSubmitting(true)

    try {
      const result = await stripe.confirmPayment({
        elements,
        redirect: "if_required",
        confirmParams: {
          return_url: `${window.location.origin}/?payment=return`,
        },
      })

      if (result.error) {
        onError(result.error.message ?? "Payment failed.")
        return
      }

      if (result.paymentIntent?.status === "succeeded") {
        onSuccess()
        return
      }

      onError("Your payment is still processing. We'll update this page shortly.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-4">
      <PaymentElement />
      <Button type="submit" disabled={!stripe || submitting} className="h-11 w-full rounded-xl">
        {submitting ? "Processing…" : "Confirm payment"}
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        Secured by Stripe · {currency} {amount}
      </p>
    </form>
  )
}

export function PendingPaymentCard() {
  const pendingQuery = usePendingPayment()
  const payment = pendingQuery.data?.payment ?? null
  const ride = pendingQuery.data?.ride ?? null
  const statusQuery = usePaymentStatus(payment?.id)
  const createIntent = useCreatePaymentIntent()
  const queryClient = useQueryClient()
  const [intent, setIntent] = useState<CreatePaymentResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const paymentId = payment?.id

  useEffect(() => {
    // Reset form state when the backend presents a different payment attempt.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIntent(null)
    setError(null)
  }, [paymentId])

  const status = statusQuery.data?.payment.status ?? payment?.status
  const stripePromise = useMemo(
    () => (intent ? loadStripe(intent.publishableKey) : null),
    [intent]
  )

  if (!payment || !ride || payment.method !== "STRIPE" || !status) {
    return null
  }

  if (HIDDEN_STATUSES.has(status)) {
    return null
  }

  const retryable = isRetryable(status)
  const rideId = ride.id

  async function startPayment(): Promise<void> {
    setError(null)

    try {
      const response = await createIntent.mutateAsync(rideId)
      setIntent(response)
    } catch (cause) {
      setError(errorMessage(cause))
    }
  }

  function handleSuccess(): void {
    void queryClient.invalidateQueries({ queryKey: paymentKeys.all })
  }

  return (
    <Card className="rounded-2xl p-6">
      <h2 className="text-lg font-semibold tracking-[-0.02em]">
        Complete your payment
      </h2>
      <p className="mt-1 text-sm text-muted-foreground">
        {ride.pickup.address} → {ride.dropoff.address}
      </p>

      <div className="mt-4 flex items-baseline justify-between rounded-xl bg-muted/50 p-4">
        <span className="text-sm text-muted-foreground">Amount due</span>
        <span className="text-xl font-semibold tracking-[-0.02em]">
          {payment.currency} {payment.amount}
        </span>
      </div>

      <p className="mt-3 text-xs text-muted-foreground">Status: {status}</p>

      {retryable && payment.failureReason && (
        <p className="mt-3 rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          Previous attempt failed: {payment.failureReason}
        </p>
      )}

      {error && (
        <p role="alert" className="mt-3 text-sm text-destructive">
          {error}
        </p>
      )}

      <div className="mt-5">
        {intent && stripePromise ? (
          <Elements stripe={stripePromise} options={{ clientSecret: intent.clientSecret }}>
            <PaymentForm
              amount={payment.amount}
              currency={payment.currency}
              onSuccess={handleSuccess}
              onError={setError}
            />
          </Elements>
        ) : (
          <Button
            type="button"
            onClick={() => void startPayment()}
            disabled={createIntent.isPending}
            className="h-11 w-full rounded-xl bg-signal font-semibold text-signal-foreground"
          >
            {createIntent.isPending
              ? "Starting…"
              : retryable
                ? "Try again"
                : `Pay ${payment.currency} ${payment.amount}`}
          </Button>
        )}
      </div>
    </Card>
  )
}
