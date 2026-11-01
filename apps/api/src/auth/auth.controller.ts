import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { CookieOptions, Request, Response } from "express";
import { AuthService, type AuthResponse } from "./auth.service";
import { Public } from "./decorators/public.decorator";
import { CurrentUser } from "./decorators/current-user.decorator";
import { changePasswordSchema, type ChangePasswordInput } from "./dto/change-password.schema";
import { loginSchema, type LoginInput } from "./dto/login.schema";
import { refreshSchema, type RefreshInput } from "./dto/refresh.schema";
import { registerSchema, type RegisterInput } from "./dto/register.schema";
import { updateProfileSchema, type UpdateProfileInput } from "./dto/update-profile.schema";
import type { AuthUser } from "./types/auth-user.type";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe";
import type { PublicUser } from "../users/user.select";

const REFRESH_COOKIE_NAME = "refreshToken";
const REFRESH_COOKIE_PATH = "/auth";

@Controller("auth")
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService,
  ) { }

  @Public()
  @Post("register")
  async register(
    @Body(new ZodValidationPipe(registerSchema)) dto: RegisterInput,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponse> {
    const result = await this.authService.register(dto);
    this.setRefreshCookie(response, result.refreshToken);
    return result;
  }

  @Public()
  @Post("login")
  @HttpCode(HttpStatus.OK)
  async login(
    @Body(new ZodValidationPipe(loginSchema)) dto: LoginInput,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponse> {
    const result = await this.authService.login(dto);
    this.setRefreshCookie(response, result.refreshToken);
    return result;
  }

  @Public()
  @Post("refresh")
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() request: Request,
    @Body(new ZodValidationPipe(refreshSchema)) dto: RefreshInput,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponse> {
    const refreshToken = request.cookies?.[REFRESH_COOKIE_NAME] ?? dto?.refreshToken;

    if (!refreshToken) {
      throw new UnauthorizedException("Refresh token is missing");
    }

    const result = await this.authService.refresh(refreshToken);
    this.setRefreshCookie(response, result.refreshToken);
    return result;
  }

  @Public()
  @Post("logout")
  @HttpCode(HttpStatus.OK)
  async logout(
    @Req() request: Request,
    @Body(new ZodValidationPipe(refreshSchema)) dto: RefreshInput,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ message: string }> {
    const refreshToken = request.cookies?.[REFRESH_COOKIE_NAME] ?? dto?.refreshToken;
    const result = await this.authService.logout(refreshToken);
    response.clearCookie(REFRESH_COOKIE_NAME, this.getClearCookieOptions());
    return result;
  }

  @Get("me")
  getMe(@CurrentUser() user: AuthUser): Promise<PublicUser> {
    return this.authService.getMe(user.id);
  }

  @Patch("me")
  updateProfile(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(updateProfileSchema)) dto: UpdateProfileInput,
  ): Promise<PublicUser> {
    return this.authService.updateProfile(user.id, dto);
  }

  @Post("change-password")
  @HttpCode(HttpStatus.OK)
  changePassword(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(changePasswordSchema)) dto: ChangePasswordInput,
  ): Promise<{ message: string }> {
    return this.authService.changePassword(user.id, dto);
  }

  private setRefreshCookie(response: Response, refreshToken: string): void {
    response.cookie(REFRESH_COOKIE_NAME, refreshToken, {
      ...this.getCookieBaseOptions(),
      maxAge: this.getRefreshCookieMaxAge(),
    });
  }

  private getClearCookieOptions(): CookieOptions {
    return this.getCookieBaseOptions();
  }

  private getCookieBaseOptions(): CookieOptions {
    return {
      httpOnly: true,
      secure: this.configService.get<string>("NODE_ENV") === "production",
      sameSite: "lax",
      path: REFRESH_COOKIE_PATH,
    };
  }

  private getRefreshCookieMaxAge(): number {
    const configured = Number(
      this.configService.get<string>("JWT_REFRESH_COOKIE_MAX_AGE_MS"),
    );

    return Number.isFinite(configured) && configured > 0
      ? configured
      : 7 * 24 * 60 * 60 * 1000;
  }
}
