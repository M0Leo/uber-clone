import {
  CanActivate,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

@Injectable()
export class DevOnlyGuard implements CanActivate {
  constructor(private readonly configService: ConfigService) {}

  canActivate(): boolean {
    const nodeEnv = this.configService.get<string>("NODE_ENV");
    if (nodeEnv === "production") {
      throw new NotFoundException();
    }

    return true;
  }
}
