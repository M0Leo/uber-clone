import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import { CurrentUser } from "../auth/decorators/current-user.decorator";
import { Roles } from "../auth/decorators/roles.decorator";
import type { AuthUser } from "../auth/types/auth-user.type";
import { DevOnlyGuard } from "../common/guards/dev-only.guard";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe";
import type { ApiVehicle } from "../drivers/drivers.types";
import {
  createVehicleSchema,
  type CreateVehicleInput,
} from "./dto/create-vehicle.schema";
import {
  updateVehicleSchema,
  type UpdateVehicleInput,
} from "./dto/update-vehicle.schema";
import { VehiclesService } from "./vehicles.service";

@Controller("drivers/me/vehicle")
export class VehiclesController {
  constructor(private readonly vehiclesService: VehiclesService) {}

  @Post()
  @Roles("DRIVER")
  createVehicle(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createVehicleSchema)) dto: CreateVehicleInput,
  ): Promise<ApiVehicle> {
    return this.vehiclesService.createVehicle(user.id, dto);
  }

  @Get()
  @Roles("DRIVER")
  getVehicle(@CurrentUser() user: AuthUser): Promise<ApiVehicle> {
    return this.vehiclesService.getVehicle(user.id);
  }

  @Patch()
  @Roles("DRIVER")
  updateVehicle(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(updateVehicleSchema)) dto: UpdateVehicleInput,
  ): Promise<ApiVehicle> {
    return this.vehiclesService.updateVehicle(user.id, dto);
  }

  @Post("dev-approve")
  @UseGuards(DevOnlyGuard)
  @Roles("DRIVER")
  approveVehicleForDevelopment(
    @CurrentUser() user: AuthUser,
  ): Promise<ApiVehicle> {
    return this.vehiclesService.approveVehicleForDevelopment(user.id);
  }

  @Delete()
  @HttpCode(HttpStatus.NO_CONTENT)
  @Roles("DRIVER")
  deleteVehicle(@CurrentUser() user: AuthUser): Promise<void> {
    return this.vehiclesService.deleteVehicle(user.id);
  }
}
