import { describe, expect, it } from "vitest";
import { testDatabaseUrl, throwawayTestDatabaseUrl } from "./helpers/test-db";

describe("throwaway test database gate", () => {
  it("rejects a non-loopback or non-test database URL", () => {
    expect(throwawayTestDatabaseUrl("mysql://u:p@db.example.com:3306/testdb")).toBeNull();
    expect(throwawayTestDatabaseUrl("mysql://u:p@127.0.0.1:3306/prod")).toBeNull();
    expect(throwawayTestDatabaseUrl("mysql://u:p@127.0.0.1:3306/testdb")).toBe(
      "mysql://u:p@127.0.0.1:3306/testdb",
    );
  });

  it("runs the database suites in CI", () => {
    if (!process.env.CI) return;
    expect(testDatabaseUrl).toBeTruthy();
  });
});
