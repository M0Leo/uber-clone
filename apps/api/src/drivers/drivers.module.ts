import { Module } from "@nestjs/common";
import { CitiesModule } from "../cities/cities.module";
import { DispatchModule } from "../dispatch/dispatch.module";
import { RealtimeModule } from "../realtime/realtime.module";
import { DriversController } from "./drivers.controller";
import { DriversService } from "./drivers.service";

@Module({
  imports: [CitiesModule, DispatchModule, RealtimeModule],
  controllers: [DriversController],
  providers: [DriversService],
  exports: [DriversService],
})
export class DriversModule {}
