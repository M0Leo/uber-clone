import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
} from "@nestjs/common";

import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { Roles } from "../auth/decorators/roles.decorator";
import type { AuthUser } from "../auth/types/auth-user.type";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe";
import {
  createRideSchema,
  estimateRideSchema,
  type CreateRideInput,
  type EstimateRideInput,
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
}
