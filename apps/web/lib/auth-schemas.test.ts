import { describe, expect, it } from "vitest"
import { loginSchema, registerSchema } from "./auth-schemas"

describe("loginSchema", () => {
  it("accepts a valid email and a non-empty password", () => {
    const result = loginSchema.safeParse({
      email: "mona@example.com",
      password: "Ride1234",
    })

    expect(result.success).toBe(true)
  })

  it("rejects an invalid email address", () => {
    const result = loginSchema.safeParse({
      email: "not-an-email",
      password: "Ride1234",
    })

    expect(result.success).toBe(false)
    expect(result.error?.issues[0]).toMatchObject({
      path: ["email"],
      message: "Enter a valid email address",
    })
  })
})

describe("registerSchema", () => {
  const valid = {
    fullName: "Mona Hassan",
    email: "mona@example.com",
    phone: "+201001234567",
    password: "Ride1234",
    role: "RIDER" as const,
  }

  it("accepts a complete registration", () => {
    expect(registerSchema.safeParse(valid).success).toBe(true)
  })

  it("requires a password with at least one letter and one number", () => {
    const result = registerSchema.safeParse({ ...valid, password: "onlyletters" })

    expect(result.success).toBe(false)
    expect(result.error?.issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: ["password"],
          message: "Password must contain at least one number",
        }),
      ]),
    )
  })

  it("requires a valid phone number", () => {
    const result = registerSchema.safeParse({ ...valid, phone: "12" })

    expect(result.success).toBe(false)
    expect(result.error?.issues[0]).toMatchObject({ path: ["phone"] })
  })

  it("only allows rider or driver accounts", () => {
    const result = registerSchema.safeParse({ ...valid, role: "ADMIN" })

    expect(result.success).toBe(false)
  })
})
