import { Module } from "@nestjs/common";
import { CitiesModule } from "../cities/cities.module";
import { RealtimeModule } from "../realtime/realtime.module";
import { RedisModule } from "../redis/redis.module";
import { DispatchScheduler } from "./dispatch.scheduler";
import { DispatchService } from "./dispatch.service";
import { PresenceService } from "./presence.service";

@Module({
  imports: [RedisModule, CitiesModule, RealtimeModule],
  providers: [PresenceService, DispatchService, DispatchScheduler],
  exports: [PresenceService, DispatchService],
})
export class DispatchModule {}
