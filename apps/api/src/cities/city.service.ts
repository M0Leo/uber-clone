import { Injectable } from "@nestjs/common";
import { DomainException } from "../common/exceptions/domain.exception";
import { PrismaService } from "../prisma/prisma.service";

export interface CityMatch {
  id: string;
  slug: string;
  name: string;
}

@Injectable()
export class CityService {
  constructor(private readonly prisma: PrismaService) {}

  async resolve(
    latitude: number,
    longitude: number,
  ): Promise<CityMatch | null> {
    const rows = await this.prisma.$queryRaw<CityMatch[]>`
      SELECT "id", "slug", "name"
      FROM "City"
      WHERE ST_Covers(
        "boundary",
        ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography
      )
      ORDER BY ST_Area("boundary") ASC
      LIMIT 1
    `;
    return rows[0] ?? null;
  }

  async require(latitude: number, longitude: number): Promise<CityMatch> {
    const city = await this.resolve(latitude, longitude);
    if (!city) {
      throw new DomainException(
        422,
        "CITY_NOT_SUPPORTED",
        "This location is outside our service areas",
      );
    }
    return city;
  }
}
