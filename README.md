# turbo-nest-next

Turborepo (npm workspaces) with a NestJS API, a Next.js app, and a shared TypeScript package.

```
apps/
  api/            NestJS  → http://localhost:4000
  web/            Next.js → http://localhost:3000
packages/
  shared/         @repo/shared – types & constants used by both apps
tsconfig.base.json  shared compiler options
turbo.json          task pipeline
```

## Getting started

```bash
npm install
npm run dev        # builds shared, then runs shared (watch) + api + web
npm run build
npm run typecheck
```

## Documentation

- [API reference](docs/API.md) — implemented endpoints, the full planned API
  contract, authentication, error format, and Prisma data model.
- [OpenAPI document](docs/openapi.yml) — OpenAPI 3.0 specification for the full
  API, including implemented and planned endpoints. Import it into Bruno,
  Postman, Insomnia, or Swagger UI.

## Using the shared package

Add types/constants in `packages/shared/src`, export from `index.ts`, then:

```ts
import type { Todo } from "@repo/shared";
```

`dev` runs `tsc --watch` on the shared package so changes flow to both apps.
To add another app/package, create it under `apps/` or `packages/` and depend on `"@repo/shared": "*"`.
