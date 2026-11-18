import { z } from "zod";

export const placeSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  address: z.string().trim().min(1).max(500),
});

const rideRouteShape = {
  pickup: placeSchema,
  dropoff: placeSchema,
};

function hasDifferentCoordinates(value: {
  pickup: z.infer<typeof placeSchema>;
  dropoff: z.infer<typeof placeSchema>;
}): boolean {
  return (
    value.pickup.latitude !== value.dropoff.latitude ||
    value.pickup.longitude !== value.dropoff.longitude
  );
}

export const estimateRideSchema = z
  .object(rideRouteShape)
  .refine(hasDifferentCoordinates, {
    message: "Pickup and dropoff must differ",
    path: ["dropoff"],
  });

export const createRideSchema = z
  .object({
    ...rideRouteShape,
    paymentMethod: z.enum(["CASH", "STRIPE"]),
    fare: z.number().int().min(1).max(1_000_000).optional(),
  })
  .refine(hasDifferentCoordinates, {
    message: "Pickup and dropoff must differ",
    path: ["dropoff"],
  });

export const arrivalRouteSchema = z.object({
  latitude: placeSchema.shape.latitude,
  longitude: placeSchema.shape.longitude,
});

export const updateRideFareSchema = z.object({
  fare: z.number().int().min(1).max(1_000_000),
});

export const acceptRideSchema = z.object({
  expectedFare: z.number().positive(),
});

export const completeRideSchema = z.object({
  actualDistance: z
    .string()
    .regex(/^\d+\.\d{2}$/, "Use a positive distance with two decimals")
    .refine((value) => Number(value) > 0, "Distance must be positive"),
  actualDuration: z.number().int().min(1),
});

export const declineRideOfferSchema = z.object({
  reason: z.enum(["REJECTED", "EXPIRED"]),
});

export const rateRideSchema = z.object({
  rating: z.number().int().min(1).max(5),
  feedback: z.string().trim().max(1_000).optional(),
});

const isoDateTime = z.iso.datetime({ offset: true });

export const rideHistoryQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z
    .enum(["REQUESTED", "ACCEPTED", "IN_PROGRESS", "COMPLETED", "CANCELLED"])
    .optional(),
  from: isoDateTime.optional(),
  to: isoDateTime.optional(),
  sort: z
    .string()
    .regex(
      /^(requestedAt|createdAt|status)(:(asc|desc))?$/,
      "Sort must be requestedAt, createdAt, or status, optionally followed by :asc or :desc",
    )
    .default("requestedAt:desc"),
});

export type EstimateRideInput = z.infer<typeof estimateRideSchema>;
export type CreateRideInput = z.infer<typeof createRideSchema>;
export type ArrivalRouteInput = z.infer<typeof arrivalRouteSchema>;
export type AcceptRideInput = z.infer<typeof acceptRideSchema>;
export type UpdateRideFareInput = z.infer<typeof updateRideFareSchema>;
export type CompleteRideInput = z.infer<typeof completeRideSchema>;
export type DeclineRideOfferInput = z.infer<typeof declineRideOfferSchema>;
export type RateRideInput = z.infer<typeof rateRideSchema>;
export type RideHistoryQuery = z.infer<typeof rideHistoryQuerySchema>;
