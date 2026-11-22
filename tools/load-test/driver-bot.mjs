import { io } from "socket.io-client";

import {
  acceptRide,
  arriveRide,
  completeRide,
  declineRide,
  startRide,
  updateDriverLocation,
} from "./api.mjs";
import { positionFor } from "./geo.mjs";
import { socketOptions } from "./http.mjs";

const EVENT_OFFER = "ride:offer";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const jitter = (max) => Math.floor(Math.random() * Math.max(1, max));

export class DriverBot {
  constructor({ config, client, metrics, identity }) {
    this.config = config;
    this.client = client;
    this.metrics = metrics;
    this.identity = identity;
    this.socket = undefined;
    this.locationTimer = undefined;
    this.activeRideId = undefined;
    this.seenOffers = new Set();
  }

  async start() {
    this.socket = io(
      this.config.wsUrl,
      socketOptions({ token: this.identity.token }),
    );

    this.socket.on("connect", () => {
      this.metrics.increment("socket.driver.connected");
      this.metrics.event("socket.driver.connect", {
        index: this.identity.index,
      });
    });

    this.socket.on("disconnect", () => {
      this.metrics.increment("socket.driver.disconnected");
    });

    this.socket.on("connect_error", (error) => {
      this.metrics.increment("socket.driver.error");
      this.metrics.event("socket.driver.error", {
        index: this.identity.index,
        message: error?.message ?? String(error),
      });
    });

    this.socket.on(EVENT_OFFER, (offer) => {
      //void this.handleOffer(offer);
    });

    await this.updateLocation();
    this.locationTimer = setInterval(
      () => void this.updateLocation(),
      this.config.locationIntervalMs,
    );
  }

  async updateLocation() {
    const position = positionFor(
      this.identity.index,
      this.config,
      Date.now(),
    );

    try {
      await updateDriverLocation(
        this.client,
        this.identity.index,
        this.identity.token,
        position.latitude,
        position.longitude,
      );
      this.metrics.increment("bot.driver.location.ok");
    } catch {
      this.metrics.increment("bot.driver.location.error");
    }
  }

  async handleOffer(offer) {
    if (!offer?.rideId) return;
    if (this.seenOffers.has(offer.rideId)) return;
    this.seenOffers.add(offer.rideId);
    if (this.seenOffers.size > 500) {
      this.seenOffers.delete(this.seenOffers.values().next().value);
    }

    this.metrics.increment("ride.offer.received");
    this.metrics.event("ride.offer", {
      index: this.identity.index,
      rideId: offer.rideId,
    });

    if (this.activeRideId) {
      try {
        await declineRide(
          this.client,
          this.identity.index,
          this.identity.token,
          offer.rideId,
        );
        this.metrics.increment("ride.offer.declined.busy");
      } catch {
        this.metrics.increment("ride.decline.error");
      }
      return;
    }

    this.activeRideId = offer.rideId;

    try {
      await sleep(jitter(this.config.offerJitterMs));
      const expectedFare = Number(offer.fare);
      if (!Number.isFinite(expectedFare)) {
        throw new Error(`Invalid offer fare: ${offer.fare}`);
      }

      await acceptRide(
        this.client,
        this.identity.index,
        this.identity.token,
        offer.rideId,
        expectedFare,
      );
      this.metrics.increment("ride.accepted");
      this.metrics.event("ride.accepted", {
        index: this.identity.index,
        rideId: offer.rideId,
      });

      await sleep(150 + jitter(250));
      await arriveRide(
        this.client,
        this.identity.index,
        this.identity.token,
        offer.rideId,
      );

      await sleep(150 + jitter(250));
      await startRide(
        this.client,
        this.identity.index,
        this.identity.token,
        offer.rideId,
      );
      this.metrics.increment("ride.started");

      await sleep(300 + jitter(500));
      await completeRide(
        this.client,
        this.identity.index,
        this.identity.token,
        offer.rideId,
      );
      this.metrics.increment("ride.completed");
      this.metrics.event("ride.completed", {
        index: this.identity.index,
        rideId: offer.rideId,
      });
    } catch (error) {
      this.metrics.increment("ride.driver.error");
      this.metrics.event("ride.driver.error", {
        index: this.identity.index,
        rideId: offer.rideId,
        message: error instanceof Error ? error.message : String(error),
      });
    } finally {
      this.activeRideId = undefined;
    }
  }

  async stop() {
    if (this.locationTimer) {
      clearInterval(this.locationTimer);
      this.locationTimer = undefined;
    }

    if (this.socket) {
      this.socket.disconnect();
      this.socket = undefined;
    }
  }
}
