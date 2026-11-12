import { Injectable, OnModuleDestroy } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { randomUUID } from "node:crypto";
import Redis from "ioredis";

const DEFAULT_REDIS_URL = "redis://localhost:6379";

const UNLOCK_SCRIPT = `
if redis.call("GET", KEYS[1]) == ARGV[1] then
  return redis.call("DEL", KEYS[1])
end
return 0
`;

@Injectable()
export class RedisService implements OnModuleDestroy {
  readonly client: Redis;

  constructor(configService: ConfigService) {
    this.client = new Redis(
      configService.get<string>("REDIS_URL") ?? DEFAULT_REDIS_URL,
    );
  }

  duplicate(): Redis {
    return this.client.duplicate();
  }

  async tryLock(key: string, ttlMs: number): Promise<string | null> {
    const token = randomUUID();
    const result = await this.client.set(key, token, "PX", ttlMs, "NX");

    return result === "OK" ? token : null;
  }

  async unlock(key: string, token: string): Promise<void> {
    await this.client.eval(UNLOCK_SCRIPT, 1, key, token);
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.quit();
  }
}
