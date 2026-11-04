"use client"

import { useEffect } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { authApi } from "@/lib/auth-api"
import { useAuthStore } from "@/stores/auth-store"

export const authKeys = {
  session: ["auth", "session"] as const,
}

export function useSessionBootstrap() {
  const status = useAuthStore((state) => state.status)
  const setSession = useAuthStore((state) => state.setSession)
  const clearSession = useAuthStore((state) => state.clearSession)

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
    }
  }, [query.data, query.isError, setSession, clearSession])

  return query
}

export function useLogin() {
  const setSession = useAuthStore((state) => state.setSession)
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: authApi.login,
    onSuccess: (session) => {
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
      queryClient.removeQueries({ queryKey: authKeys.session })
    },
  })
}
