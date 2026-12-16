import { config as loadDotEnv } from "dotenv";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client";
loadDotEnv({ path: [".env.local", ".env"] });

const email = process.argv[2]?.toLowerCase().trim();
if (!email) throw new Error("Usage: npm run admin:promote -- user@example.com");
if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required");
const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });
try {
  const user = await prisma.user.update({ where: { email }, data: { role: "ADMIN" } });
  console.log(`Administrator role assigned to ${user.email}`);
} finally { await prisma.$disconnect(); }
