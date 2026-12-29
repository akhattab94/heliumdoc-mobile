/**
 * Read-only checks to run before migration 0002.
 *   npx tsx scripts/check-double-bookings.ts
 *
 * Reports user ids and counts only. Does not print emails or other patient details.
 * Exits 1 when 0002 would be unsafe, or when the migration ledger is not ready for 0002.
 */
import "dotenv/config";
import mysql from "mysql2/promise";
import { findBookingProblems, ledgerStatus } from "../server/lib/precheck";

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const db = await mysql.createConnection({ uri: process.env.DATABASE_URL, timezone: "Z", dateStrings: true });
  let blocked = false;

  try {
    await db.query("set time_zone = '+00:00'");

    let latest: number | null = null;
    let tableMissing = false;
    try {
      const [journal] = await db.query<mysql.RowDataPacket[]>(
        "select max(created_at) as latest from `__drizzle_migrations`",
      );
      latest = journal[0]?.latest == null ? null : Number(journal[0].latest);
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code === "ER_NO_SUCH_TABLE") tableMissing = true;
      else throw error;
    }

    const ledger = ledgerStatus(latest, tableMissing);
    console.log(`Migration ledger created_at: ${latest ?? "(none)"}`);
    if (!ledger.ok) {
      blocked = true;
      console.log(ledger.reason);
    } else {
      console.log(ledger.state === "ready-for-0002" ? "Ledger is ready for migration 0002." : "Migration 0002 is already recorded.");
    }

    const [emailDupes] = await db.query<mysql.RowDataPacket[]>(
      `select count(*) as n, group_concat(id order by id) as userIds
         from users
        where email is not null and trim(email) <> ''
        group by lower(trim(email))
       having count(*) > 1`,
    );
    if (emailDupes.length > 0) {
      blocked = true;
      console.log("Duplicate normalised emails:");
      console.table(emailDupes.map((row) => ({ count: row.n, userIds: row.userIds })));
    } else {
      console.log("No duplicate normalised emails.");
    }

    const [emptyEmails] = await db.query<mysql.RowDataPacket[]>(
      `select count(*) as n, group_concat(id order by id) as userIds
         from users
        where email is not null and trim(email) = ''`,
    );
    const emptyCount = Number(emptyEmails[0]?.n ?? 0);
    if (emptyCount > 1) {
      blocked = true;
      console.log(`Empty-string emails: count ${emptyCount}, userIds ${emptyEmails[0].userIds}`);
    } else {
      console.log("Empty-string emails are not duplicated.");
    }

    try {
      const [passwordDupes] = await db.query<mysql.RowDataPacket[]>(
        `select count(*) as n, group_concat(userId order by userId) as userIds
           from userCredentials
          group by lower(trim(email))
         having count(*) > 1`,
      );
      if (passwordDupes.length > 0) {
        blocked = true;
        console.log("Duplicate password-account emails:");
        console.table(passwordDupes.map((row) => ({ count: row.n, userIds: row.userIds })));
      }
    } catch (error) {
      if ((error as { code?: string }).code !== "ER_NO_SUCH_TABLE") throw error;
    }

    const [bookings] = await db.query<mysql.RowDataPacket[]>(
      `select id, doctorId,
              date_format(appointmentDate, '%Y-%m-%d') as day,
              date_format(appointmentDate, '%H:%i:%s') as clock,
              startTime
         from appointments
        where status <> 'cancelled'`,
    );
    const problems = findBookingProblems(
      bookings.map((row) => ({
        id: Number(row.id),
        doctorId: Number(row.doctorId),
        day: String(row.day),
        clock: String(row.clock),
        startTime: String(row.startTime),
      })),
    );

    if (problems.clashes.length === 0 && problems.oddIds.length === 0) {
      console.log("No double bookings.");
    } else {
      blocked = true;
      if (problems.clashes.length > 0) {
        console.log("Slots that hold more than one live booking after normalising date and time:");
        console.table(problems.clashes.map((g) => ({
          doctorId: g.doctorId,
          day: g.day,
          startTime: g.startTime,
          bookingIds: g.ids.join(","),
          count: g.ids.length,
          nonMidnightDate: g.oddDate,
          unnormalisedTime: g.oddTime,
        })));
      }
      if (problems.oddIds.length > 0) {
        console.log(`Live bookings with a non-midnight date or an unnormalised time: count ${problems.oddIds.length}, bookingIds ${problems.oddIds.join(",")}`);
      }
      console.log("Contact those patients and cancel or move the extras, then migrate.");
    }

    if (ledger.ok && ledger.state === "0002-already-applied") {
      // Applying 0002 again is not the expected next step.
      blocked = true;
    }
    if (!blocked) console.log("Safe to migrate.");
  } finally {
    await db.end();
  }

  if (blocked) process.exitCode = 1;
}

main().catch((error) => {
  console.error((error as { code?: string }).code ?? (error as Error).message);
  process.exit(2);
});
