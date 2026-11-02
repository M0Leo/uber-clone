import { HttpException } from "@nestjs/common";

const ERROR_NAMES: Record<number, string> = {
  400: "Bad Request",
  401: "Unauthorized",
  403: "Forbidden",
  404: "Not Found",
  409: "Conflict",
  422: "Unprocessable Entity",
  500: "Internal Server Error",
  502: "Bad Gateway",
  503: "Service Unavailable",
};

export class DomainException extends HttpException {
  constructor(statusCode: number, code: string, message: string) {
    super(
      {
        statusCode,
        error: ERROR_NAMES[statusCode] ?? "Error",
        message,
        code,
      },
      statusCode,
    );
  }
}
