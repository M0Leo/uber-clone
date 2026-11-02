import { NotFoundException } from "@nestjs/common";
import { DevOnlyGuard } from "../../src/common/guards/dev-only.guard";

jest.mock("@nestjs/config", () => ({
  ConfigService: class ConfigService {},
}));

function createGuard(nodeEnv: string | undefined) {
  const config = {
    get: jest.fn().mockReturnValue(nodeEnv),
  };

  return new DevOnlyGuard(config as never);
}

describe("DevOnlyGuard", () => {
  it("allows non-production environments", () => {
    expect(createGuard("development").canActivate()).toBe(true);
    expect(createGuard("test").canActivate()).toBe(true);
    expect(createGuard(undefined).canActivate()).toBe(true);
  });

  it("hides the route in production", () => {
    expect(() => createGuard("production").canActivate()).toThrow(
      NotFoundException,
    );
  });
});
