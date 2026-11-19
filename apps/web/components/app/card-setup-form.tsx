"use client"

import { Elements, PaymentElement, useElements, useStripe } from "@stripe/react-stripe-js"
import { loadStripe } from "@stripe/stripe-js"
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react"

import { Button } from "@/components/ui/button"
import { useCreateSetupIntent, useVerifySetupIntent } from "@/hooks/use-payments"
import type { SetupIntentResponse } from "@/lib/payment-types"

interface SetupFieldsProps {
  onSaved: () => void
}

function SetupFields({ onSaved }: SetupFieldsProps) {
  const stripe = useStripe()
  const elements = useElements()
  const verifySetupIntent = useVerifySetupIntent()
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!stripe || !elements || submitting) {
      return
    }

    setSubmitting(true)
    setError(null)

    try {
      const result = await stripe.confirmSetup({
        elements,
        redirect: "if_required",
        confirmParams: {
          return_url: window.location.href,
        },
      })

      if (result.error) {
        setError(result.error.message ?? "Unable to save your card.")
        return
      }

      if (result.setupIntent?.status === "succeeded" && result.setupIntent.id) {
        try {
          await verifySetupIntent.mutateAsync(result.setupIntent.id)
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : "Unable to save your card.")
          return
        }
        onSaved()
        return
      }

      setError("Your card is still being verified. We'll update this page shortly.")
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} className="space-y-3">
      <PaymentElement />
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <Button
        type="submit"
        disabled={!stripe || submitting || verifySetupIntent.isPending}
        className="h-11 w-full rounded-xl"
      >
        {submitting ? "Saving…" : "Save card"}
      </Button>
      <p className="text-center text-xs text-muted-foreground">
        Your card details are handled securely by Stripe.
      </p>
    </form>
  )
}

export function CardSetupForm({ onSaved }: SetupFieldsProps) {
  const createSetupIntent = useCreateSetupIntent()
  const mutateAsync = createSetupIntent.mutateAsync
  const [intent, setIntent] = useState<SetupIntentResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  const loadIntent = useCallback(async () => {
    setError(null)

    try {
      setIntent(await mutateAsync())
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to start card setup.")
    }
  }, [mutateAsync])

  useEffect(() => {
    void loadIntent()
  }, [loadIntent])

  const stripePromise = useMemo(
    () => (intent ? loadStripe(intent.publishableKey) : null),
    [intent],
  )

  if (error) {
    return (
      <div className="space-y-3">
        <p className="text-sm text-destructive">{error}</p>
        <Button type="button" variant="outline" onClick={() => void loadIntent()}>
          Try again
        </Button>
      </div>
    )
  }

  if (!intent || !stripePromise) {
    return <p className="text-sm text-muted-foreground">Preparing secure card form…</p>
  }

  return (
    <Elements stripe={stripePromise} options={{ clientSecret: intent.clientSecret }}>
      <SetupFields onSaved={onSaved} />
    </Elements>
  )
}
