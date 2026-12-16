import { PrismaClient, type Prisma } from "@prisma/client";
import { PGlite } from "@electric-sql/pglite";
import { PrismaPGlite } from "pglite-prisma-adapter";
import { existsSync, readdirSync, readFileSync } from "fs";
import path from "path";
import { migrationSql } from "@/lib/demo-db";

/**
 * In-memory Postgres with every applied migration plus the pending ones (prisma/pending-migrations),
 * so tests can exercise features whose tables aren't live yet.
 */
export function pendingMigrationSql(dir = path.join(process.cwd(), "prisma", "pending-migrations")) {
  if (!existsSync(dir)) return "";
  return readdirSync(dir)
    .filter((d) => /^\d/.test(d))
    .sort()
    .map((d) => readFileSync(path.join(dir, d, "migration.sql"), "utf8"))
    .join("\n");
}

export function createTestDb() {
  const pg = new PGlite();
  pg.exec(migrationSql() + "\n" + pendingMigrationSql()).catch((err) => console.error("[test-db] schema setup failed", err));
  const adapter = new PrismaPGlite(pg) as unknown as NonNullable<Prisma.PrismaClientOptions["adapter"]>;
  return new PrismaClient({ adapter });
}
