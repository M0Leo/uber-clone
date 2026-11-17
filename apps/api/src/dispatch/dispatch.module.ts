import { Module } from "@nestjs/common";
import { RealtimeModule } from "../realtime/realtime.module";
import { RedisModule } from "../redis/redis.module";
import { DispatchScheduler } from "./dispatch.scheduler";
import { DispatchService } from "./dispatch.service";
import { DriverLocationService } from "./driver-location.service";

@Module({
  imports: [RedisModule, RealtimeModule],
  providers: [DriverLocationService, DispatchService, DispatchScheduler],
  exports: [DriverLocationService, DispatchService],
})
export class DispatchModule {}
