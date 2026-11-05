"use client"

import { useEffect, useRef, useState, type FormEvent } from "react"
import { useRouter } from "next/navigation"
import { ArrowRight, CarFront, IdCard, Loader2 } from "lucide-react"

import { AuthLoading } from "@/components/auth/auth-loading"
import { FieldMessage, FormAlert } from "@/components/auth/form-message"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  useCreateDriverProfile,
  useCreateVehicle,
  useDriverProfile,
} from "@/hooks/use-driver-profile"
import { ApiError } from "@/lib/api-client"
import { useAuthStore } from "@/stores/auth-store"

type Step = "license" | "vehicle"

export function OnboardingFlow({ nextPath }: { nextPath: string }) {
  const router = useRouter()
  const user = useAuthStore((state) => state.user)
  const profileQuery = useDriverProfile()
  const createProfile = useCreateDriverProfile()
  const createVehicle = useCreateVehicle()
  const [step, setStep] = useState<Step>("license")
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [serverError, setServerError] = useState<string | null>(null)
  const startedRef = useRef(false)

  useEffect(() => {
    if (!startedRef.current && profileQuery.data) {
      router.replace(nextPath)
    }
  }, [nextPath, profileQuery.data, router])

  function handleApiError(error: unknown, fallback: string) {
    if (error instanceof ApiError) {
      setErrors(error.fieldErrors)

      if (Object.keys(error.fieldErrors).length === 0) {
        setServerError(error.message)
      }

      return
    }

    setServerError(error instanceof Error ? error.message : fallback)
  }

  async function onLicenseSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setServerError(null)

    const formData = new FormData(event.currentTarget)
    const licenseNumber = String(formData.get("licenseNumber") ?? "").trim()

    if (!licenseNumber) {
      setErrors({ licenseNumber: "License number is required" })
      return
    }

    setErrors({})
    startedRef.current = true

    try {
      await createProfile.mutateAsync({ licenseNumber })
      setStep("vehicle")
    } catch (error) {
      handleApiError(error, "Unable to save your license. Please try again.")
    }
  }

  async function onVehicleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setServerError(null)

    const formData = new FormData(event.currentTarget)
    const input = {
      make: String(formData.get("make") ?? "").trim(),
      model: String(formData.get("model") ?? "").trim(),
      color: String(formData.get("color") ?? "").trim(),
      plateNumber: String(formData.get("plateNumber") ?? "").trim(),
    }
    const nextErrors: Record<string, string> = {}

    if (!input.make) nextErrors.make = "Make is required"
    if (!input.model) nextErrors.model = "Model is required"
    if (!input.color) nextErrors.color = "Color is required"
    if (!input.plateNumber) nextErrors.plateNumber = "Plate number is required"

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors)
      return
    }

    setErrors({})
    startedRef.current = true

    try {
      await createVehicle.mutateAsync(input)
      router.push(nextPath)
    } catch (error) {
      handleApiError(error, "Unable to save your vehicle. Please try again.")
    }
  }

  if (profileQuery.isLoading) {
    return <AuthLoading compact label="Loading your driver profile" />
  }

  if (!user) {
    return null
  }

  return (
    <Card className="mx-auto w-full max-w-xl rounded-3xl p-6 sm:p-8">
      <div className="flex items-center justify-between gap-4">
        <div>
          <p className="text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
            Driver setup
          </p>
          <h1 className="mt-2 text-2xl font-medium tracking-[-0.03em]">
            {step === "license" ? "Add your license" : "Add your vehicle"}
          </h1>
        </div>
        <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-muted text-muted-foreground">
          {step === "license" ? (
            <IdCard className="size-5" />
          ) : (
            <CarFront className="size-5" />
          )}
        </span>
      </div>

      <dl className="mt-6 divide-y divide-border rounded-2xl border border-border px-4 text-sm">
        <div className="flex items-center justify-between gap-4 py-3">
          <dt className="text-muted-foreground">Account</dt>
          <dd className="truncate text-right">{user.fullName}</dd>
        </div>
        <div className="flex items-center justify-between gap-4 py-3">
          <dt className="text-muted-foreground">Email</dt>
          <dd className="truncate text-right">{user.email}</dd>
        </div>
        <div className="flex items-center justify-between gap-4 py-3">
          <dt className="text-muted-foreground">Phone</dt>
          <dd className="text-right">{user.phone}</dd>
        </div>
      </dl>

      <div className="mt-6">
        <FormAlert message={serverError} />
      </div>

      {step === "license" ? (
        <form onSubmit={onLicenseSubmit} noValidate className="mt-5 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="licenseNumber">License number</Label>
            <Input
              id="licenseNumber"
              name="licenseNumber"
              autoComplete="off"
              placeholder="Enter your driver's license number"
              aria-invalid={Boolean(errors.licenseNumber)}
              aria-describedby={
                errors.licenseNumber ? "license-number-error" : undefined
              }
            />
            <FieldMessage
              id="license-number-error"
              message={errors.licenseNumber}
            />
          </div>

          <Button
            type="submit"
            disabled={createProfile.isPending}
            className="h-11 w-full rounded-xl bg-signal text-[15px] font-semibold text-signal-foreground hover:bg-signal/90"
          >
            {createProfile.isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Saving…
              </>
            ) : (
              <>
                Continue
                <ArrowRight className="size-4" />
              </>
            )}
          </Button>
        </form>
      ) : (
        <form onSubmit={onVehicleSubmit} noValidate className="mt-5 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="make">Make</Label>
              <Input
                id="make"
                name="make"
                autoComplete="off"
                placeholder="Toyota"
                aria-invalid={Boolean(errors.make)}
                aria-describedby={errors.make ? "make-error" : undefined}
              />
              <FieldMessage id="make-error" message={errors.make} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="model">Model</Label>
              <Input
                id="model"
                name="model"
                autoComplete="off"
                placeholder="Corolla"
                aria-invalid={Boolean(errors.model)}
                aria-describedby={errors.model ? "model-error" : undefined}
              />
              <FieldMessage id="model-error" message={errors.model} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="color">Color</Label>
              <Input
                id="color"
                name="color"
                autoComplete="off"
                placeholder="White"
                aria-invalid={Boolean(errors.color)}
                aria-describedby={errors.color ? "color-error" : undefined}
              />
              <FieldMessage id="color-error" message={errors.color} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="plateNumber">Plate number</Label>
              <Input
                id="plateNumber"
                name="plateNumber"
                autoComplete="off"
                placeholder="ABC-123"
                aria-invalid={Boolean(errors.plateNumber)}
                aria-describedby={
                  errors.plateNumber ? "plate-number-error" : undefined
                }
              />
              <FieldMessage
                id="plate-number-error"
                message={errors.plateNumber}
              />
            </div>
          </div>

          <Button
            type="submit"
            disabled={createVehicle.isPending}
            className="h-11 w-full rounded-xl bg-signal text-[15px] font-semibold text-signal-foreground hover:bg-signal/90"
          >
            {createVehicle.isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Saving…
              </>
            ) : (
              <>
                Finish setup
                <ArrowRight className="size-4" />
              </>
            )}
          </Button>

          <Button
            type="button"
            variant="ghost"
            onClick={() => router.push(nextPath)}
            className="w-full"
          >
            Skip for now
          </Button>
        </form>
      )}
    </Card>
  )
}
