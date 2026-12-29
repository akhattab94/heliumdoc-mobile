import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function journalWhen(prefix: string): number {
  const journal = JSON.parse(readFileSync(resolve("drizzle/meta/_journal.json"), "utf8")) as {
    entries: { tag: string; when: number }[];
  };
  const entry = journal.entries.find((item) => item.tag.startsWith(prefix));
  if (!entry) throw new Error(`Missing journal entry ${prefix}`);
  return entry.when;
}

export function migrationJournal() {
  return { when0001: journalWhen("0001_"), when0002: journalWhen("0002_") };
}

export function normalizeTime(value: string): string {
  const match = String(value).trim().match(/^(\d{1,2}):(\d{1,2})(?::\d{1,2})?$/);
  if (!match) return String(value).trim();
  return `${match[1].padStart(2, "0")}:${match[2].padStart(2, "0")}`;
}

/** appointmentDate is stored as midnight UTC. day and clock come from SQL date_format, not a JS Date. */
export function isStoredMidnight(clock: string): boolean {
  return clock === "00:00:00";
}

export type LedgerStatus =
  | { ok: true; state: "ready-for-0002" | "0002-already-applied" }
  | { ok: false; reason: string };

export function ledgerStatus(latestCreatedAt: number | null, tableMissing: boolean): LedgerStatus {
  const { when0001, when0002 } = migrationJournal();
  if (tableMissing || latestCreatedAt == null) {
    return { ok: false, reason: "No migration ledger. Apply migrations 0000 and 0001 before 0002." };
  }
  if (latestCreatedAt === when0002) return { ok: true, state: "0002-already-applied" };
  if (latestCreatedAt === when0001) return { ok: true, state: "ready-for-0002" };
  if (latestCreatedAt < when0001) {
    return { ok: false, reason: "Migration 0001 is not applied yet." };
  }
  return { ok: false, reason: "The migration ledger is not in the expected state for applying 0002." };
}

export type BookingRow = { id: number; doctorId: number; day: string; clock: string; startTime: string };

export function findBookingProblems(rows: BookingRow[]) {
  const groups = new Map<string, { doctorId: number; day: string; startTime: string; ids: number[]; oddDate: boolean; oddTime: boolean }>();
  const oddIds: number[] = [];
  for (const row of rows) {
    const startTime = normalizeTime(row.startTime);
    const key = `${row.doctorId}|${row.day}|${startTime}`;
    const group = groups.get(key) ?? {
      doctorId: row.doctorId,
      day: row.day,
      startTime,
      ids: [],
      oddDate: false,
      oddTime: false,
    };
    group.ids.push(row.id);
    if (!isStoredMidnight(row.clock)) group.oddDate = true;
    if (String(row.startTime) !== startTime) group.oddTime = true;
    groups.set(key, group);
    if (!isStoredMidnight(row.clock) || String(row.startTime) !== startTime) oddIds.push(row.id);
  }
  return {
    clashes: [...groups.values()].filter((g) => g.ids.length > 1),
    oddIds,
  };
}
