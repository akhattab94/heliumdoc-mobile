import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

describe("phone code responses", () => {
  it("never includes a development code field in the auth router", () => {
    const source = readFileSync(resolve("server/routers/auth.ts"), "utf8");
    expect(source).not.toMatch(/demoOTP/);
    expect(source).toMatch(/success: true,\s*message: "Code sent"/);
  });

  it("does not show a development code on the sign-in screen", () => {
    const source = readFileSync(resolve("app/login.tsx"), "utf8");
    expect(source).not.toMatch(/demoOTP/);
  });
});
