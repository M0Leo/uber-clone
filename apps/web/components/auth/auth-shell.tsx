import type { ReactNode } from "react"
import { Logo } from "@/components/brand/logo"

export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-svh bg-background lg:grid-cols-[1.08fr_1fr]">
      <BrandPanel />

      <div className="relative flex min-h-svh flex-col">
        <header className="flex items-center justify-between px-5 pt-6 sm:px-8 lg:hidden">
          <Logo />
          <span className="rounded-full border border-border px-2.5 py-1 text-[10px] font-medium tracking-[0.16em] text-muted-foreground uppercase">
            Riders + drivers
          </span>
        </header>

        <main className="flex flex-1 items-center justify-center px-5 py-10 sm:px-8">
          <div className="w-full max-w-[400px]">{children}</div>
        </main>

        <footer className="px-5 pb-6 text-[11px] text-muted-foreground sm:px-8 lg:px-12">
          <p>© 2026 Relay. One account for every trip.</p>
        </footer>
      </div>
    </div>
  )
}

function BrandPanel() {
  return (
    <aside className="relative hidden overflow-hidden bg-[#080b08] text-white lg:flex lg:flex-col lg:justify-between lg:p-12">
      <div
        aria-hidden
        className="absolute inset-0 opacity-[0.14]"
        style={{
          backgroundImage:
            "linear-gradient(rgba(255,255,255,0.35) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.35) 1px, transparent 1px)",
          backgroundSize: "56px 56px",
        }}
      />
      <div
        aria-hidden
        className="absolute -top-32 -left-24 size-[520px] rounded-full bg-signal/20 blur-[120px]"
      />
      <div
        aria-hidden
        className="absolute right-[-10%] bottom-[-18%] size-[520px] rounded-full bg-white/5 blur-[100px]"
      />

      <RouteMap />

      <div className="relative z-10">
        <Logo className="text-white" markClassName="shadow-none" />
      </div>

      <div className="relative z-10 max-w-[520px]">
        <p className="text-[11px] font-medium tracking-[0.28em] text-white/45 uppercase">
          Riders and drivers, one place
        </p>
        <h1 className="mt-5 text-[clamp(2.6rem,4.2vw,4.2rem)] leading-[0.94] font-medium tracking-[-0.055em]">
          The city moves
          <br />
          <span className="text-signal">with you.</span>
        </h1>
        <p className="mt-6 max-w-[380px] text-[15px] leading-relaxed text-white/55">
          Book a ride in seconds, or earn on your own schedule. Sign in once
          and switch sides of the trip whenever you like.
        </p>
      </div>

      <div className="relative z-10 flex items-center gap-6 border-t border-white/10 pt-6 text-[11px] tracking-wide text-white/40">
        <span>Live tracking</span>
        <span className="size-1 rounded-full bg-white/20" />
        <span>Verified drivers</span>
        <span className="size-1 rounded-full bg-white/20" />
        <span>24/7 support</span>
      </div>
    </aside>
  )
}

function RouteMap() {
  return (
    <svg
      aria-hidden
      viewBox="0 0 640 640"
      fill="none"
      className="pointer-events-none absolute right-[-14%] bottom-[4%] h-[68%] w-auto opacity-80"
    >
      <path
        d="M30 590C150 520 120 410 230 360S350 290 370 200 470 70 620 38"
        stroke="rgba(255,255,255,0.09)"
        strokeWidth="1.5"
      />
      <path
        d="M30 590C150 520 120 410 230 360S350 290 370 200 470 70 620 38"
        stroke="var(--signal)"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeDasharray="8 14"
        className="animate-route"
      />
      <path
        d="M-20 430C90 430 130 500 240 500S390 530 470 470 560 400 680 410"
        stroke="rgba(255,255,255,0.07)"
        strokeWidth="1.5"
      />
      <circle cx="230" cy="360" r="5" fill="var(--signal)" />
      <circle
        cx="370"
        cy="200"
        r="5"
        fill="var(--signal)"
        className="animate-signal-pulse"
        style={{ transformOrigin: "370px 200px" }}
      />
      <circle cx="620" cy="38" r="4" fill="rgba(255,255,255,0.5)" />
    </svg>
  )
}
