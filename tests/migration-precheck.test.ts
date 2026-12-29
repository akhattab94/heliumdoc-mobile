import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("migration 0002", () => {
  it("uses guarded statements so a partial run can be finished safely", () => {
    const sql = readFileSync(resolve("drizzle/0002_one_per_slot_and_sign_in.sql"), "utf8");
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS `phoneCodes`/);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS `userCredentials`/);
    expect(sql).toMatch(/users_email_unique/);
    expect(sql).toMatch(/information_schema/);
  });

  it("keeps the journal pointed at the same 0002 tag", () => {
    const journal = JSON.parse(readFileSync(resolve("drizzle/meta/_journal.json"), "utf8"));
    expect(journal.entries.at(-1).tag).toBe("0002_one_per_slot_and_sign_in");
    const snapshot = JSON.parse(readFileSync(resolve("drizzle/meta/0002_snapshot.json"), "utf8"));
    expect(snapshot.tables.users.indexes.users_email_unique.isUnique).toBe(true);
  });
});
