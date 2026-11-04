"use client"

import { Loader2, LogOut } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useLogout } from "@/hooks/use-auth"
import { cn } from "@/lib/utils"

export function LogoutButton({
  className,
  showLabel = true,
}: {
  className?: string
  showLabel?: boolean
}) {
  const logout = useLogout()

  return (
    <Button
      variant="outline"
      aria-label="Sign out"
      onClick={() => logout.mutate()}
      disabled={logout.isPending}
      className={cn("h-9 rounded-xl px-3 text-sm", className)}
    >
      {logout.isPending ? (
        <Loader2 className="size-4 animate-spin" />
      ) : (
        <LogOut className="size-4" />
      )}
      {showLabel && <span className="hidden sm:inline">Sign out</span>}
    </Button>
  )
}
