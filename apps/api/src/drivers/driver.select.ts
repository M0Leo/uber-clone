import type { Prisma } from "../generated/prisma/client";
import { userPublicSelect } from "../users/user.select";

export const driverProfileInclude = {
  user: { select: userPublicSelect },
  vehicle: true,
} satisfies Prisma.DriverInclude;

export const driverPublicInclude = {
  user: {
    select: {
      id: true,
      fullName: true,
      photoUrl: true,
    },
  },
  vehicle: {
    select: {
      make: true,
      model: true,
      color: true,
      plateNumber: true,
    },
  },
} satisfies Prisma.DriverInclude;

export const driverRideInclude = {
  rider: { select: userPublicSelect },
  driver: { include: driverPublicInclude },
  payments: {
    orderBy: { createdAt: "desc" },
    take: 1,
  },
} satisfies Prisma.RideInclude;

export type DriverProfileRow = Prisma.DriverGetPayload<{
  include: typeof driverProfileInclude;
}>;

export type DriverPublicRow = Prisma.DriverGetPayload<{
  include: typeof driverPublicInclude;
}>;

export type DriverRideRow = Prisma.RideGetPayload<{
  include: typeof driverRideInclude;
}>;
