"use client"

import { useQueryClient } from "@tanstack/react-query"
import { useEffect, useState } from "react"

import { paymentKeys } from "@/lib/payment-types"

export function usePaymentReturnNotice(): boolean {
  const queryClient = useQueryClient()
  const [isPaymentReturn, setIsPaymentReturn] = useState(false)

  useEffect(() => {
    const url = new URL(window.location.href)

    if (url.searchParams.get("payment") !== "return") {
      return
    }

    url.searchParams.delete("payment")
    window.history.replaceState(
      window.history.state,
      "",
      `${url.pathname}${url.search}${url.hash}`
    )
    // One-shot URL transition from Stripe; the notice must persist after cleanup.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setIsPaymentReturn(true)
    void queryClient.invalidateQueries({ queryKey: paymentKeys.all })
  }, [queryClient])

  return isPaymentReturn
}
