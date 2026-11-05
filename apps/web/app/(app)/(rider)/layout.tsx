import type { ReactNode } from "react"
import { RoleGuard } from "@/components/auth/role-guard"

export default function RiderLayout({ children }: { children: ReactNode }) {
  return (
    <RoleGuard role="RIDER" redirectTo="/driver">
      {children}
    </RoleGuard>
  )
}
