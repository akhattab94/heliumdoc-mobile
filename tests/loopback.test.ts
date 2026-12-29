import { describe, expect, it } from "vitest";
import type { Request } from "express";
import { isDirectLoopbackRequest, isLoopbackAddress } from "../server/lib/loopback";
import { DEV_OTP_FILE, rememberDevPhoneCode } from "../server/lib/dev-otp";
import { lstatSync, readFileSync, symlinkSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function req(remoteAddress: string, headers: Record<string, string> = {}): Request {
  return { socket: { remoteAddress }, headers } as Request;
}

describe("loopback development shortcut", () => {
  it("accepts a direct loopback socket and refuses forwarded requests", () => {
    expect(isLoopbackAddress("::ffff:127.0.0.1")).toBe(true);
    expect(isDirectLoopbackRequest(req("127.0.0.1"))).toBe(true);
    expect(isDirectLoopbackRequest(req("127.0.0.1", { "x-forwarded-for": "127.0.0.1" }))).toBe(false);
    expect(isDirectLoopbackRequest(req("203.0.113.9"))).toBe(false);
  });

  it("writes the development code to a private file that is not a symlink", () => {
    const file = rememberDevPhoneCode("+97455550000", "123456");
    expect(file).toBe(DEV_OTP_FILE);
    expect(lstatSync(file).isSymbolicLink()).toBe(false);
    expect(readFileSync(file, "utf8")).toContain("123456");
    const dir = mkdtempSync(join(tmpdir(), "heliumdoc-link-"));
    const link = join(dir, "otp");
    symlinkSync(file, link);
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
  });
});
