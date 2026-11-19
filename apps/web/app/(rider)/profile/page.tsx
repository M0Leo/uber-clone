"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { ArrowRight, CreditCard, Route, ShieldCheck } from "lucide-react"

import { CardSetupForm } from "@/components/app/card-setup-form"
import { LogoutButton } from "@/components/app/logout-button"
import { usePendingPayment, useSavedCard } from "@/hooks/use-payments"
import { useAuthStore } from "@/stores/auth-store"
import { formatMemberSince, initials } from "@/lib/format"

export default function ProfilePage() {
  const router = useRouter()
  const user = useAuthStore((state) => state.user)
  const pendingPayment = usePendingPayment().data?.payment
  const savedCard = useSavedCard()
  const [editingCard, setEditingCard] = useState(false)

  if (!user) {
    return null
  }

  const firstName = user.fullName.split(/\s+/)[0]
  const roleLabel = user.role === "DRIVER" ? "Driver" : "Rider"
  const savedCardDetails = savedCard.data?.card ?? null
  const showCardForm = editingCard || savedCardDetails === null

  function handleCardSaved(): void {
    const next = new URLSearchParams(window.location.search).get("next")

    if (next?.startsWith("/") && !next.startsWith("//")) {
      router.push(next === "/rides/new" ? "/rides/new?card=saved" : next)
      return
    }

    setEditingCard(false)
    void savedCard.refetch()
  }

  return (
    <div className="min-h-svh bg-background">
      <main className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8 sm:py-12">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
              Your account
            </p>
            <h1 className="mt-2 text-[2rem] leading-[1.05] font-medium tracking-[-0.045em]">
              Welcome back, {firstName}.
            </h1>
          </div>
          <span className="inline-flex items-center gap-2 rounded-full border border-border bg-muted/40 px-3 py-1.5 text-xs text-muted-foreground">
            <span className="size-1.5 rounded-full bg-signal" />
            Session active
          </span>
        </div>

        <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]">
          <section className="relative overflow-hidden rounded-3xl bg-[#080b08] p-7 text-white sm:p-9">
            <div
              aria-hidden
              className="absolute inset-0 opacity-[0.13]"
              style={{
                backgroundImage:
                  "linear-gradient(rgba(255,255,255,0.4) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.4) 1px, transparent 1px)",
                backgroundSize: "44px 44px",
              }}
            />
            <div
              aria-hidden
              className="absolute -top-24 right-[-15%] size-80 rounded-full bg-signal/20 blur-[90px]"
            />
            <Route
              aria-hidden
              className="absolute right-[-6%] bottom-[-12%] size-56 rotate-12 text-white/[0.06]"
              strokeWidth={1}
            />

            <div className="relative z-10">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/15 px-3 py-1.5 text-[11px] text-white/55">
                <span className="animate-signal-pulse size-1.5 rounded-full bg-signal" />
                Signed in as {roleLabel.toLowerCase()}
              </span>

              <h2 className="mt-7 max-w-[440px] text-[1.9rem] leading-[1.08] font-medium tracking-[-0.045em] text-balance sm:text-[2.2rem]">
                You&apos;re in. The city is one tap away.
              </h2>
              <p className="mt-3 max-w-[400px] text-sm leading-relaxed text-white/50">
                Your account is set up and your session is secure. Wherever the
                day takes you, Relay is ready.
              </p>

              <div className="mt-8 grid max-w-sm grid-cols-2 gap-3">
                <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                  <p className="text-[10px] tracking-[0.16em] text-white/40 uppercase">
                    Role
                  </p>
                  <p className="mt-1.5 text-sm font-medium">{roleLabel}</p>
                </div>
                <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                  <p className="text-[10px] tracking-[0.16em] text-white/40 uppercase">
                    Member since
                  </p>
                  <p className="mt-1.5 text-sm font-medium">
                    {formatMemberSince(user.createdAt)}
                  </p>
                </div>
              </div>
            </div>
          </section>

          <section className="rounded-3xl border border-border bg-card p-6 sm:p-7">
            <div className="flex items-center gap-3.5">
              <div className="grid size-12 place-items-center rounded-2xl bg-foreground text-sm font-semibold text-background">
                {initials(user.fullName)}
              </div>
              <div className="min-w-0">
                <p className="truncate text-[15px] font-medium">
                  {user.fullName}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {user.email}
                </p>
              </div>
            </div>

            <dl className="mt-6 divide-y divide-border border-y border-border text-sm">
              <div className="flex items-center justify-between gap-4 py-3.5">
                <dt className="text-muted-foreground">Email</dt>
                <dd className="max-w-[60%] truncate text-right">
                  {user.email}
                </dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-3.5">
                <dt className="text-muted-foreground">Phone</dt>
                <dd className="text-right">{user.phone}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-3.5">
                <dt className="text-muted-foreground">Account type</dt>
                <dd className="text-right">{roleLabel}</dd>
              </div>
              <div className="flex items-center justify-between gap-4 py-3.5">
                <dt className="text-muted-foreground">Security</dt>
                <dd className="flex items-center gap-1.5 text-right">
                  <ShieldCheck className="size-3.5 text-signal" />
                  Rotating session
                </dd>
              </div>
            </dl>

            <LogoutButton
              showLabel
              className="mt-6 h-10 w-full justify-center rounded-xl"
            />
          </section>
        </div>

        <section className="mt-5 rounded-3xl border border-border bg-card p-7 sm:p-9">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
                Payment method
              </p>
              <h2 className="mt-2 text-lg font-medium tracking-[-0.02em]">
                Card for paid rides
              </h2>
              <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted-foreground">
                Save your card securely with Stripe. We charge it after your ride
                is completed.
              </p>
            </div>
            {savedCardDetails && !editingCard && (
              <button
                type="button"
                onClick={() => setEditingCard(true)}
                className="inline-flex h-10 shrink-0 items-center justify-center rounded-xl border border-border bg-background px-4 text-sm font-medium transition-colors hover:bg-muted"
              >
                Replace card
              </button>
            )}
          </div>

          {showCardForm ? (
            <div className="mt-5 max-w-md">
              <CardSetupForm onSaved={handleCardSaved} />
            </div>
          ) : (
            <p className="mt-4 text-sm font-medium">
              {`${savedCardDetails.brand.charAt(0).toUpperCase()}${savedCardDetails.brand.slice(1)} •••• ${savedCardDetails.last4}`}
            </p>
          )}
        </section>

        {pendingPayment && (
          <section className="mt-5 rounded-3xl border border-border bg-card p-7 sm:p-9">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="flex items-center gap-2 text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
                  <CreditCard aria-hidden="true" className="size-3.5 text-signal" />
                  Outstanding payment
                </p>
                <h2 className="mt-2 text-lg font-medium tracking-[-0.02em]">
                  Finish paying for your last ride
                </h2>
                <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted-foreground">
                  Card details are entered in Stripe&apos;s secure form.
                </p>
              </div>
              <Link
                href="/"
                className="group inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-4 text-sm font-medium transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
              >
                Complete outstanding payment
                <ArrowRight
                  aria-hidden="true"
                  className="size-4 transition-transform group-hover:translate-x-0.5"
                />
              </Link>
            </div>
          </section>
        )}

        <section className="mt-5 rounded-3xl border border-border bg-card p-7 sm:p-9">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
                Trip history
              </p>
              <h2 className="mt-2 text-lg font-medium tracking-[-0.02em]">
                Every ride in one place
              </h2>
              <p className="mt-1.5 max-w-md text-sm leading-relaxed text-muted-foreground">
                Review completed and cancelled trips, fares, and the driver who
                took you there.
              </p>
            </div>
            <Link
              href="/history"
              className="group inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-border bg-background px-4 text-sm font-medium transition-colors hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              View ride history
              <ArrowRight
                aria-hidden="true"
                className="size-4 transition-transform group-hover:translate-x-0.5"
              />
            </Link>
          </div>
        </section>
      </main>
    </div>
  )
}
