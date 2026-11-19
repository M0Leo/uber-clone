import { io } from "socket.io-client";

import { createRide, rateRide } from "./api.mjs";
import { socketOptions } from "./http.mjs";

const EVENT_RIDE_UPDATED = "ride:updated";
const COMPLETION_TIMEOUT_MS = 90_000;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export class RiderBot {
  constructor({ config, client, metrics, identity }) {
    this.config = config;
    this.client = client;
    this.metrics = metrics;
    this.identity = identity;
    this.socket = undefined;
    this.timer = undefined;
    this.activeRideId = undefined;
    this.running = false;
  }

  async start() {
    this.running = true;
    this.socket = io(
      this.config.wsUrl,
      socketOptions({ token: this.identity.token }),
    );

    this.socket.on("connect", () => {
      this.metrics.increment("socket.rider.connected");
      this.metrics.event("socket.rider.connect", {
        index: this.identity.index,
      });
    });

    this.socket.on("disconnect", () => {
      this.metrics.increment("socket.rider.disconnected");
    });

    this.socket.on("connect_error", (error) => {
      this.metrics.increment("socket.rider.error");
      this.metrics.event("socket.rider.error", {
        index: this.identity.index,
        message: error?.message ?? String(error),
      });
    });

    this.scheduleNext(0);
  }

  scheduleNext(delay) {
    if (!this.running) return;

    this.timer = setTimeout(() => {
      void this.runOnce().finally(() => {
        this.scheduleNext(this.config.rideIntervalMs);
      });
    }, delay);
  }

  async runOnce() {
    if (this.activeRideId) return;

    try {
      const ride = await createRide(
        this.client,
        this.config.drivers + this.identity.index,
        this.identity.token,
        this.config,
      );

      if (!ride?.id) return;
      this.activeRideId = ride.id;
      this.metrics.increment("ride.requested");
      this.metrics.event("ride.requested", {
        index: this.identity.index,
        rideId: ride.id,
      });

      const completed = await this.waitForCompletion(
        ride.id,
        COMPLETION_TIMEOUT_MS,
      );

      if (completed) {
        this.metrics.increment("ride.rider.completed");
        await this.rate(ride.id);
      } else {
        this.metrics.increment("ride.not_completed");
      }
    } catch (error) {
      this.metrics.increment("ride.rider.error");
      this.metrics.event("ride.rider.error", {
        index: this.identity.index,
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      this.activeRideId = undefined;
    }
  }

  waitForCompletion(rideId, timeoutMs) {
    return new Promise((resolve) => {
      let cleanup = () => {};

      const handler = (payload) => {
        if (payload?.rideId !== rideId) return;

        if (payload.status === "COMPLETED") {
          cleanup();
          resolve(true);
        } else if (payload.status === "CANCELLED") {
          cleanup();
          resolve(false);
        }
      };

      const timer = setTimeout(() => {
        cleanup();
        resolve(false);
      }, timeoutMs);

      cleanup = () => {
        clearTimeout(timer);
        this.socket?.off(EVENT_RIDE_UPDATED, handler);
      };

      this.socket?.on(EVENT_RIDE_UPDATED, handler);
    });
  }

  async rate(rideId) {
    try {
      await rateRide(
        this.client,
        this.config.drivers + this.identity.index,
        this.identity.token,
        rideId,
        5,
      );
      this.metrics.increment("ride.rated");
    } catch {
      this.metrics.increment("ride.rate.error");
    }
  }

  async stop() {
    this.running = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
    if (this.socket) {
      this.socket.disconnect();
      this.socket = undefined;
    }
    await sleep(0);
  }
}
