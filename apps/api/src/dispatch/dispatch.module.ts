import { Module } from "@nestjs/common";
import { CitiesModule } from "../cities/cities.module";
import { RealtimeModule } from "../realtime/realtime.module";
import { RedisModule } from "../redis/redis.module";
import { DispatchService } from "./dispatch.service";
import { PresenceService } from "./presence.service";

@Module({
  imports: [RedisModule, CitiesModule, RealtimeModule],
  providers: [PresenceService, DispatchService],
  exports: [PresenceService, DispatchService],
})
export class DispatchModule {}
