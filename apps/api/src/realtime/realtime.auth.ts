import { UnauthorizedException } from "@nestjs/common";
import type { JwtService } from "@nestjs/jwt";
import type { JwtPayload } from "../auth/types/auth-user.type";
import type { UserRole } from "../generated/prisma/enums";

export interface RealtimeAuthUser {
  id: string;
  email: string;
  role: UserRole;
}

export async function authenticateSocketToken(
  jwtService: JwtService,
  token?: string | null,
): Promise<RealtimeAuthUser> {
  if (!token) {
    throw new UnauthorizedException("Missing access token");
  }

  let payload: JwtPayload;

  try {
    payload = await jwtService.verifyAsync<JwtPayload>(token);
  } catch {
    throw new UnauthorizedException("Invalid access token");
  }

  if (payload.type !== "access" || !payload.sub) {
    throw new UnauthorizedException("Invalid access token");
  }

  return { id: payload.sub, email: payload.email, role: payload.role };
}
