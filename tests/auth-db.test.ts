import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import { describeDb, testDatabaseUrl } from "./helpers/test-db";
import { appRouter } from "../server/routers";
import { phoneSignInLocks, userCredentials, users } from "../drizzle/schema";
import type { TrpcContext } from "../server/_core/context";
import { createPhoneCode, phoneLockKey } from "../server/lib/sign-in";

function context(overrides: Partial<TrpcContext["req"]> = {}): TrpcContext {
  return {
    user: null,
    req: {
      ip: "127.0.0.1",
      protocol: "http",
      headers: {},
      socket: { remoteAddress: "127.0.0.1" },
      ...overrides,
    } as TrpcContext["req"],
    res: {
      cookie() {},
      clearCookie() {},
    } as unknown as TrpcContext["res"],
  };
}

describeDb("auth and booking against local MySQL", () => {
  let db: ReturnType<typeof drizzle>;
  let pool: mysql.Pool;

  beforeAll(async () => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "ci-test-only-jwt-secret-not-for-production";
    pool = mysql.createPool(testDatabaseUrl!);
    db = drizzle(testDatabaseUrl!);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("refuses to register over a legacy email account and keeps the same userId", async () => {
    const email = `legacy-${Date.now()}@example.test`;
    await db.insert(users).values({ openId: `legacy_${Date.now()}`, name: "Legacy", email, loginMethod: "email" });
    const [before] = await db.select().from(users).where(eq(users.email, email));
    const caller = appRouter.createCaller(context());
    await expect(caller.auth.registerWithEmail({ email, password: "correct-horse", name: "Legacy Patient" })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    const rows = await db.select().from(users).where(eq(users.emailKey, email));
    expect(rows).toHaveLength(1);
    expect(rows[0].id).toBe(before.id);
    const creds = await db.select().from(userCredentials).where(eq(userCredentials.userId, before.id));
    expect(creds).toHaveLength(0);
  });

  it("lets an admin set a password on the existing email-login userId", async () => {
    const email = `recover-${Date.now()}@example.test`;
    await db.insert(users).values({ openId: `recover_${Date.now()}`, name: "Recover", email, loginMethod: "email" });
    const [before] = await db.select().from(users).where(eq(users.email, email));
    const admin = appRouter.createCaller({
      ...context(),
      user: { ...before, role: "admin" },
    });
    const result = await admin.auth.adminSetEmailPassword({ email, password: "correct-horse" });
    expect(result.userId).toBe(before.id);
    const login = await appRouter.createCaller(context()).auth.loginWithEmail({ email, password: "correct-horse" });
    expect(login.user.id).toBe(before.id);
  });

  it("does not return a phone code from requestPhoneOTP", async () => {
    process.env.SMS_WEBHOOK_URL = process.env.SMS_WEBHOOK_URL || "";
    const caller = appRouter.createCaller(context());
    if (process.env.NODE_ENV !== "development" && !process.env.SMS_WEBHOOK_URL) {
      await expect(caller.auth.requestPhoneOTP({ phone: "55550909", countryCode: "+974" })).rejects.toMatchObject({
        code: "SERVICE_UNAVAILABLE",
      });
      return;
    }
    const result = await caller.auth.requestPhoneOTP({ phone: "55550909", countryCode: "+974" });
    expect(result).toEqual({ success: true, message: "Code sent" });
    expect(result).not.toHaveProperty("demoOTP");
  });

  it("refuses the no-SMS development path when a forwarding header is present", async () => {
    const previous = process.env.NODE_ENV;
    const sms = process.env.SMS_WEBHOOK_URL;
    process.env.NODE_ENV = "development";
    process.env.SMS_WEBHOOK_URL = "";
    try {
      const caller = appRouter.createCaller(context({ headers: { "x-forwarded-for": "127.0.0.1" } }));
      await expect(caller.auth.requestPhoneOTP({ phone: "55550808", countryCode: "+974" })).rejects.toMatchObject({
        code: "SERVICE_UNAVAILABLE",
      });
    } finally {
      process.env.NODE_ENV = previous;
      process.env.SMS_WEBHOOK_URL = sms;
    }
  });

  it("creates only one phone account when two sign-ins race", async () => {
    const phone = `+9745555${String(Date.now()).slice(-4)}`;
    const local = phone.slice(4);
    const code = await createPhoneCode(db as any, phone);
    const caller = appRouter.createCaller(context());
    const results = await Promise.allSettled([
      caller.auth.verifyPhoneOTP({ phone: local, countryCode: "+974", otp: code, name: "One" }),
      caller.auth.verifyPhoneOTP({ phone: local, countryCode: "+974", otp: code, name: "Two" }),
    ]);
    const won = results.filter((r) => r.status === "fulfilled").length;
    expect(won).toBe(1);
    const rows = await db.select().from(users).where(eq(users.phone, phone));
    expect(rows.filter((r) => r.loginMethod === "phone")).toHaveLength(1);
    const locks = await db.select().from(phoneSignInLocks).where(eq(phoneSignInLocks.phoneHash, phoneLockKey(phone)));
    expect(locks).toHaveLength(1);
    expect(locks[0].phoneHash).toHaveLength(64);
    expect(locks[0].phoneHash).not.toContain("5555");
  });
});
