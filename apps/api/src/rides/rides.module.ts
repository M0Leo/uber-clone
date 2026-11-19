import { Module } from "@nestjs/common";

import { DispatchModule } from "../dispatch/dispatch.module";
import { PaymentsModule } from "../payments/payments.module";
import { RealtimeModule } from "../realtime/realtime.module";
import { RidesController } from "./rides.controller";
import { RidesService } from "./rides.service";
import { RoutingService } from "./routing.service";

@Module({
  imports: [DispatchModule, PaymentsModule, RealtimeModule],
  controllers: [RidesController],
  providers: [RidesService, RoutingService],
})
export class RidesModule {}
