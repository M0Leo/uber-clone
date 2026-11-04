import type { ReactNode } from "react"
import { GuestOnly } from "@/components/auth/auth-guard"
import { AuthShell } from "@/components/auth/auth-shell"

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <AuthShell>
      <GuestOnly>{children}</GuestOnly>
    </AuthShell>
  )
}
