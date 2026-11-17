import { RidesController } from "../../src/rides/rides.controller";

jest.mock("../../src/rides/rides.service", () => ({
  RidesService: class RidesService {},
}));

function createController() {
  const ridesService = {
    getRide: jest.fn().mockResolvedValue({ id: "ride-1" }),
  };

  return {
    controller: new RidesController(ridesService as never),
    ridesService,
  };
}

describe("RidesController", () => {
  it("returns ride details for the authenticated participant", async () => {
    const { controller, ridesService } = createController();
    const user = {
      id: "rider-1",
      email: "rider@example.com",
      role: "RIDER" as const,
    };

    await expect(controller.getRide(user, "ride-1")).resolves.toEqual({
      id: "ride-1",
    });
    expect(ridesService.getRide).toHaveBeenCalledWith(user, "ride-1");
  });
});
