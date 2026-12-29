import { eq, sql } from "drizzle-orm";
import { passwordResetAudits, userCredentials, users } from "../../drizzle/schema";
import type { getDb } from "../db";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Writes the new password, ends existing sessions, and records the reset. Does not store the password or hash in the audit row. */
export async function applyEmailPasswordReset(
  tx: Tx,
  input: {
    userId: number;
    email: string;
    passwordHash: string;
    actorUserId: number | null;
    actorKind: "admin" | "operator";
  },
) {
  const [creds] = await tx.select().from(userCredentials).where(eq(userCredentials.userId, input.userId)).limit(1);
  if (creds) {
    await tx.update(userCredentials).set({ passwordHash: input.passwordHash, email: input.email }).where(eq(userCredentials.userId, input.userId));
  } else {
    await tx.insert(userCredentials).values({ userId: input.userId, email: input.email, passwordHash: input.passwordHash });
  }
  await tx
    .update(users)
    .set({ email: input.email, sessionVersion: sql`${users.sessionVersion} + 1` })
    .where(eq(users.id, input.userId));
  await tx.insert(passwordResetAudits).values({
    actorUserId: input.actorUserId,
    actorKind: input.actorKind,
    targetUserId: input.userId,
  });
}
