import { UnauthorizedException } from "@nestjs/common";
import type { JwtService } from "@nestjs/jwt";
import { createAdapter } from "@socket.io/redis-adapter";
import {
  REALTIME_EVENTS,
  REALTIME_ROOMS,
  type DriverLocationUpdatedPayload,
  type RideOfferClosedPayload,
  type RideOfferPayload,
  type RideSearchingPayload,
  type RideUpdatedPayload,
} from "@repo/shared";
import { authenticateSocketToken } from "../../src/realtime/realtime.auth";
import { RealtimeGateway } from "../../src/realtime/realtime.gateway";

jest.mock("@socket.io/redis-adapter", () => ({
  createAdapter: jest.fn(),
}));

// @nestjs/jwt ships ESM-only; the gateway only needs the class as a DI token.
jest.mock("@nestjs/jwt", () => ({
  JwtService: class JwtService {},
}));

// Unit tests instantiate the gateway directly, so none of these collaborators
// may create a real Redis or Prisma connection.
jest.mock("../../src/prisma/prisma.service", () => ({
  PrismaService: class PrismaService {},
}));

jest.mock("../../src/redis/redis.service", () => ({
  RedisService: class RedisService {},
}));

const riderPayload = {
  sub: "user-1",
  email: "rider@example.com",
  role: "RIDER",
  type: "access",
} as const;

const driverPayload = {
  sub: "user-1",
  email: "driver@example.com",
  role: "DRIVER",
  type: "access",
} as const;

function createJwtServiceMock() {
  return { verifyAsync: jest.fn() };
}

function createPrismaMock() {
  return { driver: { findUnique: jest.fn() } };
}

function createSocket(
  handshake: {
    auth?: Record<string, unknown>;
    headers?: Record<string, unknown>;
  } = {},
) {
  return {
    handshake: {
      auth: handshake.auth ?? {},
      headers: handshake.headers ?? {},
    },
    data: {} as Record<string, unknown>,
    join: jest.fn().mockResolvedValue(undefined),
    emit: jest.fn(),
    disconnect: jest.fn(),
  };
}

function createGateway() {
  const jwtService = createJwtServiceMock();
  const prisma = createPrismaMock();
  const redis = { duplicate: jest.fn() };
  const gateway = new RealtimeGateway(
    jwtService as never,
    prisma as never,
    redis as never,
  );

  return { gateway, jwtService, prisma, redis };
}

function createServerMock() {
  const emit = jest.fn();
  const to = jest.fn().mockReturnValue({ emit });
  const adapter = jest.fn();

  return { server: { to, adapter }, to, emit, adapter };
}

describe("authenticateSocketToken", () => {
  it("returns the identity from a valid access token", async () => {
    const jwtService = createJwtServiceMock();
    jwtService.verifyAsync.mockResolvedValue(riderPayload);

    await expect(
      authenticateSocketToken(jwtService as unknown as JwtService, "access-token"),
    ).resolves.toEqual({
      id: "user-1",
      email: "rider@example.com",
      role: "RIDER",
    });
    expect(jwtService.verifyAsync).toHaveBeenCalledWith("access-token");
  });

  it("rejects a refresh token", async () => {
    const jwtService = createJwtServiceMock();
    jwtService.verifyAsync.mockResolvedValue({
      ...riderPayload,
      type: "refresh",
    });

    await expect(
      authenticateSocketToken(jwtService as unknown as JwtService, "refresh-token"),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("rejects a payload without a subject", async () => {
    const jwtService = createJwtServiceMock();
    jwtService.verifyAsync.mockResolvedValue({ ...riderPayload, sub: undefined });

    await expect(
      authenticateSocketToken(jwtService as unknown as JwtService, "access-token"),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it("rejects a missing token without verifying anything", async () => {
    const jwtService = createJwtServiceMock();

    await expect(
      authenticateSocketToken(jwtService as unknown as JwtService, undefined),
    ).rejects.toThrow("Missing access token");
    expect(jwtService.verifyAsync).not.toHaveBeenCalled();
  });

  it("rejects a token that cannot be verified", async () => {
    const jwtService = createJwtServiceMock();
    jwtService.verifyAsync.mockRejectedValue(new Error("jwt malformed"));

    await expect(
      authenticateSocketToken(jwtService as unknown as JwtService, "malformed"),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});

describe("RealtimeGateway connection", () => {
  it("joins the rider room for a rider access token", async () => {
    const { gateway, jwtService, prisma } = createGateway();
    jwtService.verifyAsync.mockResolvedValue(riderPayload);
    const socket = createSocket({ auth: { token: "access-token" } });

    await gateway.handleConnection(socket as never);

    expect(jwtService.verifyAsync).toHaveBeenCalledWith("access-token");
    expect(socket.join).toHaveBeenCalledWith("rider:user-1");
    expect(socket.join).toHaveBeenCalledWith(REALTIME_ROOMS.driverLocations);
    expect(prisma.driver.findUnique).not.toHaveBeenCalled();
    expect(socket.disconnect).not.toHaveBeenCalled();
  });

  it("accepts a bearer token from the authorization header", async () => {
    const { gateway, jwtService } = createGateway();
    jwtService.verifyAsync.mockResolvedValue(riderPayload);
    const socket = createSocket({
      headers: { authorization: "Bearer header-token" },
    });

    await gateway.handleConnection(socket as never);

    expect(jwtService.verifyAsync).toHaveBeenCalledWith("header-token");
    expect(socket.join).toHaveBeenCalledWith("rider:user-1");
  });

  it("joins the driver room and stores the driver id for a driver", async () => {
    const { gateway, jwtService, prisma } = createGateway();
    jwtService.verifyAsync.mockResolvedValue(driverPayload);
    prisma.driver.findUnique.mockResolvedValue({ id: "driver-1" });
    const socket = createSocket({ auth: { token: "driver-token" } });

    await gateway.handleConnection(socket as never);

    expect(prisma.driver.findUnique).toHaveBeenCalledWith({
      where: { userId: "user-1" },
      select: { id: true },
    });
    expect(socket.join).toHaveBeenNthCalledWith(1, "rider:user-1");
    expect(socket.join).toHaveBeenNthCalledWith(
      2,
      REALTIME_ROOMS.driverLocations,
    );
    expect(socket.join).toHaveBeenNthCalledWith(3, "driver:driver-1");
    expect(socket.data).toMatchObject({ driverId: "driver-1" });
    expect(socket.disconnect).not.toHaveBeenCalled();
  });

  it("emits auth:error and disconnects when authentication fails", async () => {
    const { gateway, jwtService } = createGateway();
    jwtService.verifyAsync.mockRejectedValue(new Error("bad token"));
    const socket = createSocket({ auth: { token: "bad-token" } });

    await gateway.handleConnection(socket as never);

    expect(socket.join).not.toHaveBeenCalled();
    expect(socket.emit).toHaveBeenCalledTimes(1);
    expect(socket.emit.mock.calls[0]?.[0]).toBe("auth:error");
    expect(socket.disconnect).toHaveBeenCalledWith(true);
  });

  it("emits auth:error when no token is supplied", async () => {
    const { gateway } = createGateway();
    const socket = createSocket();

    await gateway.handleConnection(socket as never);

    expect(socket.emit.mock.calls[0]?.[0]).toBe("auth:error");
    expect(socket.disconnect).toHaveBeenCalledWith(true);
  });
});

describe("RealtimeGateway publisher", () => {
  function createPublisher() {
    const { gateway } = createGateway();
    const server = createServerMock();
    gateway.server = server.server as never;

    return { gateway, ...server };
  }

  const offer = { rideId: "ride-1" } as RideOfferPayload;
  const offerClosed = {
    rideId: "ride-1",
    reason: "REJECTED",
  } as RideOfferClosedPayload;
  const searching = { rideId: "ride-1" } as RideSearchingPayload;
  const updated = {
    rideId: "ride-1",
    status: "ACCEPTED",
  } as RideUpdatedPayload;
  const driverLocation = {
    driverId: "driver-1",
    latitude: 30.0,
    longitude: 31.0,
    updatedAt: "2026-11-19T16:00:00.000Z",
    available: true,
  } as DriverLocationUpdatedPayload;

  it("sends ride offers to the driver room", () => {
    const { gateway, to, emit } = createPublisher();

    gateway.emitRideOffer("driver-1", offer);

    expect(to).toHaveBeenCalledWith("driver:driver-1");
    expect(emit).toHaveBeenCalledWith(REALTIME_EVENTS.rideOffer, offer);
  });

  it("sends offer closed events to the driver room", () => {
    const { gateway, to, emit } = createPublisher();

    gateway.emitOfferClosed("driver-1", offerClosed);

    expect(to).toHaveBeenCalledWith("driver:driver-1");
    expect(emit).toHaveBeenCalledWith(REALTIME_EVENTS.offerClosed, offerClosed);
  });

  it("sends searching events to the rider room", () => {
    const { gateway, to, emit } = createPublisher();

    gateway.emitRideSearching("rider-1", searching);

    expect(to).toHaveBeenCalledWith("rider:rider-1");
    expect(emit).toHaveBeenCalledWith(
      REALTIME_EVENTS.rideSearching,
      searching,
    );
  });

  it("broadcasts driver locations to the shared location room", () => {
    const { gateway, to, emit } = createPublisher();

    gateway.emitDriverLocation(driverLocation);

    expect(to).toHaveBeenCalledWith(REALTIME_ROOMS.driverLocations);
    expect(emit).toHaveBeenCalledWith(
      REALTIME_EVENTS.driverLocationUpdated,
      driverLocation,
    );
  });

  it("sends ride updates to both the rider and the assigned driver", () => {
    const { gateway, to, emit } = createPublisher();

    gateway.emitRideUpdated("rider-1", "driver-1", updated);

    expect(to).toHaveBeenNthCalledWith(1, "rider:rider-1");
    expect(to).toHaveBeenNthCalledWith(2, "driver:driver-1");
    expect(emit).toHaveBeenNthCalledWith(
      1,
      REALTIME_EVENTS.rideUpdated,
      updated,
    );
    expect(emit).toHaveBeenNthCalledWith(
      2,
      REALTIME_EVENTS.rideUpdated,
      updated,
    );
  });

  it("does not send a driver copy when there is no driver", () => {
    const { gateway, to, emit } = createPublisher();

    gateway.emitRideUpdated("rider-1", null, updated);

    expect(to).toHaveBeenCalledTimes(1);
    expect(to).toHaveBeenCalledWith("rider:rider-1");
    expect(emit).toHaveBeenCalledWith(REALTIME_EVENTS.rideUpdated, updated);
  });

  it("never throws when the socket server fails to emit", () => {
    const { gateway } = createGateway();
    gateway.server = {
      to: jest.fn(() => {
        throw new Error("socket server unavailable");
      }),
    } as never;

    expect(() => gateway.emitRideOffer("driver-1", offer)).not.toThrow();
    expect(() => gateway.emitRideUpdated("rider-1", "driver-1", updated)).not.toThrow();
  });
});

describe("RealtimeGateway Redis adapter", () => {
  it("installs the Redis adapter on the namespace's root server", async () => {
    const { gateway, redis } = createGateway();
    const adapter = jest.fn();
    const namespace = { to: jest.fn(), server: { adapter } };
    const pub = { quit: jest.fn().mockResolvedValue("OK") };
    const sub = { quit: jest.fn().mockResolvedValue("OK") };
    const redisAdapter = { adapter: "redis" };
    redis.duplicate.mockReturnValueOnce(pub).mockReturnValueOnce(sub);
    jest.mocked(createAdapter).mockReturnValue(redisAdapter as never);

    gateway.afterInit(namespace as never);

    expect(redis.duplicate).toHaveBeenCalledTimes(2);
    expect(createAdapter).toHaveBeenCalledWith(pub, sub);
    expect(adapter).toHaveBeenCalledWith(redisAdapter);

    await gateway.onModuleDestroy();

    expect(pub.quit).toHaveBeenCalledTimes(1);
    expect(sub.quit).toHaveBeenCalledTimes(1);
  });
});
