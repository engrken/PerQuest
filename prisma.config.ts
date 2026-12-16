import { config as loadDotEnv } from "dotenv";
import { defineConfig } from "prisma/config";

// Prisma CLI does not automatically load Next.js's .env.local file.
loadDotEnv({ path: [".env.local", ".env"], quiet: true });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: {
    // A placeholder permits client generation before secrets are added.
    // Runtime database access still requires a real DATABASE_URL.
    url: process.env.DIRECT_URL ?? process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL ?? "postgresql://build:build@localhost:5432/perkquest"
  }
});
