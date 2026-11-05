"use client"

import { useState, type FormEvent } from "react"
import { IdCard, Loader2, Pencil } from "lucide-react"

import { FieldMessage, FormAlert } from "@/components/auth/form-message"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useUpdateDriverLicense } from "@/hooks/use-driver-profile"
import { ApiError } from "@/lib/api-client"

export function LicenseEditor({ licenseNumber }: { licenseNumber: string }) {
  const updateLicense = useUpdateDriverLicense()
  const [isEditing, setIsEditing] = useState(false)
  const [draft, setDraft] = useState(licenseNumber)
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [serverError, setServerError] = useState<string | null>(null)

  function startEditing() {
    setDraft(licenseNumber)
    setFieldError(null)
    setServerError(null)
    setIsEditing(true)
  }

  function cancelEditing() {
    setDraft(licenseNumber)
    setFieldError(null)
    setServerError(null)
    setIsEditing(false)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFieldError(null)
    setServerError(null)

    const nextLicense = draft.trim()

    if (!nextLicense) {
      setFieldError("License number is required")
      return
    }

    try {
      await updateLicense.mutateAsync({ licenseNumber: nextLicense })
      setIsEditing(false)
    } catch (error) {
      if (error instanceof ApiError && error.fieldErrors.licenseNumber) {
        setFieldError(error.fieldErrors.licenseNumber)
        return
      }

      setServerError(
        error instanceof Error && error.message
          ? error.message
          : "Unable to save your license. Please try again."
      )
    }
  }

  return (
    <Card className="rounded-3xl p-6 sm:p-7">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-muted text-muted-foreground">
            <IdCard aria-hidden="true" className="size-5" />
          </span>
          <div>
            <p className="text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
              Driver license
            </p>
            <h2 className="mt-1 text-xl font-medium tracking-[-0.03em]">
              License & verification
            </h2>
          </div>
        </div>

        {!isEditing && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={startEditing}
            className="shrink-0 rounded-lg"
          >
            <Pencil aria-hidden="true" className="size-3.5" />
            Edit license
          </Button>
        )}
      </div>

      {isEditing ? (
        <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="license-number">License number</Label>
            <Input
              id="license-number"
              name="licenseNumber"
              autoComplete="off"
              autoFocus
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              aria-invalid={Boolean(fieldError)}
              aria-describedby={fieldError ? "license-number-error" : undefined}
            />
            <FieldMessage
              id="license-number-error"
              message={fieldError ?? ""}
            />
          </div>

          <FormAlert message={serverError} />

          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              disabled={updateLicense.isPending}
              className="h-10 rounded-xl bg-signal font-semibold text-signal-foreground hover:bg-signal/90"
            >
              {updateLicense.isPending ? (
                <>
                  <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                  Saving…
                </>
              ) : (
                "Save license"
              )}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={cancelEditing}
              disabled={updateLicense.isPending}
              className="h-10 rounded-xl"
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <dl className="mt-5 divide-y divide-border border-y border-border text-sm">
          <div className="flex items-center justify-between gap-4 py-3.5">
            <dt className="text-muted-foreground">License number</dt>
            <dd className="font-medium tracking-[0.02em]">{licenseNumber}</dd>
          </div>
        </dl>
      )}
    </Card>
  )
}
