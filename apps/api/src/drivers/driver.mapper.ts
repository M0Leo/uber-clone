import type { Prisma } from "../generated/prisma/client";
import type {
  DriverProfileRow,
  DriverPublicRow,
  DriverRideRow,
} from "./driver.select";
import type {
  ApiPublicUser,
  DriverPublicProfile,
  Payment,
  Place,
  Ride,
  RouteGeometry,
} from "./drivers.types";

function mapRouteGeometry(
  value: Prisma.JsonValue | null,
): RouteGeometry | null {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    value.type !== "LineString" ||
    !Array.isArray(value.coordinates)
  ) {
    return null;
  }

  const coordinates = value.coordinates;

  if (
    !coordinates.every(
      (coordinate) =>
        Array.isArray(coordinate) &&
        coordinate.length === 2 &&
        coordinate.every(
          (point) => typeof point === "number" && Number.isFinite(point),
        ),
    )
  ) {
    return null;
  }

  return {
    type: "LineString",
    coordinates: coordinates as [number, number][],
  };
}

export function mapPlace(
  latitude: Prisma.Decimal,
  longitude: Prisma.Decimal,
  address: string,
): Place {
  return {
    latitude: latitude.toNumber(),
    longitude: longitude.toNumber(),
    address,
  };
}

export function mapPublicUser(user: DriverProfileRow["user"]): ApiPublicUser {
  return {
    id: user.id,
    fullName: user.fullName,
    email: user.email,
    phone: user.phone,
    photoUrl: user.photoUrl,
    role: user.role,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  };
}

export function mapDriverPublicProfile(
  driver: DriverPublicRow,
): DriverPublicProfile {
  return {
    id: driver.id,
    fullName: driver.user.fullName,
    photoUrl: driver.user.photoUrl,
    rating: driver.rating.toFixed(2),
    totalRides: driver.totalRides,
    vehicle: driver.vehicle
      ? {
          make: driver.vehicle.make,
          model: driver.vehicle.model,
          color: driver.vehicle.color,
          plateNumber: driver.vehicle.plateNumber,
        }
      : null,
  };
}

function mapDriverPublicFromRide(
  driver: DriverRideRow["driver"],
): DriverPublicProfile | null {
  if (!driver) {
    return null;
  }

  return mapDriverPublicProfile(driver);
}

export function mapRide(ride: DriverRideRow): Ride {
  return {
    id: ride.id,
    riderId: ride.riderId,
    driverId: ride.driverId,
    status: ride.status,
    pickup: mapPlace(
      ride.pickupLatitude,
      ride.pickupLongitude,
      ride.pickupAddress,
    ),
    dropoff: mapPlace(
      ride.dropoffLatitude,
      ride.dropoffLongitude,
      ride.dropoffAddress,
    ),
    route: mapRouteGeometry(ride.routeGeometry),
    estimatedDistance: ride.estimatedDistance.toFixed(2),
    estimatedDuration: ride.estimatedDuration,
    estimatedFare: ride.estimatedFare.toFixed(2),
    actualDistance: ride.actualDistance?.toFixed(2) ?? null,
    actualDuration: ride.actualDuration,
    finalFare: ride.finalFare?.toFixed(2) ?? null,
    surgeMultiplier: ride.surgeMultiplier.toFixed(2),
    currency: ride.currency,
    requestedAt: ride.requestedAt.toISOString(),
    acceptedAt: ride.acceptedAt?.toISOString() ?? null,
    arrivedAt: ride.arrivedAt?.toISOString() ?? null,
    startedAt: ride.startedAt?.toISOString() ?? null,
    completedAt: ride.completedAt?.toISOString() ?? null,
    cancelledAt: ride.cancelledAt?.toISOString() ?? null,
    cancellationReason: ride.cancellationReason,
    cancelledById: ride.cancelledById,
    rating: ride.rating,
    feedback: ride.feedback,
    rider: mapPublicUser(ride.rider),
    driver: mapDriverPublicFromRide(ride.driver),
    payment: ride.payments[0] ? mapPayment(ride.payments[0]) : null,
    createdAt: ride.createdAt.toISOString(),
    updatedAt: ride.updatedAt.toISOString(),
  };
}

export function mapPayment(
  payment: DriverRideRow["payments"][number],
): Payment {
  return {
    id: payment.id,
    rideId: payment.rideId,
    riderId: payment.riderId,
    driverId: payment.driverId,
    attempt: payment.attempt,
    amount: payment.amount.toFixed(2),
    currency: payment.currency,
    commission: payment.commission.toFixed(2),
    driverEarnings: payment.driverEarnings.toFixed(2),
    method: payment.method,
    status: payment.status,
    stripePaymentIntentId: payment.stripePaymentIntentId,
    failureReason: payment.failureReason,
    processedAt: payment.processedAt?.toISOString() ?? null,
    createdAt: payment.createdAt.toISOString(),
    updatedAt: payment.updatedAt.toISOString(),
  };
}
