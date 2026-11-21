import { RequestIdMiddleware } from "../../../src/common/logger/request-id.middleware";

describe("RequestIdMiddleware", () => {
  function createResponse() {
    const headers: Record<string, string> = {};
    return {
      setHeader: jest.fn((name: string, value: string) => {
        headers[name.toLowerCase()] = value;
      }),
      getHeader: (name: string) => headers[name.toLowerCase()],
    };
  }

  it("uses incoming x-request-id header and exposes it on request and response", () => {
    const middleware = new RequestIdMiddleware();
    const req: any = { headers: { "x-request-id": "req-123" } };
    const res = createResponse();
    const next = jest.fn();

    middleware.use(req, res as any, next);

    expect(req.requestId).toBe("req-123");
    expect(res.setHeader).toHaveBeenCalledWith("x-request-id", "req-123");
    expect(next).toHaveBeenCalledTimes(1);
  });

  it("generates a request id when header is missing", () => {
    const middleware = new RequestIdMiddleware();
    const req: any = { headers: {} };
    const res = createResponse();
    const next = jest.fn();

    middleware.use(req, res as any, next);

    expect(req.requestId).toEqual(expect.any(String));
    expect(req.requestId.length).toBeGreaterThan(0);
    expect(res.setHeader).toHaveBeenCalledWith("x-request-id", req.requestId);
    expect(next).toHaveBeenCalledTimes(1);
  });
});
