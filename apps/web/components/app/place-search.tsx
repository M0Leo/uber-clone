"use client"

import {
  useEffect,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from "react"
import { Loader2, MapPin, type LucideIcon } from "lucide-react"

import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { searchPlaces } from "@/lib/places-api"
import type { Place } from "@/lib/ride-types"
import { cn } from "@/lib/utils"

interface PlaceSearchProps {
  id: string
  label: string
  placeholder: string
  icon: LucideIcon
  value: Place | null
  onValueChange: (place: Place | null) => void
  onFocus?: () => void
  disabled?: boolean
}

export function PlaceSearch({
  id,
  label,
  placeholder,
  icon: Icon,
  value,
  onValueChange,
  onFocus,
  disabled = false,
}: PlaceSearchProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const [results, setResults] = useState<Place[]>([])
  const [isOpen, setIsOpen] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [hasError, setHasError] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [activeIndex, setActiveIndex] = useState(-1)

  const listboxId = `${id}-results`
  const query = value?.address ?? draft ?? ""
  const canSearch =
    !disabled &&
    query.trim().length >= 3 &&
    !(value !== null && query === value.address)
  const showListbox = isOpen && canSearch

  useEffect(() => {
    if (!canSearch) {
      return
    }

    const trimmed = query.trim()
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      setIsLoading(true)
      setHasError(false)
      setErrorMessage(null)
      setIsOpen(true)

      try {
        const places = await searchPlaces(trimmed, controller.signal)

        if (controller.signal.aborted) {
          return
        }

        setResults(places)
        setActiveIndex(-1)
      } catch (error) {
        if (controller.signal.aborted) {
          return
        }

        setResults([])
        setHasError(true)
        setErrorMessage(
          error instanceof Error && error.message
            ? error.message
            : "Couldn't search places. Try again.",
        )
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false)
        }
      }
    }, 1000)

    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [canSearch, query])

  function handleChange(event: ChangeEvent<HTMLInputElement>): void {
    const nextQuery = event.target.value

    setDraft(nextQuery)
    setResults([])
    setIsOpen(false)
    setIsLoading(false)
    setHasError(false)
    setErrorMessage(null)
    setActiveIndex(-1)

    if (value && nextQuery !== value.address) {
      onValueChange(null)
    }
  }

  function choosePlace(place: Place): void {
    setDraft(null)
    setResults([])
    setIsOpen(false)
    setIsLoading(false)
    setHasError(false)
    setErrorMessage(null)
    setActiveIndex(-1)
    onValueChange(place)
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === "Escape") {
      setIsOpen(false)
      return
    }

    if (!showListbox || results.length === 0) {
      return
    }

    if (event.key === "ArrowDown") {
      event.preventDefault()
      setActiveIndex((index) =>
        index < results.length - 1 ? index + 1 : 0,
      )
      return
    }

    if (event.key === "ArrowUp") {
      event.preventDefault()
      setActiveIndex((index) =>
        index <= 0 ? results.length - 1 : index - 1,
      )
      return
    }

    if (event.key === "Enter" && activeIndex >= 0) {
      const place = results[activeIndex]

      if (place) {
        event.preventDefault()
        choosePlace(place)
      }
    }
  }

  return (
    <div className="relative">
      <Label htmlFor={id} className="sr-only">
        {label}
      </Label>

      <Icon
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />

      <Input
        id={id}
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={showListbox}
        aria-controls={showListbox ? listboxId : undefined}
        aria-activedescendant={
          showListbox && activeIndex >= 0
            ? `${id}-option-${activeIndex}`
            : undefined
        }
        aria-invalid={hasError || undefined}
        autoComplete="off"
        spellCheck={false}
        value={query}
        placeholder={placeholder}
        disabled={disabled}
        className="pr-9 pl-9"
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onFocus={() => {
          onFocus?.()

          if (results.length > 0 && canSearch) {
            setIsOpen(true)
          }
        }}
        onBlur={() => setIsOpen(false)}
      />

      {isLoading && canSearch && (
        <Loader2
          className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 animate-spin text-muted-foreground"
          aria-hidden="true"
        />
      )}

      {showListbox && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={`${label} results`}
          className="absolute z-30 mt-2 max-h-72 w-full overflow-y-auto rounded-xl border border-border bg-popover p-1.5 text-popover-foreground shadow-xl"
        >
          {isLoading ? (
            <div className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
              Searching…
            </div>
          ) : hasError ? (
            <p role="alert" className="px-3 py-2 text-sm text-destructive">
              {errorMessage ?? "Couldn't search places. Try again."}
            </p>
          ) : results.length === 0 ? (
            <p className="px-3 py-2 text-sm text-muted-foreground">
              No places found.
            </p>
          ) : (
            results.map((place, index) => (
              <button
                key={`${place.latitude}-${place.longitude}-${index}`}
                id={`${id}-option-${index}`}
                type="button"
                role="option"
                aria-selected={index === activeIndex}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => choosePlace(place)}
                className={cn(
                  "flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-accent",
                  index === activeIndex && "bg-accent",
                )}
              >
                <MapPin
                  className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <span className="line-clamp-2">{place.address}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  )
}
