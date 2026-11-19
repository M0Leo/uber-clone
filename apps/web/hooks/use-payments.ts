"use client"

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { paymentKeys } from "@/lib/payment-types"
import { paymentsApi } from "@/lib/payments-api"
import { useAuthStore } from "@/stores/auth-store"

export { paymentKeys } from "@/lib/payment-types"

const POLLING_STATUSES = new Set(["PENDING", "PROCESSING"])

export function usePendingPayment() {
  const token = useAuthStore((state) => state.accessToken)

  return useQuery({
    queryKey: paymentKeys.pending(),
    queryFn: () => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return paymentsApi.pending(token)
    },
    enabled: Boolean(token),
  })
}

export function useSavedCard() {
  const token = useAuthStore((state) => state.accessToken)

  return useQuery({
    queryKey: paymentKeys.card(),
    queryFn: () => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return paymentsApi.savedCard(token)
    },
    enabled: Boolean(token),
    refetchInterval: (query) => (query.state.data?.card ? false : 1500),
  })
}

export function useCreateSetupIntent() {
  const token = useAuthStore((state) => state.accessToken)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: () => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return paymentsApi.createSetupIntent(token)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: paymentKeys.card() })
    },
  })
}

export function useVerifySetupIntent() {
  const token = useAuthStore((state) => state.accessToken)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (setupIntentId: string) => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return paymentsApi.verifySetupIntent(setupIntentId, token)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: paymentKeys.card() })
    },
  })
}

export function useCreatePaymentIntent() {
  const token = useAuthStore((state) => state.accessToken)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (rideId: string) => {
      if (!token) {
        throw new Error("Not authenticated")
      }

      return paymentsApi.createIntent(rideId, token)
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: paymentKeys.all })
    },
  })
}

export function usePaymentStatus(paymentId: string | null | undefined) {
  const token = useAuthStore((state) => state.accessToken)

  return useQuery({
    queryKey: paymentKeys.detail(paymentId),
    queryFn: () => {
      if (!token || !paymentId) {
        throw new Error("Not authenticated")
      }

      return paymentsApi.get(paymentId, token)
    },
    enabled: Boolean(token && paymentId),
    refetchInterval: (query) =>
      query.state.data &&
      POLLING_STATUSES.has(query.state.data.payment.status)
        ? 3000
        : false,
  })
}
