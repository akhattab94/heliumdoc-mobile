/**
 * Completes migration 0002 if a previous run stopped halfway. Safe to run more than once.
 * Read the pre-check first: npx tsx scripts/check-double-bookings.ts
 *
 *   npx tsx scripts/recover-migration-0002.ts
 */
import "dotenv/config";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import mysql from "mysql2/promise";

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const db = await mysql.createConnection({ uri: process.env.DATABASE_URL, multipleStatements: true });
  const sql = readFileSync(resolve("drizzle/0002_one_per_slot_and_sign_in.sql"), "utf8")
    .split("--> statement-breakpoint")
    .map((part) => part.trim())
    .filter(Boolean);
  try {
    for (const statement of sql) {
      await db.query(statement);
    }
    console.log("Migration 0002 objects are present.");
  } finally {
    await db.end();
  }
}

main().catch((error) => {
  console.error(error.code ?? error.message);
  process.exit(1);
});
