import type { ReactNode } from "react"
import { AuthGuard } from "@/components/auth/auth-guard"
import { RoleGuard } from "@/components/auth/role-guard"
import { DriverShell } from "@/components/driver/driver-shell"

export default function DriverLayout({ children }: { children: ReactNode }) {
  return (
    <AuthGuard>
      <RoleGuard role="DRIVER" redirectTo="/">
        <DriverShell>{children}</DriverShell>
      </RoleGuard>
    </AuthGuard>
  )
}
