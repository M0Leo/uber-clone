import type { ReactNode } from "react"
import { AppHeader } from "@/components/app/app-header"
import { AuthGuard } from "@/components/auth/auth-guard"
import { RoleGuard } from "@/components/auth/role-guard"

export default function RiderLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGuard>
      <RoleGuard role="RIDER" redirectTo="/driver">
        <AppHeader />
        {children}
      </RoleGuard>
    </AuthGuard>
  )
}
