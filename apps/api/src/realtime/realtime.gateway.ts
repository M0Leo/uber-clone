import { Logger, UnauthorizedException, type OnModuleDestroy } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import {
  type OnGatewayConnection,
  type OnGatewayDisconnect,
  type OnGatewayInit,
  WebSocketGateway,
  WebSocketServer,
} from "@nestjs/websockets";
import {
  REALTIME_EVENTS,
  REALTIME_NAMESPACE,
  REALTIME_ROOMS,
  type DriverLocationUpdatedPayload,
  type PaymentUpdatedPayload,
  type RideOfferClosedPayload,
  type RideOfferPayload,
  type RideSearchingPayload,
  type RideUpdatedPayload,
} from "@repo/shared";
import { createAdapter } from "@socket.io/redis-adapter";
import type { Namespace, Socket } from "socket.io";
import { PrismaService } from "../prisma/prisma.service";
import { RedisService } from "../redis/redis.service";
import { authenticateSocketToken } from "./realtime.auth";

const AUTH_ERROR_EVENT = "auth:error";

@WebSocketGateway({
  namespace: REALTIME_NAMESPACE,
  cors: {
    origin: process.env.WEB_ORIGIN ?? "http://localhost:3000",
    credentials: true,
  },
})
export class RealtimeGateway
  implements
    OnGatewayInit,
    OnGatewayConnection,
    OnGatewayDisconnect,
    OnModuleDestroy
{
  @WebSocketServer()
  server: Namespace;

  private readonly logger = new Logger(RealtimeGateway.name);
  private pubClient?: ReturnType<RedisService["duplicate"]>;
  private subClient?: ReturnType<RedisService["duplicate"]>;

  constructor(
    private readonly jwtService: JwtService,
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  afterInit(server: Namespace): void {
    const pubClient = this.redis.duplicate();
    const subClient = this.redis.duplicate();
    this.pubClient = pubClient;
    this.subClient = subClient;
    server.server.adapter(createAdapter(pubClient, subClient));
  }

  async handleConnection(socket: Socket): Promise<void> {
    try {
      const token = this.extractToken(socket);
      const user = await authenticateSocketToken(this.jwtService, token);

      await socket.join(`rider:${user.id}`);
      await socket.join(REALTIME_ROOMS.driverLocations);

      if (user.role === "DRIVER") {
        const driver = await this.prisma.driver.findUnique({
          where: { userId: user.id },
          select: { id: true },
        });

        if (driver) {
          await socket.join(`driver:${driver.id}`);
          socket.data.driverId = driver.id;
        }
      }
    } catch (error) {
      if (!(error instanceof UnauthorizedException)) {
        this.logger.error(
          "Unexpected error while authenticating a realtime socket",
          error instanceof Error ? error.stack : undefined,
        );
      }

      socket.emit(AUTH_ERROR_EVENT, {
        message:
          error instanceof UnauthorizedException
            ? error.message
            : "Unauthorized",
      });
      socket.disconnect(true);
    }
  }

  handleDisconnect(_socket: Socket): void {
    // Socket.IO removes the socket from its rooms on disconnect.
  }

  emitRideOffer(driverId: string, offer: RideOfferPayload): void {
    this.emitToRoom(`driver:${driverId}`, REALTIME_EVENTS.rideOffer, offer);
  }

  emitOfferClosed(
    driverId: string,
    payload: RideOfferClosedPayload,
  ): void {
    this.emitToRoom(
      `driver:${driverId}`,
      REALTIME_EVENTS.offerClosed,
      payload,
    );
  }

  emitRideSearching(riderId: string, payload: RideSearchingPayload): void {
    this.emitToRoom(
      `rider:${riderId}`,
      REALTIME_EVENTS.rideSearching,
      payload,
    );
  }

  emitRideUpdated(
    riderId: string,
    driverId: string | null,
    payload: RideUpdatedPayload,
  ): void {
    this.emitToRoom(`rider:${riderId}`, REALTIME_EVENTS.rideUpdated, payload);

    if (driverId) {
      this.emitToRoom(
        `driver:${driverId}`,
        REALTIME_EVENTS.rideUpdated,
        payload,
      );
    }
  }

  emitDriverLocation(payload: DriverLocationUpdatedPayload): void {
    this.emitToRoom(
      REALTIME_ROOMS.driverLocations,
      REALTIME_EVENTS.driverLocationUpdated,
      payload,
    );
  }

  emitPaymentUpdated(
    riderId: string,
    driverId: string | null,
    payload: PaymentUpdatedPayload,
  ): void {
    this.emitToRoom(
      `rider:${riderId}`,
      REALTIME_EVENTS.paymentUpdated,
      payload,
    );

    if (driverId) {
      this.emitToRoom(
        `driver:${driverId}`,
        REALTIME_EVENTS.paymentUpdated,
        payload,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    const clients = [this.pubClient, this.subClient].filter(
      (client): client is ReturnType<RedisService["duplicate"]> =>
        client !== undefined,
    );
    this.pubClient = undefined;
    this.subClient = undefined;

    await Promise.allSettled(clients.map((client) => client.quit()));
  }

  private extractToken(socket: Socket): string | undefined {
    const authToken = socket.handshake?.auth?.token;

    if (typeof authToken === "string" && authToken.length > 0) {
      return authToken;
    }

    const authorization = socket.handshake?.headers?.authorization;

    if (
      typeof authorization === "string" &&
      authorization.startsWith("Bearer ")
    ) {
      const token = authorization.slice("Bearer ".length).trim();
      return token.length > 0 ? token : undefined;
    }

    return undefined;
  }

  /**
   * Realtime events are advisory: a stale/failed socket must never make a
   * committed dispatch operation fail.
   */
  private emitToRoom(room: string, event: string, payload: unknown): void {
    try {
      this.server.to(room).emit(event, payload);
    } catch (error) {
      this.logger.warn(
        `Failed to emit ${event} to ${room}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }
}
