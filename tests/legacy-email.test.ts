import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("legacy email registration", () => {
  it("refuses to create a second users row when the email already exists", () => {
    const source = readFileSync(resolve("server/routers/auth.ts"), "utf8");
    expect(source).toMatch(/findUsersByEmail/);
    expect(source).toMatch(/if \(existing\.length > 0\) throw emailTaken\(\)/);
    expect(source).not.toMatch(/ne\(users\.loginMethod, "email"\)/);
  });

  it("keeps an admin recovery path that writes credentials onto the existing userId", () => {
    const source = readFileSync(resolve("server/routers/auth.ts"), "utf8");
    expect(source).toMatch(/adminSetEmailPassword/);
    expect(source).toMatch(/userId: user\.id/);
    const script = readFileSync(resolve("scripts/admin-reset-email-password.ts"), "utf8");
    expect(script).toMatch(/userCredentials/);
    expect(script).not.toMatch(/insert into users/i);
  });
});
