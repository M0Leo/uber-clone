import { Injectable } from "@nestjs/common";
import type { UserRole } from "../generated/prisma/enums";
import { PrismaService } from "../prisma/prisma.service";
import type { UpdateProfileInput } from "../auth/dto/update-profile.schema";
import { userPublicSelect, type PublicUser } from "./user.select";

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  findByEmail(email: string) {
    return this.prisma.user.findUnique({ where: { email } });
  }

  findById(id: string) {
    return this.prisma.user.findUnique({ where: { id } });
  }

  findPublicById(id: string): Promise<PublicUser | null> {
    return this.prisma.user.findUnique({
      where: { id },
      select: userPublicSelect,
    });
  }

  findByPhone(phone: string) {
    return this.prisma.user.findUnique({ where: { phone } });
  }

  create(data: {
    fullName: string;
    email: string;
    phone: string;
    password: string;
    role?: Extract<UserRole, "RIDER" | "DRIVER">;
  }): Promise<PublicUser> {
    return this.prisma.user.create({
      data: {
        fullName: data.fullName,
        email: data.email,
        phone: data.phone,
        password: data.password,
        ...(data.role ? { role: data.role } : {}),
      },
      select: userPublicSelect,
    });
  }

  async setRefreshTokenHash(id: string, hashedRefreshToken: string): Promise<void> {
    await this.prisma.user.update({
      where: { id },
      data: { hashedRefreshToken },
      select: { id: true },
    });
  }

  async clearRefreshTokenHash(id: string): Promise<void> {
    await this.prisma.user.update({
      where: { id },
      data: { hashedRefreshToken: null },
      select: { id: true },
    });
  }

  updateProfile(id: string, dto: UpdateProfileInput): Promise<PublicUser> {
    return this.prisma.user.update({
      where: { id },
      data: {
        ...(dto.fullName !== undefined ? { fullName: dto.fullName } : {}),
        ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
        ...(dto.photoUrl !== undefined ? { photoUrl: dto.photoUrl } : {}),
      },
      select: userPublicSelect,
    });
  }

  async updatePassword(id: string, password: string): Promise<void> {
    await this.prisma.user.update({
      where: { id },
      data: { password, hashedRefreshToken: null },
      select: { id: true },
    });
  }
}
