import { Navigation2 } from "lucide-react"
import { cn } from "@/lib/utils"

export function Logo({
  className,
  markClassName,
}: {
  className?: string
  markClassName?: string
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2.5 text-[17px] font-semibold tracking-[-0.03em]",
        className,
      )}
    >
      <span
        className={cn(
          "grid size-9 place-items-center rounded-[11px] bg-signal text-signal-foreground shadow-[0_0_0_1px_rgba(0,0,0,0.06)]",
          markClassName,
        )}
      >
        <Navigation2 className="size-[17px] -rotate-45" strokeWidth={2.6} />
      </span>
      <span>relay</span>
    </span>
  )
}
