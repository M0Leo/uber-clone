import type { Metadata } from "next"
import Link from "next/link"
import { RegisterForm } from "@/components/auth/register-form"

export const metadata: Metadata = {
  title: "Create your account · Relay",
}

export default function RegisterPage() {
  return (
    <>
      <div className="mb-8">
        <span className="inline-flex items-center gap-2 rounded-full border border-border bg-muted/40 px-2.5 py-1 text-[10px] font-medium tracking-[0.16em] text-muted-foreground uppercase">
          <span className="size-1.5 rounded-full bg-signal" />
          One account, both sides
        </span>
        <h1 className="mt-5 text-[2rem] leading-[1.05] font-medium tracking-[-0.045em] text-balance">
          Create your account
        </h1>
        <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
          Two minutes now, then the city is yours.
        </p>
      </div>

      <RegisterForm />

      <p className="mt-7 text-center text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link
          href="/login"
          className="font-medium text-foreground underline-offset-4 hover:underline"
        >
          Sign in
        </Link>
      </p>
    </>
  )
}
