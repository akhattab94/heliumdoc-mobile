/**
 * Read-only checks to run before migration 0002.
 *   npx tsx scripts/check-double-bookings.ts
 *
 * Reports:
 * - the latest applied Drizzle migration timestamp
 * - duplicate users.email values (after trim and lower-case)
 * - live bookings that share a slot, including unnormalised times and dates that are not midnight
 *
 * Exits 1 when the unique slot index or the email unique index would be unsafe to add.
 * Does not change any rows.
 */
import "dotenv/config";
import mysql from "mysql2/promise";

function normalizeTime(value: string): string {
  const match = String(value).trim().match(/^(\d{1,2}):(\d{1,2})(?::\d{1,2})?$/);
  if (!match) return String(value).trim();
  return `${match[1].padStart(2, "0")}:${match[2].padStart(2, "0")}`;
}

function dayKey(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toISOString().slice(0, 10);
}

function isMidnightUtc(value: Date | string): boolean {
  const date = value instanceof Date ? value : new Date(value);
  return date.getUTCHours() === 0 && date.getUTCMinutes() === 0 && date.getUTCSeconds() === 0;
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  const db = await mysql.createConnection(process.env.DATABASE_URL);
  let blocked = false;

  try {
    let latest: unknown = "(none)";
    try {
      const [journal] = await db.query<mysql.RowDataPacket[]>(
        "select max(created_at) as latest from `__drizzle_migrations`",
      );
      latest = journal[0]?.latest ?? "(none)";
    } catch {
      latest = "(none)";
    }
    console.log(`Latest applied migration created_at: ${latest}`);

    const [emailDupes] = await db.query<mysql.RowDataPacket[]>(
      `select lower(trim(email)) as emailKey, count(*) as n, group_concat(id order by id) as userIds
         from users
        where email is not null and trim(email) <> ''
        group by lower(trim(email))
       having count(*) > 1`,
    );
    if (emailDupes.length > 0) {
      blocked = true;
      console.log("Duplicate users.email values:");
      console.table(emailDupes);
    } else {
      console.log("No duplicate users.email values.");
    }

    const [bookings] = await db.query<mysql.RowDataPacket[]>(
      `select id, doctorId, appointmentDate, startTime
         from appointments
        where status <> 'cancelled'`,
    );

    const groups = new Map<string, { doctorId: number; day: string; startTime: string; ids: Array<number | string>; oddDate: boolean; oddTime: boolean }>();
    for (const row of bookings) {
      const day = dayKey(row.appointmentDate);
      const startTime = normalizeTime(row.startTime);
      const key = `${row.doctorId}|${day}|${startTime}`;
      const group = groups.get(key) ?? {
        doctorId: row.doctorId as number,
        day,
        startTime,
        ids: [] as Array<number | string>,
        oddDate: false,
        oddTime: false,
      };
      group.ids.push(row.id);
      if (!isMidnightUtc(row.appointmentDate)) group.oddDate = true;
      if (String(row.startTime) !== startTime) group.oddTime = true;
      groups.set(key, group);
    }

    const clashes = [...groups.values()].filter((g) => g.ids.length > 1);
    const oddRows = bookings.filter((row) => !isMidnightUtc(row.appointmentDate) || String(row.startTime) !== normalizeTime(row.startTime));

    if (clashes.length === 0 && oddRows.length === 0) {
      console.log("No double bookings. Safe to migrate.");
    } else {
      blocked = true;
      if (clashes.length > 0) {
        console.log("Slots that hold more than one live booking after normalising date and time:");
        console.table(clashes.map((g) => ({
          doctorId: g.doctorId,
          day: g.day,
          startTime: g.startTime,
          bookingIds: g.ids.join(","),
          nonMidnightDate: g.oddDate,
          unnormalisedTime: g.oddTime,
        })));
      }
      if (oddRows.length > 0) {
        console.log("Live bookings with a non-midnight date or an unnormalised time:");
        console.table(oddRows.map((row) => ({
          id: row.id,
          doctorId: row.doctorId,
          appointmentDate: row.appointmentDate,
          startTime: row.startTime,
        })));
      }
      console.log("Contact those patients and cancel or move the extras, then migrate.");
    }
  } finally {
    await db.end();
  }

  if (blocked) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error.code ?? error.message);
  process.exit(2);
});
