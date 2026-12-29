import { describe, expect, it } from "vitest";
import { assertJwtSecret, jwtSecretProblem, MIN_JWT_SECRET_LENGTH } from "../server/lib/jwt-secret";

describe("JWT_SECRET", () => {
  it("refuses a missing secret", () => {
    expect(jwtSecretProblem("")).toMatch(/not set/);
    expect(jwtSecretProblem(undefined)).toMatch(/not set/);
    expect(() => assertJwtSecret("")).toThrow(/JWT_SECRET/);
  });

  it("refuses a secret that is too short", () => {
    expect(jwtSecretProblem("short")).toMatch(/too short/);
    expect(() => assertJwtSecret("x".repeat(MIN_JWT_SECRET_LENGTH - 1))).toThrow(/too short/);
  });

  it("accepts a test-only secret of sufficient length", () => {
    const secret = "ci-test-only-jwt-secret-not-for-production";
    expect(secret.length).toBeGreaterThanOrEqual(MIN_JWT_SECRET_LENGTH);
    expect(jwtSecretProblem(secret)).toBeNull();
    expect(() => assertJwtSecret(secret)).not.toThrow();
  });
});
