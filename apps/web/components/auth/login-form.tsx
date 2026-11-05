"use client"

import { useState, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import { ArrowRight, Loader2 } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PasswordInput } from "@/components/ui/password-input"
import { useLogin } from "@/hooks/use-auth"
import { ApiError } from "@/lib/api-client"
import { loginSchema, toFieldErrors } from "@/lib/auth-schemas"
import { FieldMessage, FormAlert } from "./form-message"

export function LoginForm() {
  const router = useRouter()
  const login = useLogin()
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [serverError, setServerError] = useState<string | null>(null)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setServerError(null)

    const formData = new FormData(event.currentTarget)
    const parsed = loginSchema.safeParse({
      email: String(formData.get("email") ?? ""),
      password: String(formData.get("password") ?? ""),
    })

    if (!parsed.success) {
      setErrors(toFieldErrors(parsed.error))
      return
    }

    setErrors({})

    try {
      const session = await login.mutateAsync(parsed.data)
      router.push(session.user.role === "DRIVER" ? "/driver" : "/")
    } catch (error) {
      if (error instanceof ApiError) {
        setErrors(error.fieldErrors)

        if (Object.keys(error.fieldErrors).length === 0) {
          setServerError(error.message)
        }

        return
      }

      setServerError(
        error instanceof Error
          ? error.message
          : "Unable to sign in. Please try again.",
      )
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <FormAlert message={serverError} />

      <div className="space-y-2">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="email"
          placeholder="you@example.com"
          aria-invalid={Boolean(errors.email)}
          aria-describedby={errors.email ? "login-email-error" : undefined}
        />
        <FieldMessage id="login-email-error" message={errors.email} />
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <Label htmlFor="password">Password</Label>
          <span className="text-xs text-muted-foreground">8+ characters</span>
        </div>
        <PasswordInput
          id="password"
          name="password"
          autoComplete="current-password"
          placeholder="Enter your password"
          aria-invalid={Boolean(errors.password)}
          aria-describedby={
            errors.password ? "login-password-error" : undefined
          }
        />
        <FieldMessage id="login-password-error" message={errors.password} />
      </div>

      <Button
        type="submit"
        disabled={login.isPending}
        className="group h-11 w-full rounded-xl bg-signal text-[15px] font-semibold text-signal-foreground shadow-[0_1px_0_rgba(0,0,0,0.08)] hover:bg-signal/90 focus-visible:ring-signal/40"
      >
        {login.isPending ? (
          <>
            <Loader2 className="size-4 animate-spin" />
            Signing in…
          </>
        ) : (
          <>
            Sign in
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
          </>
        )}
      </Button>

      <p className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
        <span className="size-1.5 rounded-full bg-signal" />
        Protected by a secure, rotating session
      </p>
    </form>
  )
}
