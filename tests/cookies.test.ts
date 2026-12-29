import { describe, expect, it } from "vitest";
import type { Request } from "express";
import { getSessionCookieOptions } from "../server/_core/cookies";

describe("session cookies", () => {
  it("uses SameSite=Lax on HTTPS", () => {
    const options = getSessionCookieOptions({ protocol: "https", headers: {} } as Request);
    expect(options).toMatchObject({ httpOnly: true, path: "/", sameSite: "lax", secure: true });
  });

  it("uses SameSite=Lax on local HTTP", () => {
    const options = getSessionCookieOptions({ protocol: "http", headers: {} } as Request);
    expect(options).toMatchObject({ httpOnly: true, path: "/", sameSite: "lax", secure: false });
  });
});
