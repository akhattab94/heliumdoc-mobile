import { describe, expect, it } from "vitest";
import {
  findBookingProblems,
  isStoredMidnight,
  ledgerStatus,
  migrationJournal,
  normalizeTime,
} from "../server/lib/precheck";

describe("migration pre-check helpers", () => {
  it("normalises legacy times without using the operator timezone", () => {
    expect(normalizeTime("9:00")).toBe("09:00");
    expect(normalizeTime("09:00")).toBe("09:00");
    expect(isStoredMidnight("00:00:00")).toBe(true);
    expect(isStoredMidnight("09:00:00")).toBe(false);
  });

  it("finds semantic duplicates from unnormalised times and non-midnight dates", () => {
    const result = findBookingProblems([
      { id: 1, doctorId: 4, day: "2026-01-02", clock: "09:00:00", startTime: "9:00" },
      { id: 2, doctorId: 4, day: "2026-01-02", clock: "00:00:00", startTime: "09:00" },
    ]);
    expect(result.clashes).toHaveLength(1);
    expect(result.clashes[0].ids).toEqual([1, 2]);
    expect(result.oddIds).toEqual([1]);
  });

  it("accepts the ledger only when 0001 is applied or 0002 is already recorded", () => {
    const journal = migrationJournal();
    expect(ledgerStatus(journal.when0001, false)).toEqual({ ok: true, state: "ready-for-0002" });
    expect(ledgerStatus(journal.when0002, false)).toEqual({ ok: true, state: "0002-already-applied" });
    expect(ledgerStatus(null, true).ok).toBe(false);
    expect(ledgerStatus(1, false).ok).toBe(false);
  });
});
