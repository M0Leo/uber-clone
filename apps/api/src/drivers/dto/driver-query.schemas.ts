import { z } from "zod";

const isoDateTime = z.iso.datetime({ offset: true });

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

export const rideRequestsQuerySchema = z.object({
  latitude: z.coerce
    .number()
    .min(-90, "Latitude must be between -90 and 90")
    .max(90, "Latitude must be between -90 and 90"),
  longitude: z.coerce
    .number()
    .min(-180, "Longitude must be between -180 and 180")
    .max(180, "Longitude must be between -180 and 180"),
  radiusKm: z.coerce.number().positive().max(20).default(5),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export type RideRequestsQuery = z.infer<typeof rideRequestsQuerySchema>;

const rideStatusSchema = z.enum([
  "REQUESTED",
  "ACCEPTED",
  "IN_PROGRESS",
  "COMPLETED",
  "CANCELLED",
]);

export const driverRidesQuerySchema = paginationQuerySchema.extend({
  status: rideStatusSchema.optional(),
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

export type DriverRidesQuery = z.infer<typeof driverRidesQuerySchema>;

const paymentStatusSchema = z.enum([
  "PENDING",
  "PROCESSING",
  "SUCCEEDED",
  "FAILED",
  "CANCELLED",
  "REFUNDED",
  "PARTIALLY_REFUNDED",
]);

export const earningsQuerySchema = z.object({
  from: isoDateTime.optional(),
  to: isoDateTime.optional(),
  granularity: z.enum(["day", "week", "month"]).default("day"),
  status: paymentStatusSchema.optional(),
});

export type EarningsQuery = z.infer<typeof earningsQuerySchema>;
