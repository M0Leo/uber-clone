import { DomainException } from "../../src/common/exceptions/domain.exception";
import { CityService } from "../../src/cities/city.service";

jest.mock("../../src/prisma/prisma.service", () => ({
  PrismaService: class PrismaService {},
}));

function createPrismaMock() {
  return {
    $queryRaw: jest.fn(),
  };
}

function createService() {
  const prisma = createPrismaMock();
  const service = new CityService(prisma as never);
  return { prisma, service };
}

function querySql(call: unknown[]): string {
  return (call[0] as readonly string[]).join("?");
}

const cairo = { id: "city-1", slug: "cairo", name: "Cairo" };

describe("CityService", () => {
  describe("resolve", () => {
    it("returns the smallest city containing the point", async () => {
      const { prisma, service } = createService();
      prisma.$queryRaw.mockResolvedValue([cairo]);

      await expect(service.resolve(30.0444, 31.2357)).resolves.toEqual(cairo);

      expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
      const [strings, ...params] = prisma.$queryRaw.mock.calls[0] as [
        readonly string[],
        ...unknown[],
      ];
      const sql = strings.join("?");

      expect(sql).toContain('FROM "City"');
      expect(sql).toContain("ST_Covers(");
      expect(sql).toContain('"boundary"');
      expect(sql).toContain(
        "ST_SetSRID(ST_MakePoint(?, ?), 4326)::geography",
      );
      expect(sql).toContain('ORDER BY ST_Area("boundary") ASC');
      expect(sql).toContain("LIMIT 1");
      // ST_MakePoint takes longitude before latitude.
      expect(params).toEqual([31.2357, 30.0444]);
    });

    it("returns null when no city covers the point", async () => {
      const { prisma, service } = createService();
      prisma.$queryRaw.mockResolvedValue([]);

      await expect(service.resolve(0, 0)).resolves.toBeNull();
    });
  });

  describe("require", () => {
    it("returns the matching city inside a service area", async () => {
      const { prisma, service } = createService();
      prisma.$queryRaw.mockResolvedValue([cairo]);

      await expect(service.require(30.0444, 31.2357)).resolves.toEqual(cairo);
    });

    it("throws CITY_NOT_SUPPORTED outside every service area", async () => {
      const { prisma, service } = createService();
      prisma.$queryRaw.mockResolvedValue([]);
      const promise = service.require(0, 0);

      await expect(promise).rejects.toBeInstanceOf(DomainException);
      await expect(promise).rejects.toMatchObject({
        response: expect.objectContaining({
          statusCode: 422,
          code: "CITY_NOT_SUPPORTED",
          message: "This location is outside our service areas",
        }),
      });
    });
  });
});
