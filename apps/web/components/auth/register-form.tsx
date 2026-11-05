"use client"

import { useState, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import {
  ArrowRight,
  CarFront,
  Loader2,
  UserRound,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { PasswordInput } from "@/components/ui/password-input"
import { cn } from "@/lib/utils"
import { useRegister } from "@/hooks/use-auth"
import { ApiError } from "@/lib/api-client"
import { registerSchema, toFieldErrors } from "@/lib/auth-schemas"
import type { UserRole } from "@/lib/auth-types"
import { FieldMessage, FormAlert } from "./form-message"

export function RegisterForm() {
  const router = useRouter()
  const register = useRegister()
  const [role, setRole] = useState<UserRole>("RIDER")
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [serverError, setServerError] = useState<string | null>(null)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setServerError(null)

    const formData = new FormData(event.currentTarget)
    const parsed = registerSchema.safeParse({
      fullName: String(formData.get("fullName") ?? ""),
      email: String(formData.get("email") ?? ""),
      phone: String(formData.get("phone") ?? ""),
      password: String(formData.get("password") ?? ""),
      role,
    })

    if (!parsed.success) {
      setErrors(toFieldErrors(parsed.error))
      return
    }

    setErrors({})

    try {
      const session = await register.mutateAsync(parsed.data)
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
          : "Unable to create your account. Please try again.",
      )
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      <FormAlert message={serverError} />

      <fieldset className="space-y-2.5">
        <legend className="mb-2.5 text-sm font-medium">I want to</legend>
        <div className="grid grid-cols-2 gap-2.5">
          <RoleOption
            value="RIDER"
            current={role}
            onSelect={setRole}
            icon={UserRound}
            title="Ride"
            description="Book trips around the city"
          />
          <RoleOption
            value="DRIVER"
            current={role}
            onSelect={setRole}
            icon={CarFront}
            title="Drive"
            description="Earn on your schedule"
          />
        </div>
      </fieldset>

      <div className="space-y-2">
        <Label htmlFor="fullName">Full name</Label>
        <Input
          id="fullName"
          name="fullName"
          autoComplete="name"
          placeholder="Mona Hassan"
          aria-invalid={Boolean(errors.fullName)}
          aria-describedby={errors.fullName ? "register-name-error" : undefined}
        />
        <FieldMessage id="register-name-error" message={errors.fullName} />
      </div>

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
          aria-describedby={
            errors.email ? "register-email-error" : undefined
          }
        />
        <FieldMessage id="register-email-error" message={errors.email} />
      </div>

      <div className="space-y-2">
        <Label htmlFor="phone">Phone number</Label>
        <Input
          id="phone"
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          placeholder="+20 100 123 4567"
          aria-invalid={Boolean(errors.phone)}
          aria-describedby={
            errors.phone ? "register-phone-error" : undefined
          }
        />
        <FieldMessage id="register-phone-error" message={errors.phone} />
      </div>

      <div className="space-y-2">
        <Label htmlFor="password">Password</Label>
        <PasswordInput
          id="password"
          name="password"
          autoComplete="new-password"
          placeholder="At least 8 characters"
          aria-invalid={Boolean(errors.password)}
          aria-describedby={
            errors.password ? "register-password-error" : undefined
          }
        />
        <FieldMessage
          id="register-password-error"
          message={errors.password}
        />
        {!errors.password && (
          <p className="text-[11px] leading-relaxed text-muted-foreground">
            Use 8+ characters with at least one letter and one number.
          </p>
        )}
      </div>

      <Button
        type="submit"
        disabled={register.isPending}
        className="group h-11 w-full rounded-xl bg-signal text-[15px] font-semibold text-signal-foreground shadow-[0_1px_0_rgba(0,0,0,0.08)] hover:bg-signal/90 focus-visible:ring-signal/40"
      >
        {register.isPending ? (
          <>
            <Loader2 className="size-4 animate-spin" />
            Creating account…
          </>
        ) : (
          <>
            Create account
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
          </>
        )}
      </Button>

      <p className="text-center text-[11px] leading-relaxed text-muted-foreground">
        By continuing, you agree to keep your account details accurate and your
        password private.
      </p>
    </form>
  )
}

function RoleOption({
  value,
  current,
  onSelect,
  icon: Icon,
  title,
  description,
}: {
  value: UserRole
  current: UserRole
  onSelect: (value: UserRole) => void
  icon: typeof UserRound
  title: string
  description: string
}) {
  const selected = current === value

  return (
    <label
      className={cn(
        "relative flex cursor-pointer flex-col gap-3 rounded-2xl border p-3.5 transition-[border-color,background-color,box-shadow]",
        selected
          ? "border-foreground/70 bg-muted/60 shadow-xs"
          : "border-border bg-background hover:border-foreground/25 hover:bg-muted/30",
      )}
    >
      <input
        type="radio"
        name="role"
        value={value}
        checked={selected}
        onChange={() => onSelect(value)}
        className="sr-only"
      />
      <span
        className={cn(
          "grid size-9 place-items-center rounded-xl",
          selected
            ? "bg-foreground text-background"
            : "bg-muted text-muted-foreground",
        )}
      >
        <Icon className="size-[18px]" />
      </span>
      <span>
        <span className="block text-sm font-medium">{title}</span>
        <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">
          {description}
        </span>
      </span>
      <span
        aria-hidden
        className={cn(
          "absolute top-3.5 right-3.5 grid size-4 place-items-center rounded-full border",
          selected ? "border-foreground" : "border-border",
        )}
      >
        {selected && <span className="size-2 rounded-full bg-foreground" />}
      </span>
    </label>
  )
}
