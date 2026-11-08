import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"
import { PaginationControls } from "./pagination-controls"

describe("PaginationControls", () => {
  it("shows the page count and disables previous on the first page", () => {
    render(
      <PaginationControls
        page={1}
        totalPages={2}
        onPrevious={vi.fn()}
        onNext={vi.fn()}
      />
    )

    expect(screen.getByText("Page 1 of 2")).toBeVisible()
    expect(screen.getByRole("button", { name: "Previous" })).toBeDisabled()
    expect(screen.getByRole("button", { name: "Next" })).toBeEnabled()
  })

  it("calls the next handler from the first page", async () => {
    const user = userEvent.setup()
    const onNext = vi.fn()
    render(
      <PaginationControls
        page={1}
        totalPages={2}
        onPrevious={vi.fn()}
        onNext={onNext}
      />
    )

    await user.click(screen.getByRole("button", { name: "Next" }))

    expect(onNext).toHaveBeenCalledOnce()
  })

  it("disables next on the last page", () => {
    render(
      <PaginationControls
        page={2}
        totalPages={2}
        onPrevious={vi.fn()}
        onNext={vi.fn()}
      />
    )

    expect(screen.getByRole("button", { name: "Next" })).toBeDisabled()
  })

  it("renders no controls when there are no pages", () => {
    const { container } = render(
      <PaginationControls
        page={1}
        totalPages={0}
        onPrevious={vi.fn()}
        onNext={vi.fn()}
      />
    )

    expect(container).toBeEmptyDOMElement()
  })
})
