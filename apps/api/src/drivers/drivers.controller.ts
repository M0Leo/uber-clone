import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from "@nestjs/common";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { Roles } from "../auth/decorators/roles.decorator";
import type { AuthUser } from "../auth/types/auth-user.type";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe";
import type {
  DriverLocation,
  DriverOfferResponse,
  DriverProfile,
  DriverPublicProfile,
  EarningsSummary,
  Paginated,
  Rating,
  Ride,
  RideRequestSummary,
} from "./drivers.types";
import { DriversService } from "./drivers.service";
import {
  createDriverSchema,
  type CreateDriverInput,
} from "./dto/create-driver.schema";
import {
  driverRidesQuerySchema,
  earningsQuerySchema,
  paginationQuerySchema,
  rideRequestsQuerySchema,
  type DriverRidesQuery,
  type EarningsQuery,
  type PaginationQuery,
  type RideRequestsQuery,
} from "./dto/driver-query.schemas";
import {
  updateDriverLocationSchema,
  type UpdateDriverLocationInput,
} from "./dto/update-location.schema";
import {
  updateDriverStatusSchema,
  type UpdateDriverStatusInput,
} from "./dto/update-status.schema";
import {
  updateDriverSchema,
  type UpdateDriverInput,
} from "./dto/update-driver.schema";

@Controller("drivers")
export class DriversController {
  constructor(private readonly driversService: DriversService) {}

  @Post()
  @Roles("DRIVER")
  createProfile(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createDriverSchema)) dto: CreateDriverInput,
  ): Promise<DriverProfile> {
    return this.driversService.createProfile(user.id, dto);
  }

  @Get("me")
  @Roles("DRIVER")
  getMyProfile(@CurrentUser() user: AuthUser): Promise<DriverProfile> {
    return this.driversService.getMyProfile(user.id);
  }

  @Patch("me")
  @Roles("DRIVER")
  updateProfile(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(updateDriverSchema)) dto: UpdateDriverInput,
  ): Promise<DriverProfile> {
    return this.driversService.updateProfile(user.id, dto);
  }

  @Patch("me/status")
  @Roles("DRIVER")
  updateStatus(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(updateDriverStatusSchema))
    dto: UpdateDriverStatusInput,
  ): Promise<DriverProfile> {
    return this.driversService.updateStatus(user.id, dto);
  }

  @Put("me/location")
  @Roles("DRIVER")
  updateLocation(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(updateDriverLocationSchema))
    dto: UpdateDriverLocationInput,
  ): Promise<DriverLocation> {
    return this.driversService.updateLocation(user.id, dto);
  }

  @Post("me/heartbeat")
  @HttpCode(HttpStatus.OK)
  @Roles("DRIVER")
  heartbeat(@CurrentUser() user: AuthUser): Promise<{ status: string }> {
    return this.driversService.heartbeat(user.id);
  }

  @Get("me/ride-requests")
  @Roles("DRIVER")
  getRideRequests(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(rideRequestsQuerySchema))
    query: RideRequestsQuery,
  ): Promise<Paginated<RideRequestSummary>> {
    return this.driversService.getRideRequests(user.id, query);
  }

  @Get("me/rides")
  @Roles("DRIVER")
  getMyRides(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(driverRidesQuerySchema))
    query: DriverRidesQuery,
  ): Promise<Paginated<Ride>> {
    return this.driversService.getMyRides(user.id, query);
  }

  @Get("me/earnings")
  @Roles("DRIVER")
  getEarnings(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(earningsQuerySchema)) query: EarningsQuery,
  ): Promise<EarningsSummary> {
    return this.driversService.getEarnings(user.id, query);
  }

  @Get("me/ratings")
  @Roles("DRIVER")
  getMyRatings(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(paginationQuerySchema))
    query: PaginationQuery,
  ): Promise<Paginated<Rating>> {
    return this.driversService.getMyRatings(user.id, query);
  }

  @Get("me/offer")
  @Roles("DRIVER")
  getCurrentOffer(@CurrentUser() user: AuthUser): Promise<DriverOfferResponse> {
    return this.driversService.getCurrentOffer(user.id);
  }

  @Get(":driverId")
  getPublicProfile(
    @Param("driverId", new ParseUUIDPipe()) driverId: string,
  ): Promise<DriverPublicProfile> {
    return this.driversService.getPublicProfile(driverId);
  }

  @Get(":driverId/ratings")
  getDriverRatings(
    @Param("driverId", new ParseUUIDPipe()) driverId: string,
    @Query(new ZodValidationPipe(paginationQuerySchema))
    query: PaginationQuery,
  ): Promise<Paginated<Rating>> {
    return this.driversService.getDriverRatings(driverId, query);
  }
}
