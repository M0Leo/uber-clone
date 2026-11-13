import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  UseGuards,
} from "@nestjs/common";
import { z } from "zod";
import { DevOnlyGuard } from "../common/guards/dev-only.guard";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe";
import {
  updateDriverLocationSchema,
  type UpdateDriverLocationInput,
} from "../drivers/dto/update-location.schema";
import { DevDispatchService } from "./dev-dispatch.service";

const devPresenceSchema = z.object({
  status: z.enum(["IDLE", "OFFLINE"]),
});

type DevPresenceInput = z.infer<typeof devPresenceSchema>;

@Controller("dev")
@UseGuards(DevOnlyGuard)
export class DevDispatchController {
  constructor(private readonly devDispatchService: DevDispatchService) {}

  @Put("drivers/:driverId/location")
  setLocation(
    @Param("driverId") driverId: string,
    @Body(new ZodValidationPipe(updateDriverLocationSchema))
    dto: UpdateDriverLocationInput,
  ): Promise<{
    driverId: string;
    cityId: string;
    latitude: number;
    longitude: number;
  }> {
    return this.devDispatchService.setLocation(
      driverId,
      dto.latitude,
      dto.longitude,
    );
  }

  @Post("drivers/:driverId/presence")
  @HttpCode(HttpStatus.OK)
  setPresence(
    @Param("driverId") driverId: string,
    @Body(new ZodValidationPipe(devPresenceSchema)) dto: DevPresenceInput,
  ): Promise<{ driverId: string; status: "IDLE" | "OFFLINE" }> {
    return this.devDispatchService.setPresence(driverId, dto.status);
  }

  @Post("dispatch/reset")
  @HttpCode(HttpStatus.OK)
  reset(): Promise<{ deleted: number }> {
    return this.devDispatchService.reset();
  }
}
