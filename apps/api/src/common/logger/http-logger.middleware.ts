import { Injectable, Logger, type NestMiddleware } from "@nestjs/common";
import type { NextFunction, Response } from "express";
import type { RequestWithId } from "./request-id.middleware";

@Injectable()
export class HttpLoggerMiddleware implements NestMiddleware {
  private logger: Pick<Logger, "log" | "warn" | "error"> = new Logger(
    HttpLoggerMiddleware.name,
  );

  use(req: RequestWithId, res: Response, next: NextFunction): void {
    const startedAt = Date.now();

    res.on("finish", () => {
      const durationMs = Date.now() - startedAt;
      const statusCode = res.statusCode;
      const payload = {
        message: "HTTP request",
        time: new Date().toISOString(),
        requestId: req.requestId,
        method: req.method,
        path: req.originalUrl ?? req.url,
        statusCode,
        durationMs,
        ip: req.ip,
        userAgent: req.headers["user-agent"],
      };

      if (statusCode >= 500) {
        this.logger.error(payload);
        return;
      }

      if (statusCode >= 400) {
        this.logger.warn(payload);
        return;
      }

      this.logger.log(payload);
    });

    next();
  }
}
