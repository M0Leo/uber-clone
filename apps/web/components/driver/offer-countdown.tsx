"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { cn } from "@/lib/utils"

interface OfferCountdownProps {
  expiresAt: string
  onExpire: () => void
  onTick?: (secondsRemaining: number) => void
  className?: string
}

export function secondsUntil(
  expiresAt: string,
  now: number = Date.now()
): number {
  const deadline = new Date(expiresAt).getTime()

  if (!Number.isFinite(deadline)) {
    return 0
  }

  return Math.max(0, Math.ceil((deadline - now) / 1_000))
}

export function OfferCountdown({
  expiresAt,
  onExpire,
  onTick,
  className,
}: OfferCountdownProps) {
  const [now, setNow] = useState(() => Date.now())
  const total = useMemo(() => Math.max(1, secondsUntil(expiresAt)), [expiresAt])
  const hasExpired = useRef(false)
  const onExpireRef = useRef(onExpire)
  const onTickRef = useRef(onTick)

  const seconds = secondsUntil(expiresAt, now)

  useEffect(() => {
    onExpireRef.current = onExpire
  }, [onExpire])

  useEffect(() => {
    onTickRef.current = onTick
  }, [onTick])

  useEffect(() => {
    hasExpired.current = false
  }, [expiresAt])

  useEffect(() => {
    const interval = window.setInterval(() => {
      const current = Date.now()
      setNow(current)

      if (secondsUntil(expiresAt, current) <= 0) {
        window.clearInterval(interval)
      }
    }, 1_000)

    return () => window.clearInterval(interval)
  }, [expiresAt])

  useEffect(() => {
    onTickRef.current?.(seconds)
  }, [expiresAt, seconds])

  useEffect(() => {
    if (seconds > 0 || hasExpired.current) {
      return
    }

    hasExpired.current = true
    onExpireRef.current()
  }, [expiresAt, seconds])

  const progress = Math.min(100, Math.max(0, (seconds / total) * 100))

  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex items-center justify-between gap-3 text-xs">
        <span className="font-medium tracking-[0.12em] text-muted-foreground uppercase">
          Time to respond
        </span>
        <span
          role="timer"
          aria-label={`Offer expires in ${seconds} seconds`}
          className="font-mono text-sm font-semibold tabular-nums"
        >
          {seconds}s
        </span>
      </div>
      <div
        role="progressbar"
        aria-label="Offer time remaining"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={seconds}
        className="h-1.5 overflow-hidden rounded-full bg-muted"
      >
        <div
          className="h-full rounded-full bg-signal transition-[width] duration-1000 ease-linear motion-reduce:transition-none"
          style={{ width: `${progress}%` }}
        />
      </div>
    </div>
  )
}
