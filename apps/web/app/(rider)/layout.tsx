import type { ReactNode } from "react"
import { AppHeader } from "@/components/app/app-header"
import { RideRatingPrompt } from "@/components/app/ride-rating-prompt"
import { AuthGuard } from "@/components/auth/auth-guard"
import { RoleGuard } from "@/components/auth/role-guard"
import { RiderRealtimeSync } from "@/components/app/rider-realtime-sync"

export default function RiderLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGuard>
      <RoleGuard role="RIDER" redirectTo="/driver">
        <RiderRealtimeSync />
        <AppHeader />
        <RideRatingPrompt />
        {children}
      </RoleGuard>
    </AuthGuard>
  )
}
