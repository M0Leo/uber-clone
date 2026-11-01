import type { Prisma } from "../generated/prisma/client";

export const userPublicSelect = {
  id: true,
  fullName: true,
  email: true,
  phone: true,
  photoUrl: true,
  role: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.UserSelect;

export type PublicUser = Prisma.UserGetPayload<{ select: typeof userPublicSelect }>;
