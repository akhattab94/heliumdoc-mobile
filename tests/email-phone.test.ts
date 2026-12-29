import { describe, expect, it } from "vitest";
import { normalizeEmail } from "../server/lib/email";
import { isLoopbackAddress } from "../server/lib/loopback";
import { normalizePhone, phoneLookupValues } from "../server/lib/sign-in";

describe("email and phone lookup", () => {
  it("normalises email for account lookup", () => {
    expect(normalizeEmail("  New@Example.TEST ")).toBe("new@example.test");
  });

  it("treats legacy local numbers as the same Qatar phone", () => {
    const normalized = normalizePhone("+974", "055 550 202");
    expect(normalized).toBe("+97455550202");
    expect(phoneLookupValues(normalized!)).toEqual(expect.arrayContaining(["+97455550202", "55550202", "055550202"]));
  });

  it("recognises loopback callers", () => {
    expect(isLoopbackAddress("127.0.0.1")).toBe(true);
    expect(isLoopbackAddress("::ffff:127.0.0.1")).toBe(true);
    expect(isLoopbackAddress("203.0.113.9")).toBe(false);
  });
});
