"use client"

import { useState, type FormEvent } from "react"
import { CarFront, Loader2, Pencil, Plus } from "lucide-react"

import { FieldMessage, FormAlert } from "@/components/auth/form-message"
import { Button } from "@/components/ui/button"
import { Card } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useCreateVehicle, useUpdateVehicle } from "@/hooks/use-driver-profile"
import { ApiError } from "@/lib/api-client"
import type { DriverVehicle, VehicleInput } from "@/lib/driver-types"
import { VehicleApprovalBadge } from "./vehicle-approval-badge"

export function VehicleEditor({ vehicle }: { vehicle: DriverVehicle | null }) {
  const createVehicle = useCreateVehicle()
  const updateVehicle = useUpdateVehicle()
  const [isEditing, setIsEditing] = useState(vehicle === null)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [serverError, setServerError] = useState<string | null>(null)
  const mutation = vehicle ? updateVehicle : createVehicle

  function startEditing() {
    setFieldErrors({})
    setServerError(null)
    setIsEditing(true)
  }

  function cancelEditing() {
    setFieldErrors({})
    setServerError(null)
    setIsEditing(false)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFieldErrors({})
    setServerError(null)

    const formData = new FormData(event.currentTarget)
    const input: VehicleInput = {
      make: String(formData.get("make") ?? "").trim(),
      model: String(formData.get("model") ?? "").trim(),
      color: String(formData.get("color") ?? "").trim(),
      plateNumber: String(formData.get("plateNumber") ?? "").trim(),
    }
    const nextErrors: Record<string, string> = {}

    if (!input.make) nextErrors.make = "Make is required"
    if (!input.model) nextErrors.model = "Model is required"
    if (!input.color) nextErrors.color = "Color is required"
    if (!input.plateNumber) {
      nextErrors.plateNumber = "Plate number is required"
    }

    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors)
      return
    }

    try {
      if (vehicle) {
        await updateVehicle.mutateAsync(input)
      } else {
        await createVehicle.mutateAsync(input)
      }

      setIsEditing(false)
    } catch (error) {
      if (error instanceof ApiError) {
        if (Object.keys(error.fieldErrors).length > 0) {
          setFieldErrors(error.fieldErrors)
          return
        }

        setServerError(
          error.message ||
            "You can't change your vehicle during an active ride."
        )
        return
      }

      setServerError(
        error instanceof Error && error.message
          ? error.message
          : "Unable to save your vehicle. Please try again."
      )
    }
  }

  return (
    <Card className="rounded-3xl p-6 sm:p-7">
      <div className="flex items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-muted text-muted-foreground">
            <CarFront aria-hidden="true" className="size-5" />
          </span>
          <div>
            <p className="text-[10px] font-medium tracking-[0.2em] text-muted-foreground uppercase">
              Vehicle
            </p>
            <h2 className="mt-1 text-xl font-medium tracking-[-0.03em]">
              {vehicle
                ? `${vehicle.make} ${vehicle.model}`
                : "Add your vehicle"}
            </h2>
          </div>
        </div>

        {vehicle && !isEditing && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={startEditing}
            className="shrink-0 rounded-lg"
          >
            <Pencil aria-hidden="true" className="size-3.5" />
            Edit vehicle
          </Button>
        )}
      </div>

      {vehicle ? (
        <>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <VehicleApprovalBadge status={vehicle.approvalStatus} />
            <p className="text-xs text-muted-foreground">
              Approval is handled by the Relay team.
            </p>
          </div>

          <dl className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <VehicleDetail label="Make" value={vehicle.make} />
            <VehicleDetail label="Model" value={vehicle.model} />
            <VehicleDetail label="Color" value={vehicle.color} />
            <VehicleDetail label="Plate" value={vehicle.plateNumber} />
          </dl>

          <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
            {approvalCopy(vehicle)}
          </p>
        </>
      ) : (
        <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
          No vehicle on file. Add your vehicle so riders know which car to look
          for.
        </p>
      )}

      {isEditing ? (
        <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
          {vehicle && (
            <div className="rounded-xl border border-amber-500/25 bg-amber-500/5 p-3.5 text-xs leading-relaxed text-amber-900 dark:text-amber-200">
              <p className="font-semibold">Editing resets vehicle approval</p>
              <p className="mt-1">
                Saving resets approval to PENDING and takes you offline. You
                can&apos;t edit your vehicle during an active ride.
              </p>
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <VehicleField
              id="vehicle-make"
              name="make"
              label="Make"
              placeholder="Toyota"
              defaultValue={vehicle?.make}
              error={fieldErrors.make}
            />
            <VehicleField
              id="vehicle-model"
              name="model"
              label="Model"
              placeholder="Corolla"
              defaultValue={vehicle?.model}
              error={fieldErrors.model}
            />
            <VehicleField
              id="vehicle-color"
              name="color"
              label="Color"
              placeholder="White"
              defaultValue={vehicle?.color}
              error={fieldErrors.color}
            />
            <VehicleField
              id="vehicle-plate-number"
              name="plateNumber"
              label="Plate number"
              placeholder="ABC-123"
              defaultValue={vehicle?.plateNumber}
              error={fieldErrors.plateNumber}
            />
          </div>

          <FormAlert message={serverError} />

          <div className="flex flex-wrap gap-2">
            <Button
              type="submit"
              disabled={mutation.isPending}
              className="h-10 rounded-xl bg-signal font-semibold text-signal-foreground hover:bg-signal/90"
            >
              {mutation.isPending ? (
                <>
                  <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                  Saving…
                </>
              ) : vehicle ? (
                "Save vehicle"
              ) : (
                <>
                  <Plus aria-hidden="true" className="size-4" />
                  Add vehicle
                </>
              )}
            </Button>

            {vehicle && (
              <Button
                type="button"
                variant="ghost"
                onClick={cancelEditing}
                disabled={mutation.isPending}
                className="h-10 rounded-xl"
              >
                Cancel
              </Button>
            )}
          </div>
        </form>
      ) : !vehicle ? (
        <Button
          type="button"
          variant="outline"
          onClick={startEditing}
          className="mt-5 h-10 rounded-xl"
        >
          <Plus aria-hidden="true" className="size-4" />
          Add vehicle
        </Button>
      ) : null}
    </Card>
  )
}

function approvalCopy(vehicle: DriverVehicle): string {
  switch (vehicle.approvalStatus) {
    case "APPROVED":
      return "This vehicle is approved. You can go online whenever you're ready."
    case "PENDING":
      return "Vehicle approval is pending. You can't go online until it's approved."
    case "REJECTED":
      return "Your vehicle needs attention. Update the details below or contact support."
  }
}

function VehicleDetail({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-border/70 px-3 py-2.5">
      <dt className="text-[10px] font-medium tracking-[0.1em] text-muted-foreground uppercase">
        {label}
      </dt>
      <dd className="mt-1 truncate text-xs font-semibold">{value}</dd>
    </div>
  )
}

function VehicleField({
  id,
  name,
  label,
  placeholder,
  defaultValue,
  error,
}: {
  id: string
  name: string
  label: string
  placeholder: string
  defaultValue?: string
  error?: string
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        name={name}
        autoComplete="off"
        placeholder={placeholder}
        defaultValue={defaultValue}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : undefined}
      />
      <FieldMessage id={`${id}-error`} message={error ?? ""} />
    </div>
  )
}
