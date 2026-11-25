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
  Query,
} from "@nestjs/common";

import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { Roles } from "../auth/decorators/roles.decorator";
import type { AuthUser } from "../auth/types/auth-user.type";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe";
import {
  acceptRideSchema,
  arrivalRouteSchema,
  completeRideSchema,
  createRideSchema,
  declineRideOfferSchema,
  estimateRideSchema,
  rateRideSchema,
  rideHistoryQuerySchema,
  updateRideFareSchema,
  type AcceptRideInput,
  type ArrivalRouteInput,
  type CompleteRideInput,
  type CreateRideInput,
  type DeclineRideOfferInput,
  type EstimateRideInput,
  type RateRideInput,
  type RideHistoryQuery,
  type UpdateRideFareInput,
} from "./dto/ride.schemas";
import { RidesService } from "./rides.service";
import type {
  ActiveRideResponse,
  ArrivalRouteResponse,
  DriverLocationResponse,
  FareEstimate,
  NearbyDriversResponse,
  RideCompletionResponse,
} from "./rides.types";
import type { Paginated, Rating, Ride } from "../drivers/drivers.types";

@Controller("rides")
export class RidesController {
  constructor(private readonly ridesService: RidesService) {}

  @Post("estimate")
  @HttpCode(HttpStatus.OK)
  @Roles("RIDER")
  estimate(
    @Body(new ZodValidationPipe(estimateRideSchema)) dto: EstimateRideInput,
  ): Promise<FareEstimate> {
    return this.ridesService.estimate(dto);
  }

  @Post()
  @Roles("RIDER")
  createRide(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createRideSchema)) dto: CreateRideInput,
  ): Promise<Ride> {
    return this.ridesService.createRide(user.id, dto);
  }

  @Get()
  @Roles("RIDER")
  getRideHistory(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(rideHistoryQuerySchema))
    query: RideHistoryQuery,
  ): Promise<Paginated<Ride>> {
    return this.ridesService.getRideHistory(user.id, query);
  }

  @Get("active")
  @Roles("RIDER", "DRIVER")
  getActiveRide(@CurrentUser() user: AuthUser): Promise<ActiveRideResponse> {
    return this.ridesService.getActiveRide(user);
  }

  @Get(":rideId")
  getRide(
    @CurrentUser() user: AuthUser,
    @Param("rideId", new ParseUUIDPipe()) rideId: string,
  ): Promise<Ride> {
    return this.ridesService.getRide(user, rideId);
  }

  @Post(":rideId/rating")
  @HttpCode(HttpStatus.CREATED)
  @Roles("RIDER")
  rateRide(
    @CurrentUser() user: AuthUser,
    @Param("rideId", new ParseUUIDPipe()) rideId: string,
    @Body(new ZodValidationPipe(rateRideSchema)) dto: RateRideInput,
  ): Promise<Rating> {
    return this.ridesService.rateRide(user.id, rideId, dto);
  }

  @Get(":rideId/rating")
  getRideRating(
    @CurrentUser() user: AuthUser,
    @Param("rideId", new ParseUUIDPipe()) rideId: string,
  ): Promise<Rating> {
    return this.ridesService.getRideRating(user, rideId);
  }

  @Get(":rideId/driver-location")
  @Roles("RIDER")
  getDriverLocation(
    @CurrentUser() user: AuthUser,
    @Param("rideId", new ParseUUIDPipe()) rideId: string,
  ): Promise<DriverLocationResponse> {
    return this.ridesService.getDriverLocation(user.id, rideId);
  }

  @Post(":rideId/arrival-route")
  @HttpCode(HttpStatus.OK)
  @Roles("DRIVER")
  getArrivalRoute(
    @CurrentUser() user: AuthUser,
    @Param("rideId", new ParseUUIDPipe()) rideId: string,
    @Body(new ZodValidationPipe(arrivalRouteSchema)) dto: ArrivalRouteInput,
  ): Promise<ArrivalRouteResponse> {
    return this.ridesService.getArrivalRoute(user.id, rideId, dto);
  }

  @Get(":rideId/nearby-drivers")
  @Roles("RIDER")
  getNearbyDrivers(
    @CurrentUser() user: AuthUser,
    @Param("rideId", new ParseUUIDPipe()) rideId: string,
  ): Promise<NearbyDriversResponse> {
    return this.ridesService.getNearbyDrivers(user.id, rideId);
  }

  @Post(":rideId/retry-dispatch")
  @HttpCode(HttpStatus.OK)
  @Roles("RIDER")
  retryDispatch(
    @CurrentUser() user: AuthUser,
    @Param("rideId", new ParseUUIDPipe()) rideId: string,
  ): Promise<ActiveRideResponse> {
    return this.ridesService.retryDispatch(user.id, rideId);
  }

  @Post(":rideId/decline")
  @HttpCode(HttpStatus.OK)
  @Roles("DRIVER")
  declineOffer(
    @CurrentUser() user: AuthUser,
    @Param("rideId", new ParseUUIDPipe()) rideId: string,
    @Body(new ZodValidationPipe(declineRideOfferSchema))
    dto: DeclineRideOfferInput,
  ): Promise<void> {
    return this.ridesService.declineOffer(user.id, rideId, dto.reason);
  }

  @Post(":rideId/accept")
  @HttpCode(HttpStatus.OK)
  @Roles("DRIVER")
  acceptRide(
    @CurrentUser() user: AuthUser,
    @Param("rideId", new ParseUUIDPipe()) rideId: string,
    @Body(new ZodValidationPipe(acceptRideSchema)) dto: AcceptRideInput,
  ): Promise<Ride> {
    return this.ridesService.acceptRide(user.id, rideId, dto.expectedFare);
  }

  @Post(":rideId/arrive")
  @HttpCode(HttpStatus.OK)
  @Roles("DRIVER")
  arriveRide(
    @CurrentUser() user: AuthUser,
    @Param("rideId", new ParseUUIDPipe()) rideId: string,
  ): Promise<Ride> {
    return this.ridesService.arriveRide(user.id, rideId);
  }

  @Post(":rideId/start")
  @HttpCode(HttpStatus.OK)
  @Roles("DRIVER")
  startRide(
    @CurrentUser() user: AuthUser,
    @Param("rideId", new ParseUUIDPipe()) rideId: string,
  ): Promise<Ride> {
    return this.ridesService.startRide(user.id, rideId);
  }

  @Post(":rideId/complete")
  @HttpCode(HttpStatus.OK)
  @Roles("DRIVER")
  completeRide(
    @CurrentUser() user: AuthUser,
    @Param("rideId", new ParseUUIDPipe()) rideId: string,
    @Body(new ZodValidationPipe(completeRideSchema)) dto: CompleteRideInput,
  ): Promise<RideCompletionResponse> {
    return this.ridesService.completeRide(user.id, rideId, dto);
  }

  @Patch(":rideId/fare")
  @Roles("RIDER")
  updateFare(
    @CurrentUser() user: AuthUser,
    @Param("rideId", new ParseUUIDPipe()) rideId: string,
    @Body(new ZodValidationPipe(updateRideFareSchema)) dto: UpdateRideFareInput,
  ): Promise<Ride> {
    return this.ridesService.updateFare(user.id, rideId, dto);
  }

  @Post(":rideId/cancel")
  @HttpCode(HttpStatus.OK)
  @Roles("RIDER", "DRIVER")
  cancelRide(
    @CurrentUser() user: AuthUser,
    @Param("rideId", new ParseUUIDPipe()) rideId: string,
  ): Promise<Ride> {
    return this.ridesService.cancelRide(user, rideId);
  }
}
