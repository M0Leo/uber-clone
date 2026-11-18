"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { payoutKeys } from "@/lib/payment-types"
import { paymentsApi } from "@/lib/payments-api"
import { useAuthStore } from "@/stores/auth-store"

export { payoutKeys } from "@/lib/payment-types"

export function usePayoutStatus() {
  const token = useAuthStore((state) => state.accessToken)

  return useQuery({
    queryKey: payoutKeys.status(),
    queryFn: () => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return paymentsApi.payoutStatus(token)
    },
    enabled: Boolean(token),
  })
}

export function useCreatePayoutAccount() {
  const token = useAuthStore((state) => state.accessToken)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: () => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return paymentsApi.createPayoutAccount(token)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: payoutKeys.all })
    },
  })
}
