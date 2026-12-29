import { randomBytes } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { SESSION_MS } from "../../shared/const.js";
import { phoneSignInLocks, userCredentials, users, type User } from "../../drizzle/schema";
import type { TrpcContext } from "../_core/context";
import { setSessionCookie } from "../_core/cookies";
import { sdk } from "../_core/sdk";
import { sendSms, smsConfigured } from "../_core/sms";
import { adminProcedure, protectedProcedure, publicProcedure, router } from "../_core/trpc";
import { getDb } from "../db";
import { rememberDevPhoneCode } from "../lib/dev-otp";
import { isDuplicateEntry } from "../lib/errors";
import { normalizeEmail, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from "../lib/email";
import { isDirectLoopbackRequest } from "../lib/loopback";
import { hashPassword, verifyPassword } from "../lib/passwords";
import { createPhoneCode, limit, normalizePhone, phoneLockKey, phoneLookupValues, pickUniquePhoneAccount, redeemPhoneCode } from "../lib/sign-in";

const HOUR = 60 * 60_000;
const QUARTER_HOUR = 15 * 60_000;

const emailInput = z.string().trim().toLowerCase().email().max(320);
const newPassword = z.string().min(PASSWORD_MIN_LENGTH, "Use at least 8 characters.").max(PASSWORD_MAX_LENGTH);
const phoneInput = {
  phone: z.string().min(6).max(20),
  countryCode: z.string().max(5).default("+974"), // Qatar default
};

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

async function requireDb() {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });
  return db;
}

function parsePhone(input: { phone: string; countryCode: string }): string {
  const phone = normalizePhone(input.countryCode, input.phone);
  if (!phone) throw new TRPCError({ code: "BAD_REQUEST", message: "Check the phone number and try again." });
  return phone;
}

// Many patients share one address on mobile networks, so limits per address are loose and limits per account are tight.
const address = (ctx: TrpcContext) => ctx.req.ip ?? "unknown";

const emailTaken = () =>
  new TRPCError({
    code: "CONFLICT",
    message: "An account with this email already exists. Sign in, or ask the clinic to help you set a password.",
  });

function phoneSignInUnavailable() {
  return new TRPCError({
    code: "SERVICE_UNAVAILABLE",
    message: "Phone sign-in isn't available right now. Please use email instead.",
  });
}

function canOfferPhoneSignIn(ctx: TrpcContext): boolean {
  if (smsConfigured()) return true;
  return process.env.NODE_ENV === "development" && isDirectLoopbackRequest(ctx.req);
}

async function findUsersByEmail(db: Db, email: string) {
  return db.select().from(users).where(eq(users.emailKey, email)).orderBy(users.id);
}

/** Web keeps the session in an httpOnly cookie; the phone apps keep the returned token in secure storage. */
async function signIn(ctx: TrpcContext, user: User) {
  const sessionToken = await sdk.createSessionToken(user.openId, { name: user.name || "Patient", expiresInMs: SESSION_MS });
  setSessionCookie(ctx.req, ctx.res, sessionToken, SESSION_MS);
  return {
    success: true,
    sessionToken,
    user: {
      id: user.id,
      openId: user.openId,
      name: user.name,
      email: user.email,
      phone: user.phone,
      loginMethod: user.loginMethod,
      lastSignedIn: user.lastSignedIn,
    },
  };
}

export const authRouter = router({
  /** Which ways of signing in work right now, so the app offers only those. */
  methods: publicProcedure.query(({ ctx }) => ({
    phone: canOfferPhoneSignIn(ctx),
    email: true,
  })),

  requestPhoneOTP: publicProcedure
    .input(z.object(phoneInput))
    .mutation(async ({ ctx, input }) => {
      if (!canOfferPhoneSignIn(ctx)) throw phoneSignInUnavailable();
      const db = await requireDb();
      const phone = parsePhone(input);
      await limit(db, "code-address", address(ctx), 60, HOUR);
      await limit(db, "code-phone", phone, 5, HOUR);

      const code = await createPhoneCode(db, phone);
      if (smsConfigured() && !(await sendSms(phone, `${code} is your HeliumDoc sign-in code. It expires in 5 minutes. Never share it.`))) {
        throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "We couldn't send the code. Please try again, or use email." });
      }
      // Never return the code. A local shortcut may keep it on this machine only.
      if (!smsConfigured() && process.env.NODE_ENV === "development" && isDirectLoopbackRequest(ctx.req)) {
        rememberDevPhoneCode(phone, code);
      }
      return {
        success: true,
        message: "Code sent",
      };
    }),

  verifyPhoneOTP: publicProcedure
    .input(z.object({ ...phoneInput, otp: z.string().regex(/^\d{6}$/), name: z.string().trim().max(200).optional() }))
    .mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const phone = parsePhone(input);
      await limit(db, "verify-address", address(ctx), 200, HOUR);
      await redeemPhoneCode(db, phone, input.otp);

      const user = await db.transaction(async (tx) => {
        const phoneHash = phoneLockKey(phone);
        await tx.insert(phoneSignInLocks).values({ phoneHash }).onDuplicateKeyUpdate({ set: { phoneHash } });
        const [locked] = await tx.select().from(phoneSignInLocks).where(eq(phoneSignInLocks.phoneHash, phoneHash)).for("update");
        if (!locked) {
          throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not start phone sign-in. Please try again." });
        }

        // Only accounts created by proving this phone. A number typed into another account proves nothing.
        const variants = phoneLookupValues(phone);
        const matches = await tx
          .select()
          .from(users)
          .where(and(inArray(users.phone, variants), eq(users.loginMethod, "phone")))
          .orderBy(users.id);
        const picked = pickUniquePhoneAccount(matches);
        if (picked === "ambiguous") {
          throw new TRPCError({
            code: "CONFLICT",
            message: "More than one account uses this phone. Please contact the clinic.",
          });
        }
        if (picked !== "none") {
          await tx.update(users).set({ lastSignedIn: new Date(), phone }).where(eq(users.id, picked.id));
          return { ...picked, phone, lastSignedIn: new Date() };
        }
        const openId = `phone_${randomBytes(16).toString("hex")}`;
        await tx.insert(users).values({ openId, phone, name: input.name || null, loginMethod: "phone" });
        const [created] = await tx.select().from(users).where(eq(users.openId, openId)).limit(1);
        if (!created) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Could not create the account." });
        return created;
      });
      return signIn(ctx, user);
    }),

  loginWithEmail: publicProcedure
    .input(z.object({ email: emailInput, password: z.string().min(1).max(PASSWORD_MAX_LENGTH) }))
    .mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const email = normalizeEmail(input.email);
      await limit(db, "login-address", address(ctx), 100, QUARTER_HOUR);
      await limit(db, "login-email-address", `${email} ${address(ctx)}`, 10, QUARTER_HOUR);
      await limit(db, "login-email", email, 50, QUARTER_HOUR);

      const [found] = await db
        .select({ hash: userCredentials.passwordHash, user: users })
        .from(userCredentials)
        .innerJoin(users, eq(users.id, userCredentials.userId))
        .where(eq(userCredentials.email, email))
        .limit(1);
      // One answer for a wrong password and an unknown email, so nobody can test who has an account here.
      if (!(await verifyPassword(input.password, found?.hash))) {
        throw new TRPCError({ code: "UNAUTHORIZED", message: "Email or password is incorrect." });
      }
      await db.update(users).set({ lastSignedIn: new Date() }).where(eq(users.id, found.user.id));
      return signIn(ctx, found.user);
    }),

  registerWithEmail: publicProcedure
    .input(z.object({ email: emailInput, password: newPassword, name: z.string().trim().min(2).max(200) }))
    .mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      await limit(db, "register-address", address(ctx), 30, HOUR);
      const email = normalizeEmail(input.email);

      // Any existing row with this address keeps its userId. Credentials are never attached here.
      const existing = await findUsersByEmail(db, email);
      if (existing.length > 0) throw emailTaken();

      const passwordHash = await hashPassword(input.password);
      const openId = `email_${randomBytes(16).toString("hex")}`;
      try {
        await db.transaction(async (tx) => {
          const again = await tx.select({ id: users.id }).from(users).where(eq(users.emailKey, email)).limit(1);
          if (again.length > 0) throw emailTaken();
          const [created] = await tx
            .insert(users)
            .values({ openId, email, name: input.name, loginMethod: "email" });
          await tx.insert(userCredentials).values({ userId: created.insertId, email, passwordHash });
        });
      } catch (error) {
        if (error instanceof TRPCError) throw error;
        if (isDuplicateEntry(error)) throw emailTaken();
        throw error;
      }
      const [user] = await db.select().from(users).where(eq(users.openId, openId)).limit(1);
      return signIn(ctx, user);
    }),

  /**
   * Admin-operated recovery for an existing email-login account, including legacy rows that never set a password.
   * Keeps the existing userId. The operator must already have verified who owns the account.
   */
  adminSetEmailPassword: adminProcedure
    .input(z.object({ email: emailInput, password: newPassword }))
    .mutation(async ({ input }) => {
      const db = await requireDb();
      const email = normalizeEmail(input.email);
      const passwordHash = await hashPassword(input.password);
      const userId = await db.transaction(async (tx) => {
        const matches = await tx.select().from(users).where(eq(users.emailKey, email)).orderBy(users.id);
        if (matches.length === 0) throw new TRPCError({ code: "NOT_FOUND", message: "No account uses that email." });
        if (matches.length > 1) {
          throw new TRPCError({ code: "CONFLICT", message: "More than one account uses that email. Resolve the duplicates first." });
        }
        const user = matches[0];
        if (user.loginMethod !== "email") {
          throw new TRPCError({ code: "BAD_REQUEST", message: "That account does not use email sign-in." });
        }
        const [creds] = await tx.select().from(userCredentials).where(eq(userCredentials.userId, user.id)).limit(1);
        if (creds) {
          await tx.update(userCredentials).set({ passwordHash, email }).where(eq(userCredentials.userId, user.id));
        } else {
          try {
            await tx.insert(userCredentials).values({ userId: user.id, email, passwordHash });
          } catch (error) {
            if (isDuplicateEntry(error)) throw emailTaken();
            throw error;
          }
        }
        if (user.email !== email) {
          await tx.update(users).set({ email }).where(eq(users.id, user.id));
        }
        return user.id;
      });
      return { success: true, userId };
    }),

  // Update user profile. Email and phone are left out: changing either must first prove the patient controls it.
  updateProfile: protectedProcedure
    .input(z.object({
      name: z.string().min(2).optional(),
      dateOfBirth: z.string().optional(),
      gender: z.enum(["male", "female", "other"]).optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });

      const updateData: Record<string, any> = {};
      if (input.name) updateData.name = input.name;
      if (input.gender) updateData.gender = input.gender;
      if (input.dateOfBirth) updateData.dateOfBirth = new Date(input.dateOfBirth);

      if (Object.keys(updateData).length > 0) {
        await db.update(users).set(updateData).where(eq(users.id, ctx.user.id));
      }

      const user = await db.select().from(users).where(eq(users.id, ctx.user.id)).then((r: any[]) => r[0]);

      return {
        success: true,
        user: {
          id: user?.id,
          openId: user?.openId,
          name: user?.name,
          email: user?.email,
          phone: user?.phone,
          dateOfBirth: user?.dateOfBirth,
          gender: user?.gender,
          loginMethod: user?.loginMethod,
        },
      };
    }),

  // Get current user
  me: protectedProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });

    const user = await db.select().from(users).where(eq(users.id, ctx.user.id)).then((r: any[]) => r[0]);

    if (!user) {
      throw new TRPCError({ code: "NOT_FOUND", message: "User not found" });
    }

    return {
      id: user.id,
      openId: user.openId,
      name: user.name,
      email: user.email,
      phone: user.phone,
      dateOfBirth: user.dateOfBirth,
      gender: user.gender,
      avatarUrl: user.avatarUrl,
      loginMethod: user.loginMethod,
      lastSignedIn: user.lastSignedIn,
    };
  }),
});
