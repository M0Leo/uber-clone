import type { ReactNode } from "react"
import { AppHeader } from "@/components/app/app-header"
import { AuthGuard } from "@/components/auth/auth-guard"
import { RoleGuard } from "@/components/auth/role-guard"
import { DriverBottomNav } from "@/components/driver/driver-bottom-nav"

export default function DriverLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGuard>
      <RoleGuard role="DRIVER" redirectTo="/">
        <div className="min-h-svh bg-background">
          <AppHeader />
          <div className="pb-20 md:pb-0">{children}</div>
          <DriverBottomNav />
        </div>
      </RoleGuard>
    </AuthGuard>
  )
}
