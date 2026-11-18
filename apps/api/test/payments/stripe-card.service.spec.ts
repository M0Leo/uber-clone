import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("rider Stripe card persistence", () => {
  it("declares saved card fields on User", () => {
    const schema = readFileSync(
      resolve(__dirname, "../../prisma/schema.prisma"),
      "utf8",
    );
    const start = schema.indexOf("model User {");
    const end = schema.indexOf("}", start);
    const userModel = schema.slice(start, end);

    expect(userModel).toContain("stripeCustomerId");
    expect(userModel).toContain("stripePaymentMethodId");
    expect(userModel).toContain("cardBrand");
    expect(userModel).toContain("cardLast4");
  });
});
