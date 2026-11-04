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
