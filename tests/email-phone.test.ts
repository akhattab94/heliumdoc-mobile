import { describe, expect, it } from "vitest";
import { normalizeEmail, passwordProblem } from "../server/lib/email";
import { normalizePhone, phoneLookupValues, pickUniquePhoneAccount } from "../server/lib/sign-in";

describe("email and phone lookup", () => {
  it("normalises email for account lookup", () => {
    expect(normalizeEmail("  New@Example.TEST ")).toBe("new@example.test");
  });

  it("applies the same password bounds as the router", () => {
    expect(passwordProblem("short")).toMatch(/at least 8/);
    expect(passwordProblem("x".repeat(201))).toMatch(/at most 200/);
    expect(passwordProblem("correct-horse")).toBeNull();
  });

  it("matches country-coded legacy forms, not a national or bare local number", () => {
    const normalized = normalizePhone("+974", "055 550 202");
    expect(normalized).toBe("+97455550202");
    const values = phoneLookupValues(normalized!);
    expect(values).toEqual(expect.arrayContaining(["+97455550202", "97455550202", "0097455550202"]));
    expect(values).not.toContain("055550202");
    expect(values).not.toContain("55550202");
  });

  it("refuses to guess when more than one phone account matches", () => {
    expect(pickUniquePhoneAccount([])).toBe("none");
    expect(pickUniquePhoneAccount([{ id: 1 }])).toEqual({ id: 1 });
    expect(pickUniquePhoneAccount([{ id: 1 }, { id: 2 }])).toBe("ambiguous");
  });
});
