import type { Metadata } from "next"
import Link from "next/link"
import { LoginForm } from "@/components/auth/login-form"

export const metadata: Metadata = {
  title: "Sign in · Relay",
}

export default function LoginPage() {
  return (
    <>
      <div className="mb-8">
        <span className="inline-flex items-center gap-2 rounded-full border border-border bg-muted/40 px-2.5 py-1 text-[10px] font-medium tracking-[0.16em] text-muted-foreground uppercase">
          <span className="size-1.5 rounded-full bg-signal" />
          Secure sign-in
        </span>
        <h1 className="mt-5 text-[2rem] leading-[1.05] font-medium tracking-[-0.045em] text-balance">
          Welcome back
        </h1>
        <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
          Sign in to pick up where you left off.
        </p>
      </div>

      <LoginForm />

      <p className="mt-7 text-center text-sm text-muted-foreground">
        New to Relay?{" "}
        <Link
          href="/register"
          className="font-medium text-foreground underline-offset-4 hover:underline"
        >
          Create an account
        </Link>
      </p>
    </>
  )
}
