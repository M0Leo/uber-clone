"use client"

import { useState, type ReactNode } from "react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { RealtimeProvider } from "@/components/app/realtime-provider"
import { useSessionBootstrap } from "@/hooks/use-auth"

function SessionBootstrap() {
  useSessionBootstrap()
  return null
}

export function Providers({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            refetchOnWindowFocus: false,
            retry: 1,
          },
          mutations: {
            retry: 0,
          },
        },
      }),
  )

  return (
    <QueryClientProvider client={queryClient}>
      <RealtimeProvider>
        <SessionBootstrap />
        {children}
      </RealtimeProvider>
    </QueryClientProvider>
  )
}
