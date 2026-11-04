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
} from "@nestjs/common";

import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { Roles } from "../auth/decorators/roles.decorator";
import type { AuthUser } from "../auth/types/auth-user.type";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe";
import {
  createRideSchema,
  estimateRideSchema,
  updateRideFareSchema,
  type CreateRideInput,
  type EstimateRideInput,
  type UpdateRideFareInput,
} from "./dto/ride.schemas";
import { RidesService } from "./rides.service";
import type { ActiveRideResponse, FareEstimate } from "./rides.types";
import type { Ride } from "../drivers/drivers.types";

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

  @Get("active")
  @Roles("RIDER", "DRIVER")
  getActiveRide(@CurrentUser() user: AuthUser): Promise<ActiveRideResponse> {
    return this.ridesService.getActiveRide(user);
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
  @Roles("RIDER")
  cancelRide(
    @CurrentUser() user: AuthUser,
    @Param("rideId", new ParseUUIDPipe()) rideId: string,
  ): Promise<Ride> {
    return this.ridesService.cancelRide(user.id, rideId);
  }
}
