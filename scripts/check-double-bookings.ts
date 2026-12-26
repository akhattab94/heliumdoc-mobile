/**
 * Lists slots that already hold more than one live booking. Read-only.
 * Run it before `drizzle-kit migrate`: the one-booking-per-slot rule cannot be added while any exist.
 *   npx tsx scripts/check-double-bookings.ts
 */
import "dotenv/config";
import mysql from "mysql2/promise";

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const db = await mysql.createConnection(process.env.DATABASE_URL);
  // Booking ids only: no patient details are printed.
  const [rows] = await db.query<mysql.RowDataPacket[]>(
    `select doctorId, date_format(appointmentDate, '%Y-%m-%d') as day, startTime, group_concat(id order by id) as bookingIds
       from appointments where status <> 'cancelled'
      group by doctorId, appointmentDate, startTime having count(*) > 1`,
  );
  await db.end();
  if (rows.length === 0) {
    console.log("No double bookings. Safe to migrate.");
    return;
  }
  console.table(rows);
  console.log(`${rows.length} slot(s) hold more than one booking. Contact those patients and cancel or move the extras, then migrate.`);
  process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.code ?? error.message);
  process.exit(2);
});
