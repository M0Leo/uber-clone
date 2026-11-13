import { Module } from "@nestjs/common";
import { CitiesModule } from "../cities/cities.module";
import { DispatchModule } from "../dispatch/dispatch.module";
import { RedisModule } from "../redis/redis.module";
import { DevDispatchController } from "./dev-dispatch.controller";
import { DevDispatchService } from "./dev-dispatch.service";

@Module({
  imports: [CitiesModule, DispatchModule, RedisModule],
  controllers: [DevDispatchController],
  providers: [DevDispatchService],
})
export class DevModule {}
