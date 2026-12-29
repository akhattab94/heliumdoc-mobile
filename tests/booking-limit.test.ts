import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { and, eq, gte, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/mysql2";
import mysql from "mysql2/promise";
import { appointments, users } from "../drizzle/schema";
import { appRouter } from "../server/routers";
import type { TrpcContext } from "../server/_core/context";

const url = process.env.DATABASE_URL;
const describeDb = url ? describe : describe.skip;

describeDb("booking limit", () => {
  let db: ReturnType<typeof drizzle>;
  let pool: mysql.Pool;

  beforeAll(() => {
    process.env.JWT_SECRET = process.env.JWT_SECRET || "ci-test-only-jwt-secret-not-for-production";
    pool = mysql.createPool(url!);
    db = drizzle(url!);
  });

  afterAll(async () => {
    await pool.end();
  });

  it("does not let two concurrent bookings pass a full ten-visit limit", async () => {
    const openId = `limit_${Date.now()}`;
    await db.insert(users).values({ openId, name: "Limit", loginMethod: "email" });
    const [user] = await db.select().from(users).where(eq(users.openId, openId));
    const [doctor] = await pool.query<mysql.RowDataPacket[]>("select id, hospitalId from doctors where isActive=1 limit 1");
    if (!doctor[0]) return;

    const start = new Date();
    start.setUTCDate(start.getUTCDate() + 21);
    const callerPreview = appRouter.createCaller({
      user,
      req: { ip: "127.0.0.1", protocol: "http", headers: {}, socket: { remoteAddress: "127.0.0.1" } } as TrpcContext["req"],
      res: { cookie() {}, clearCookie() {} } as unknown as TrpcContext["res"],
    });
    let filled = 0;
    for (let i = 0; i < 40 && filled < 10; i++) {
      const date = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() + i * 3)).toISOString().slice(0, 10);
      const slots = await callerPreview.doctors.getAvailableSlots({ doctorId: doctor[0].id, date });
      if (!slots[0]) continue;
      await db.insert(appointments).values({
        userId: user.id,
        doctorId: doctor[0].id,
        hospitalId: doctor[0].hospitalId,
        appointmentDate: new Date(`${date}T00:00:00Z`),
        startTime: slots[0],
        endTime: "09:30",
        consultationFee: 10,
        totalAmount: 35,
        status: "confirmed",
      });
      filled++;
    }
    expect(filled).toBe(10);

    const ctx: TrpcContext = {
      user,
      req: { ip: "127.0.0.1", protocol: "http", headers: {}, socket: { remoteAddress: "127.0.0.1" } } as TrpcContext["req"],
      res: { cookie() {}, clearCookie() {} } as unknown as TrpcContext["res"],
    };
    const caller = appRouter.createCaller(ctx);
    const dates: string[] = [];
    for (let i = 80; i < 100 && dates.length < 2; i++) {
      const date = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), start.getUTCDate() + i)).toISOString().slice(0, 10);
      const slots = await caller.doctors.getAvailableSlots({ doctorId: doctor[0].id, date });
      if (slots.length > 0) dates.push(date);
    }
    expect(dates.length).toBe(2);
    const slotA = (await caller.doctors.getAvailableSlots({ doctorId: doctor[0].id, date: dates[0] }))[0];
    const slotB = (await caller.doctors.getAvailableSlots({ doctorId: doctor[0].id, date: dates[1] }))[0];
    const results = await Promise.allSettled([
      caller.appointments.book({ doctorId: doctor[0].id, date: dates[0], startTime: slotA, consultationType: "clinic" }),
      caller.appointments.book({ doctorId: doctor[0].id, date: dates[1], startTime: slotB, consultationType: "clinic" }),
    ]);
    const won = results.filter((r) => r.status === "fulfilled").length;
    const open = await db
      .select({ id: appointments.id })
      .from(appointments)
      .where(and(eq(appointments.userId, user.id), inArray(appointments.status, ["pending", "confirmed"]), gte(appointments.appointmentDate, new Date("2020-01-01"))));
    expect(won).toBe(0);
    expect(open.length).toBe(10);
  });
});
