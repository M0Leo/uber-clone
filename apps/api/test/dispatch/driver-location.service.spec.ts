import { DRIVER_LOCATION_KEY } from "../../src/dispatch/dispatch.constants";
import { DriverLocationService } from "../../src/dispatch/driver-location.service";

jest.mock("../../src/redis/redis.service", () => ({
  RedisService: class RedisService {},
}));

function createService() {
  const client = {
    call: jest.fn(),
    geoadd: jest.fn(),
    zrem: jest.fn(),
    del: jest.fn(),
  };
  const service = new DriverLocationService({ client } as never);

  return { service, client };
}

describe("DriverLocationService", () => {
  it("upserts a driver into the global GEO index", async () => {
    const { service, client } = createService();

    await service.upsert("driver-1", 30.0444, 31.2357);

    expect(client.geoadd).toHaveBeenCalledWith(
      DRIVER_LOCATION_KEY,
      31.2357,
      30.0444,
      "driver-1",
    );
  });

  it("removes a driver from the global GEO index", async () => {
    const { service, client } = createService();

    await service.remove("driver-1");

    expect(client.zrem).toHaveBeenCalledWith(DRIVER_LOCATION_KEY, "driver-1");
  });

  it("searches the global index within 3km and maps distances", async () => {
    const { service, client } = createService();
    client.call.mockResolvedValue([
      ["driver-1", "1.25"],
      ["driver-2", "2.5"],
    ]);

    const result = await service.nearby(30.0444, 31.2357, 10);

    expect(client.call).toHaveBeenCalledWith(
      "GEOSEARCH",
      DRIVER_LOCATION_KEY,
      "FROMLONLAT",
      31.2357,
      30.0444,
      "BYRADIUS",
      3,
      "km",
      "ASC",
      "COUNT",
      10,
      "WITHDIST",
    );
    expect(result).toEqual([
      { driverId: "driver-1", distanceKm: 1.25 },
      { driverId: "driver-2", distanceKm: 2.5 },
    ]);
  });

  it("returns an empty list when Redis has no matches", async () => {
    const { service, client } = createService();
    client.call.mockResolvedValue(null);

    await expect(service.nearby(30, 31, 10)).resolves.toEqual([]);
  });

  it("clears only the global location key", async () => {
    const { service, client } = createService();

    await service.clear();

    expect(client.del).toHaveBeenCalledWith(DRIVER_LOCATION_KEY);
  });
});
