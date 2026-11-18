import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const schema = readFileSync(
  resolve(__dirname, "../../prisma/schema.prisma"),
  "utf8"
);

function modelBody(name: string): string {
  return schema.match(new RegExp(`model ${name}\\s*\\{([\\s\\S]*?)\\n\\}`))?.[1] ?? "";
}

describe("Stripe Connect schema", () => {
  it("exposes connected-account fields and a transfer id", () => {
    const driver = modelBody("Driver");
    const payment = modelBody("Payment");

    expect(driver).toMatch(/stripeAccountId\s+String\?\s+@unique/);
    expect(driver).toMatch(/chargesEnabled\s+Boolean\s+@default\(false\)/);
    expect(driver).toMatch(/payoutsEnabled\s+Boolean\s+@default\(false\)/);
    expect(driver).toMatch(/detailsSubmitted\s+Boolean\s+@default\(false\)/);
    expect(payment).toMatch(/stripeTransferId\s+String\?/);
  });
});
