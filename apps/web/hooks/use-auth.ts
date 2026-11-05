"use client"

import { useEffect } from "react"
import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query"
import { authApi } from "@/lib/auth-api"
import { clearBookingDraft } from "@/lib/booking-draft"
import { useAuthStore } from "@/stores/auth-store"
import { rideKeys } from "./use-rides"
import { driverKeys } from "./use-driver-profile"

export const authKeys = {
  session: ["auth", "session"] as const,
}

function clearRideState(queryClient: QueryClient): void {
  void queryClient.cancelQueries({ queryKey: rideKeys.all })
  queryClient.removeQueries({ queryKey: rideKeys.all })
  void queryClient.cancelQueries({ queryKey: driverKeys.all })
  queryClient.removeQueries({ queryKey: driverKeys.all })
  clearBookingDraft()
}

export function useSessionBootstrap() {
  const status = useAuthStore((state) => state.status)
  const setSession = useAuthStore((state) => state.setSession)
  const clearSession = useAuthStore((state) => state.clearSession)
  const queryClient = useQueryClient()

  const query = useQuery({
    queryKey: authKeys.session,
    queryFn: authApi.refresh,
    enabled: status === "loading",
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
  })

  useEffect(() => {
    if (query.data) {
      setSession(query.data)
    } else if (query.isError) {
      clearSession()
      clearRideState(queryClient)
    }
  }, [query.data, query.isError, setSession, clearSession, queryClient])

  return query
}

export function useLogin() {
  const setSession = useAuthStore((state) => state.setSession)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: authApi.login,
    onSuccess: (session) => {
      clearRideState(queryClient)
      setSession(session)
      queryClient.setQueryData(authKeys.session, session)
    },
  })
}

export function useRegister() {
  const setSession = useAuthStore((state) => state.setSession)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: authApi.register,
    onSuccess: (session) => {
      clearRideState(queryClient)
      setSession(session)
      queryClient.setQueryData(authKeys.session, session)
    },
  })
}

export function useLogout() {
  const clearSession = useAuthStore((state) => state.clearSession)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: authApi.logout,
    onSettled: () => {
      clearSession()
      clearRideState(queryClient)
      queryClient.removeQueries({ queryKey: authKeys.session })
    },
  })
}
