export function initials(name: string): string {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("")
}

export function formatMemberSince(value: string): string {
  return new Intl.DateTimeFormat("en", {
    month: "short",
    year: "numeric",
  }).format(new Date(value))
}

export function formatWholeEgp(value: string | number): string {
  const amount = Number(value)

  if (!Number.isFinite(amount)) {
    return "0"
  }

  return String(Math.max(0, Math.round(amount)))
}

export function formatMoney(value: string | number, currency: string): string {
  const amount = Number(value)
  const safeAmount = Number.isFinite(amount) ? amount : 0

  return `${currency || "EGP"} ${safeAmount.toFixed(2)}`
}

export function formatRideDate(value: string): string {
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return "Unknown date"
  }

  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date)
}

export function formatEarningsPeriod(
  value: string,
  granularity: "day" | "week" | "month"
): string {
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return "Unknown period"
  }

  const label = new Intl.DateTimeFormat("en", {
    month: "short",
    day: granularity === "month" ? undefined : "numeric",
    year: granularity === "month" ? "numeric" : undefined,
    timeZone: "UTC",
  }).format(date)

  return granularity === "week" ? `Week of ${label}` : label
}

export function formatUpdatedAgo(
  updatedAt: string,
  now: number = Date.now()
): string {
  const updated = new Date(updatedAt).getTime()

  if (!Number.isFinite(updated)) {
    return "Updated just now"
  }

  const elapsedMs = Math.max(0, now - updated)

  if (elapsedMs < 1_000) {
    return "Updated just now"
  }

  const seconds = Math.floor(elapsedMs / 1_000)

  if (seconds < 60) {
    return `Updated ${seconds}s ago`
  }

  return `Updated ${Math.floor(seconds / 60)}m ago`
}
