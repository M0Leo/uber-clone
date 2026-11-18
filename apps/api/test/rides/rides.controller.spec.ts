import { RidesController } from "../../src/rides/rides.controller";

jest.mock("../../src/rides/rides.service", () => ({
  RidesService: class RidesService {},
}));

function createController() {
  const ridesService = {
    getRide: jest.fn().mockResolvedValue({ id: "ride-1" }),
    rateRide: jest.fn().mockResolvedValue({ id: "rating-1" }),
    getRideRating: jest.fn().mockResolvedValue({ id: "rating-1" }),
    getArrivalRoute: jest.fn().mockResolvedValue({ route: null }),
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

  it("rates a completed ride for the authenticated rider", async () => {
    const { controller, ridesService } = createController();
    const user = {
      id: "rider-1",
      email: "rider@example.com",
      role: "RIDER" as const,
    };
    const dto = { rating: 5, feedback: "Great trip" };

    await expect(
      controller.rateRide(user, "ride-1", dto),
    ).resolves.toEqual({ id: "rating-1" });
    expect(ridesService.rateRide).toHaveBeenCalledWith(
      "rider-1",
      "ride-1",
      dto,
    );
  });

  it("returns the ride rating for an authorized participant", async () => {
    const { controller, ridesService } = createController();
    const user = {
      id: "rider-1",
      email: "rider@example.com",
      role: "RIDER" as const,
    };

    await expect(
      controller.getRideRating(user, "ride-1"),
    ).resolves.toEqual({ id: "rating-1" });
    expect(ridesService.getRideRating).toHaveBeenCalledWith(user, "ride-1");
  });

  it("delegates the arrival route to the assigned driver's service", async () => {
    const { controller, ridesService } = createController();
    const user = {
      id: "driver-user-1",
      email: "driver@example.com",
      role: "DRIVER" as const,
    };
    const location = { latitude: 30, longitude: 31.2 };

    await expect(
      controller.getArrivalRoute(user, "ride-1", location),
    ).resolves.toEqual({ route: null });
    expect(ridesService.getArrivalRoute).toHaveBeenCalledWith(
      "driver-user-1",
      "ride-1",
      location,
    );
  });
});
