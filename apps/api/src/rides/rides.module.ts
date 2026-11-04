import { Module } from "@nestjs/common";

import { RidesController } from "./rides.controller";
import { RidesService } from "./rides.service";
import { RoutingService } from "./routing.service";

@Module({
  controllers: [RidesController],
  providers: [RidesService, RoutingService],
})
export class RidesModule {}
