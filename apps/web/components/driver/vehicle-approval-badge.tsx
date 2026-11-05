import { AlertTriangle, CheckCircle2, Clock3 } from "lucide-react"

import type { VehicleApprovalStatus } from "@/lib/driver-types"
import { cn } from "@/lib/utils"

const approvalStyles: Record<VehicleApprovalStatus, string> = {
  APPROVED: "border-signal/35 bg-signal/10 text-foreground",
  PENDING:
    "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
  REJECTED: "border-destructive/25 bg-destructive/10 text-destructive",
}

const approvalIcons = {
  APPROVED: CheckCircle2,
  PENDING: Clock3,
  REJECTED: AlertTriangle,
} satisfies Record<VehicleApprovalStatus, typeof CheckCircle2>

const approvalLabels: Record<VehicleApprovalStatus, string> = {
  APPROVED: "Approved",
  PENDING: "Under review",
  REJECTED: "Needs attention",
}

export function VehicleApprovalBadge({
  status,
  className,
}: {
  status: VehicleApprovalStatus
  className?: string
}) {
  const Icon = approvalIcons[status]

  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium",
        approvalStyles[status],
        className
      )}
    >
      <Icon aria-hidden="true" className="size-3.5" />
      {approvalLabels[status]}
    </span>
  )
}
