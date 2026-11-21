import { Logger } from "@nestjs/common";
import { HttpLoggerMiddleware } from "../../../src/common/logger/http-logger.middleware";

describe("HttpLoggerMiddleware", () => {
  function createResponse(statusCode = 200) {
    const listeners: Record<string, () => void> = {};
    return {
      statusCode,
      on: jest.fn((event: string, cb: () => void) => {
        listeners[event] = cb;
      }),
      emitFinish() {
        listeners.finish?.();
      },
    };
  }

  it("logs method, path, status, duration, requestId, ip, user-agent, and time on finish", () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-11-21T12:00:00.000Z"));

    const logger = { log: jest.fn(), error: jest.fn(), warn: jest.fn() } as unknown as Logger;
    const middleware = new HttpLoggerMiddleware();
    (middleware as any).logger = logger;
    const req: any = {
      method: "GET",
      originalUrl: "/rides/123?expand=true",
      requestId: "req-123",
      ip: "127.0.0.1",
      headers: { "user-agent": "jest" },
    };
    const res = createResponse(200);
    const next = jest.fn();

    middleware.use(req, res as any, next);
    jest.advanceTimersByTime(42);
    res.emitFinish();

    expect(next).toHaveBeenCalledTimes(1);
    expect(logger.log).toHaveBeenCalledTimes(1);
    expect(logger.log).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "HTTP request",
        requestId: "req-123",
        method: "GET",
        path: "/rides/123?expand=true",
        statusCode: 200,
        durationMs: 42,
        ip: "127.0.0.1",
        userAgent: "jest",
        time: "2026-11-21T12:00:00.042Z",
      }),
    );

    jest.useRealTimers();
  });

  it("logs server errors at error level with request id", () => {
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-11-21T12:00:00.000Z"));

    const logger = { log: jest.fn(), error: jest.fn(), warn: jest.fn() } as unknown as Logger;
    const middleware = new HttpLoggerMiddleware();
    (middleware as any).logger = logger;
    const req: any = {
      method: "POST",
      originalUrl: "/rides",
      requestId: "req-err",
      ip: "127.0.0.1",
      headers: { "user-agent": "jest" },
    };
    const res = createResponse(500);
    const next = jest.fn();

    middleware.use(req, res as any, next);
    res.emitFinish();

    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        message: "HTTP request",
        requestId: "req-err",
        method: "POST",
        path: "/rides",
        statusCode: 500,
      }),
    );
    expect(logger.log).not.toHaveBeenCalled();

    jest.useRealTimers();
  });
});
