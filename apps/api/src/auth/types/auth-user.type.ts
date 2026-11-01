import type { UserRole } from "../../generated/prisma/enums";

export interface JwtPayload {
  sub: string;
  email: string;
  role: UserRole;
  type: "access" | "refresh";
  jti?: string;
}

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
}
