import { describe } from "vitest";

const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1"]);
const TEST_DB_NAME = /^(testdb|verify|.+_test)$/i;

/** A throwaway URL only: TEST_DATABASE_URL, loopback host, and a test database name. */
export function throwawayTestDatabaseUrl(raw = process.env.TEST_DATABASE_URL): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const name = decodeURIComponent(url.pathname.replace(/^\//, ""));
    if (!LOOPBACK.has(url.hostname) || !TEST_DB_NAME.test(name)) return null;
    return raw;
  } catch {
    return null;
  }
}

export const testDatabaseUrl = throwawayTestDatabaseUrl();

if (testDatabaseUrl) {
  // The app reads DATABASE_URL. Point it at the same throwaway database as the tests.
  process.env.DATABASE_URL = testDatabaseUrl;
}

export const describeDb = testDatabaseUrl ? describe : describe.skip;
