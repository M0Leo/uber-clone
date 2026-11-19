import http from "node:http";
import { performance } from "node:perf_hooks";

export class ApiError extends Error {
  constructor(status, body, pathname) {
    const message =
      body && typeof body === "object" && "message" in body
        ? String(body.message)
        : `Request failed with ${status}`;
    super(`${message} (${pathname})`);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

export function socketOptions({ token }) {
  return {
    auth: { token },
    transports: ["websocket", "polling"],
    reconnection: true,
    reconnectionDelay: 500,
    reconnectionDelayMax: 5_000,
    randomizationFactor: 0.3,
  };
}

export class HttpClient {
  constructor({ baseUrl, timeoutMs = 10_000, metrics }) {
    this.baseUrl = String(baseUrl).replace(/\/+$/, "");
    this.timeoutMs = timeoutMs;
    this.metrics = metrics;
  }

  async request(method, pathname, options = {}) {
    const {
      token,
      body,
      metric = "http.request",
      label = pathname,
    } = options;

    const started = performance.now();
    const url = new URL(`${this.baseUrl}${pathname}`);
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const headers = {
      Accept: "application/json",
      Connection: "close",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(payload ? { "Content-Type": "application/json" } : {}),
    };

    try {
      const response = await new Promise((resolve, reject) => {
        const request = http.request(
          {
            hostname: url.hostname,
            port: url.port || 80,
            path: `${url.pathname}${url.search}`,
            method,
            headers,
            timeout: this.timeoutMs,
            agent: false,
          },
          (res) => {
            const chunks = [];
            res.on("data", (chunk) => chunks.push(chunk));
            res.on("end", () =>
              resolve({
                status: res.statusCode ?? 0,
                text: Buffer.concat(chunks).toString("utf8"),
              }),
            );
          },
        );

        request.on("timeout", () =>
          request.destroy(new Error(`Request timed out: ${label}`)),
        );
        request.on("error", reject);
        if (payload) request.write(payload);
        request.end();
      });

      const data = response.text
        ? parseBody(response.text)
        : undefined;

      if (response.status < 200 || response.status >= 300) {
        this.metrics?.increment(`${metric}.error`);
        this.metrics?.event("http.error", {
          label,
          status: response.status,
        });
        throw new ApiError(response.status, data, pathname);
      }

      this.metrics?.increment(`${metric}.success`);
      return { status: response.status, data };
    } catch (error) {
      if (!(error instanceof ApiError)) {
        this.metrics?.increment(`${metric}.error`);
        this.metrics?.event("http.exception", {
          label,
          message: error instanceof Error ? error.message : String(error),
        });
      }
      throw error;
    } finally {
      this.metrics?.recordLatency(metric, performance.now() - started);
    }
  }
}

function parseBody(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
