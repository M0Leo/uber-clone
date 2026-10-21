import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { DEFAULT_API_PORT } from "@repo/shared";
import { AppModule } from "./app.module";

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  app.enableCors({ origin: process.env.WEB_ORIGIN ?? "http://localhost:3000" });
  const port = Number(process.env.PORT ?? DEFAULT_API_PORT);
  await app.listen(port);
  console.log(`API listening on http://localhost:${port}`);
}
bootstrap();
