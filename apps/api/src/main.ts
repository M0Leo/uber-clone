import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { DEFAULT_API_PORT } from "@repo/shared";
import cookieParser from "cookie-parser";
import { AppModule } from "./app.module";

async function bootstrap() {
  const app = await NestFactory.create(AppModule, { rawBody: true });
  app.use(cookieParser());
  app.enableCors({
    origin: process.env.WEB_ORIGIN ?? "http://localhost:3000",
    credentials: true,
  });
  const port = Number(process.env.PORT ?? DEFAULT_API_PORT);
  await app.listen(port);
  console.log(`API listening on http://localhost:${port}`);
}
bootstrap();
