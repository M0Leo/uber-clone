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

export function formatUpdatedAgo(
  updatedAt: string,
  now: number = Date.now(),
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
