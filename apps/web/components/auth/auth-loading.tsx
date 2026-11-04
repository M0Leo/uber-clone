import { Logo } from "@/components/brand/logo"

export function AuthLoading({
  compact = false,
  label = "Checking your session",
}: {
  compact?: boolean
  label?: string
}) {
  return (
    <div
      className={
        compact
          ? "flex min-h-72 flex-col items-center justify-center gap-6"
          : "flex min-h-svh flex-col items-center justify-center gap-6"
      }
    >
      <Logo />
      <div className="flex items-center gap-2.5 text-sm text-muted-foreground">
        <span className="size-2 rounded-full bg-signal animate-signal-pulse" />
        {label}…
      </div>
    </div>
  )
}
