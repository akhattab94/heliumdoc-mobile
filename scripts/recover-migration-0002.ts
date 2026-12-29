/**
 * Completes migration 0002 if a previous run stopped halfway, then records it in __drizzle_migrations.
 * Refuses to run unless 0001 is applied, or 0002 is already recorded.
 *
 *   npx tsx scripts/recover-migration-0002.ts
 *
 * After a successful run, drizzle-kit migrate will skip 0002 because the ledger already has it.
 */
import "dotenv/config";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import mysql from "mysql2/promise";
import { ledgerStatus, migrationJournal } from "../server/lib/precheck";

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const db = await mysql.createConnection({ uri: process.env.DATABASE_URL, multipleStatements: false });
  const sqlText = readFileSync(resolve("drizzle/0002_one_per_slot_and_sign_in.sql"), "utf8");
  const hash = createHash("sha256").update(sqlText).digest("hex");
  const statements = sqlText.split("--> statement-breakpoint").map((part) => part.trim()).filter(Boolean);

  try {
    let latest: number | null = null;
    let tableMissing = false;
    try {
      const [rows] = await db.query<mysql.RowDataPacket[]>(
        "select max(created_at) as latest from `__drizzle_migrations`",
      );
      latest = rows[0]?.latest == null ? null : Number(rows[0].latest);
    } catch (error) {
      if ((error as { code?: string }).code === "ER_NO_SUCH_TABLE") tableMissing = true;
      else throw error;
    }
    const ledger = ledgerStatus(latest, tableMissing);
    if (!ledger.ok) throw new Error(ledger.reason);
    const { when0001, when0002 } = migrationJournal();
    if (ledger.state === "ready-for-0002" && latest !== when0001) {
      throw new Error("Migration 0001 is not applied yet.");
    }

    for (const statement of statements) {
      await db.query(statement);
    }

    if (ledger.state !== "0002-already-applied") {
      await db.query("insert into `__drizzle_migrations` (`hash`, `created_at`) values (?, ?)", [hash, when0002]);
    }
    console.log("Migration 0002 objects are present and recorded.");
  } finally {
    await db.end();
  }
}

main().catch((error) => {
  console.error((error as { code?: string }).code ?? (error as Error).message);
  process.exit(1);
});
