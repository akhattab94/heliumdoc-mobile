import { createHmac, randomInt, timingSafeEqual } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, count, desc, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { phoneCodes, rateEvents } from "../../drizzle/schema";
import { ENV } from "../_core/env";
import type { getDb } from "../db";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

const MINUTE = 60_000;
const CODE_LIFETIME = 5 * MINUTE;
const MAX_ATTEMPTS = 5;

function keyed(kind: string, value: string): string {
  return createHmac("sha256", ENV.cookieSecret).update(`${kind}:${value}`).digest("hex");
}

/** Same keyed hash style as phoneCodes: the raw number is not stored. */
export function phoneLockKey(phone: string): string {
  return keyed("phone-lock", phone);
}

/** "+974" and "055 550 101" become "+97455550101". Returns null when it cannot be a phone number. */
export function normalizePhone(countryCode: string, phone: string): string | null {
  const country = countryCode.replace(/\D/g, "");
  const local = phone.replace(/\D/g, "").replace(/^0+/, "");
  const full = `+${country}${local}`;
  return country && /^\+[1-9]\d{9,14}$/.test(full) ? full : null;
}

/**
 * Stored values that still include a country code.
 * Supported legacy forms: +974…, 974…, and 00974…. A leading-zero national form
 * or a bare local number is not matched, because those can belong to another country.
 * Sign-in input is still normalised with the chosen country code before lookup.
 */
export function phoneLookupValues(normalized: string): string[] {
  const digits = normalized.replace(/\D/g, "");
  const values = new Set<string>([normalized, digits, `+${digits}`]);
  for (const country of ["974", "971"]) {
    if (digits.startsWith(country) && digits.length > country.length) {
      const local = digits.slice(country.length);
      values.add(`${country}${local}`);
      values.add(`00${country}${local}`);
    }
  }
  return [...values];
}

/** If more than one phone account matches, refuse rather than guessing. */
export function pickUniquePhoneAccount<T>(matches: T[]): T | "none" | "ambiguous" {
  if (matches.length === 0) return "none";
  if (matches.length > 1) return "ambiguous";
  return matches[0];
}

/** Counts one event and refuses when there have been too many. Shared by every server through the database. */
export async function limit(db: Db, kind: string, value: string, max: number, windowMs: number): Promise<void> {
  const keyHash = keyed(`rate-${kind}`, value);
  const now = Date.now();
  await db.insert(rateEvents).values({ keyHash, createdAt: new Date(now) });
  const [row] = await db
    .select({ n: count() })
    .from(rateEvents)
    .where(and(eq(rateEvents.keyHash, keyHash), gt(rateEvents.createdAt, new Date(now - windowMs))));
  if (row.n > max) {
    throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "Too many attempts. Please wait a while and try again." });
  }
}

/** Creates a code for this phone, replacing any earlier one. The caller must deliver it and must not log it. */
export async function createPhoneCode(db: Db, phone: string): Promise<string> {
  const now = Date.now();
  const phoneHash = keyed("phone", phone);
  await db.delete(phoneCodes).where(eq(phoneCodes.phoneHash, phoneHash));
  await db.delete(phoneCodes).where(lt(phoneCodes.expiresAt, new Date(now)));
  await db.delete(rateEvents).where(lt(rateEvents.createdAt, new Date(now - 24 * 60 * MINUTE)));
  const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
  await db.insert(phoneCodes).values({
    phoneHash,
    codeHash: keyed("code", `${phone}:${code}`),
    expiresAt: new Date(now + CODE_LIFETIME),
  });
  return code;
}

/** Uses up a code, or throws when it is wrong, expired, already used or guessed too often. */
export async function redeemPhoneCode(db: Db, phone: string, code: string): Promise<void> {
  const refuse = () =>
    new TRPCError({ code: "BAD_REQUEST", message: "That code is wrong or has expired. Check it, or ask for a new one." });
  const [stored] = await db
    .select()
    .from(phoneCodes)
    .where(and(eq(phoneCodes.phoneHash, keyed("phone", phone)), gt(phoneCodes.expiresAt, new Date()), isNull(phoneCodes.usedAt)))
    .orderBy(desc(phoneCodes.id))
    .limit(1);
  if (!stored) throw refuse();

  // Count the attempt before comparing, in one step, so parallel guesses cannot get extra tries.
  const [counted] = await db
    .update(phoneCodes)
    .set({ attempts: sql`${phoneCodes.attempts} + 1` })
    .where(and(eq(phoneCodes.id, stored.id), lt(phoneCodes.attempts, MAX_ATTEMPTS)));
  if (counted.affectedRows !== 1) throw refuse();

  const given = Buffer.from(keyed("code", `${phone}:${code}`), "hex");
  if (!timingSafeEqual(given, Buffer.from(stored.codeHash, "hex"))) throw refuse();

  // A code works once, even when two requests arrive together.
  const [used] = await db
    .update(phoneCodes)
    .set({ usedAt: new Date() })
    .where(and(eq(phoneCodes.id, stored.id), isNull(phoneCodes.usedAt)));
  if (used.affectedRows !== 1) throw refuse();
}
