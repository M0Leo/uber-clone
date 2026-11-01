import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService, type JwtSignOptions } from "@nestjs/jwt";
import * as argon2 from "argon2";
import { randomUUID } from "node:crypto";
import type { ChangePasswordInput } from "./dto/change-password.schema";
import type { LoginInput } from "./dto/login.schema";
import type { RegisterInput } from "./dto/register.schema";
import type { UpdateProfileInput } from "./dto/update-profile.schema";
import type { JwtPayload } from "./types/auth-user.type";
import type { PublicUser } from "../users/user.select";
import { UsersService } from "../users/users.service";

const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 2 ** 16,
  timeCost: 3,
  parallelism: 1,
} as const;

/**
 * A real argon2 hash used when the account does not exist so that login
 * failures take roughly the same amount of time and do not leak which emails
 * are registered.
 */
const DUMMY_PASSWORD_HASH =
  "$argon2id$v=19$m=65536,p=1,t=3$sS5TxNwTtf5bAKfRqw46iw$7NEf0o+3pE3FXmBfxMSu2dH+da7jNnqBQMw5HQeKYHc";

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  tokenType: "Bearer";
  expiresIn: string;
  user: PublicUser;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly usersService: UsersService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async register(dto: RegisterInput): Promise<AuthResponse> {
    const [emailOwner, phoneOwner] = await Promise.all([
      this.usersService.findByEmail(dto.email),
      this.usersService.findByPhone(dto.phone),
    ]);

    if (emailOwner) {
      throw new ConflictException("Email is already registered");
    }

    if (phoneOwner) {
      throw new ConflictException("Phone number is already registered");
    }

    const password = await this.hash(dto.password);
    let user: PublicUser;

    try {
      user = await this.usersService.create({
        fullName: dto.fullName,
        email: dto.email,
        phone: dto.phone,
        password,
        role: dto.role,
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException("Email or phone number is already registered");
      }

      throw error;
    }

    return this.issueTokens(user);
  }

  async login(dto: LoginInput): Promise<AuthResponse> {
    const user = await this.usersService.findByEmail(dto.email);
    const passwordMatches = await argon2
      .verify(user?.password ?? DUMMY_PASSWORD_HASH, dto.password)
      .catch(() => false);

    if (!user || !passwordMatches) {
      throw new UnauthorizedException("Invalid email or password");
    }

    return this.issueTokens(user);
  }

  /**
   * Verifies the refresh token, checks it against the hash stored for the user
   * (so logout/rotation invalidates old tokens), then rotates the token pair.
   */
  async refresh(refreshToken: string): Promise<AuthResponse> {
    let payload: JwtPayload;

    try {
      payload = await this.jwtService.verifyAsync<JwtPayload>(refreshToken, {
        secret: this.getRefreshSecret(),
      });
    } catch {
      throw new UnauthorizedException("Invalid or expired refresh token");
    }

    if (payload.type !== "refresh" || !payload.sub) {
      throw new UnauthorizedException("Invalid refresh token");
    }

    const user = await this.usersService.findById(payload.sub);

    if (!user?.hashedRefreshToken) {
      throw new UnauthorizedException("Refresh token has been revoked");
    }

    const tokenMatches = await argon2
      .verify(user.hashedRefreshToken, refreshToken)
      .catch(() => false);

    if (!tokenMatches) {
      // A stale/reused token was presented: revoke the active session.
      await this.usersService.clearRefreshTokenHash(user.id);
      throw new UnauthorizedException("Invalid refresh token");
    }

    return this.issueTokens(user);
  }

  async logout(refreshToken?: string): Promise<{ message: string }> {
    if (refreshToken) {
      try {
        const payload = await this.jwtService.verifyAsync<JwtPayload>(refreshToken, {
          secret: this.getRefreshSecret(),
        });

        if (payload.sub) {
          await this.usersService.clearRefreshTokenHash(payload.sub);
        }
      } catch {
        // An invalid or expired token is already useless; still clear the cookie.
      }
    }

    return { message: "Logged out successfully" };
  }

  async getMe(userId: string): Promise<PublicUser> {
    const user = await this.usersService.findPublicById(userId);

    if (!user) {
      throw new NotFoundException("User not found");
    }

    return user;
  }

  async updateProfile(userId: string, dto: UpdateProfileInput): Promise<PublicUser> {
    if (dto.phone) {
      const phoneOwner = await this.usersService.findByPhone(dto.phone);

      if (phoneOwner && phoneOwner.id !== userId) {
        throw new ConflictException("Phone number is already registered");
      }
    }

    try {
      return await this.usersService.updateProfile(userId, dto);
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException("Phone number is already registered");
      }

      throw error;
    }
  }

  async changePassword(
    userId: string,
    dto: ChangePasswordInput,
  ): Promise<{ message: string }> {
    const user = await this.usersService.findById(userId);

    if (!user) {
      throw new NotFoundException("User not found");
    }

    const currentPasswordMatches = await argon2
      .verify(user.password, dto.currentPassword)
      .catch(() => false);

    if (!currentPasswordMatches) {
      throw new BadRequestException("Current password is incorrect");
    }

    const password = await this.hash(dto.newPassword);
    // Also clears the stored refresh token, forcing a fresh login everywhere.
    await this.usersService.updatePassword(user.id, password);

    return { message: "Password changed successfully. Please sign in again." };
  }

  private async issueTokens(
    user: Pick<PublicUser, "id" | "email" | "role">,
  ): Promise<AuthResponse> {
    const basePayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
    };
    const accessExpiresIn = this.getAccessExpiresIn();
    const refreshExpiresIn = this.getRefreshExpiresIn();

    const [accessToken, refreshToken] = await Promise.all([
      this.jwtService.signAsync(
        { ...basePayload, type: "access" satisfies JwtPayload["type"] },
        {
          secret: this.configService.getOrThrow<string>("JWT_SECRET"),
          expiresIn: accessExpiresIn as JwtSignOptions["expiresIn"],
        },
      ),
      this.jwtService.signAsync(
        {
          ...basePayload,
          type: "refresh" satisfies JwtPayload["type"],
          jti: randomUUID(),
        },
        {
          secret: this.getRefreshSecret(),
          expiresIn: refreshExpiresIn as JwtSignOptions["expiresIn"],
        },
      ),
    ]);

    await this.usersService.setRefreshTokenHash(user.id, await this.hash(refreshToken));

    const publicUser = await this.usersService.findPublicById(user.id);

    if (!publicUser) {
      throw new NotFoundException("User not found");
    }

    return {
      accessToken,
      refreshToken,
      tokenType: "Bearer",
      expiresIn: accessExpiresIn,
      user: publicUser,
    };
  }

  private hash(value: string): Promise<string> {
    return argon2.hash(value, ARGON2_OPTIONS);
  }

  private getRefreshSecret(): string {
    return this.configService.getOrThrow<string>("JWT_REFRESH_SECRET");
  }

  private getAccessExpiresIn(): string {
    return this.configService.get<string>("JWT_ACCESS_EXPIRES_IN") ?? "15m";
  }

  private getRefreshExpiresIn(): string {
    return this.configService.get<string>("JWT_REFRESH_EXPIRES_IN") ?? "7d";
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}
