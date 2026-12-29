/**
 * Operator-run recovery for an existing email-login account. Keeps the current userId.
 * Verify the patient's identity out of band before running this.
 *
 *   RESET_EMAIL=patient@example.com npx tsx scripts/admin-reset-email-password.ts
 *
 * The password is read from stdin so it does not need to go on the command line.
 * Does not create a new users row. Does not print the password or its hash.
 * Ends the patient's existing sessions and writes an audit row.
 */
import "dotenv/config";
import { stdin, stdout } from "node:process";
import mysql from "mysql2/promise";
import { normalizeEmail, passwordProblem } from "../server/lib/email";
import { hashPassword } from "../server/lib/passwords";

async function readPassword(): Promise<string> {
  if (stdin.isTTY) stdout.write("New password: ");
  const chunks: Buffer[] = [];
  for await (const chunk of stdin) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  return Buffer.concat(chunks).toString("utf8").replace(/\r?\n$/, "");
}

async function main() {
  const email = process.env.RESET_EMAIL ? normalizeEmail(process.env.RESET_EMAIL) : "";
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  if (!email) throw new Error("Set RESET_EMAIL");
  const password = await readPassword();
  const problem = passwordProblem(password);
  if (problem) throw new Error(problem);

  const db = await mysql.createConnection(process.env.DATABASE_URL);
  try {
    await db.beginTransaction();
    const [rows] = await db.query<mysql.RowDataPacket[]>(
      "select id, email, loginMethod from users where emailKey = ?",
      [email],
    );
    if (rows.length === 0) throw new Error("No account uses that email");
    if (rows.length > 1) throw new Error("More than one account uses that email");
    if (rows[0].loginMethod !== "email") throw new Error("That account does not use email sign-in");
    const userId = rows[0].id as number;
    const passwordHash = await hashPassword(password);
    const [creds] = await db.query<mysql.RowDataPacket[]>(
      "select id from userCredentials where userId = ?",
      [userId],
    );
    if (creds.length > 0) {
      await db.query("update userCredentials set passwordHash = ?, email = ? where userId = ?", [passwordHash, email, userId]);
    } else {
      await db.query("insert into userCredentials (userId, email, passwordHash) values (?, ?, ?)", [userId, email, passwordHash]);
    }
    await db.query("update users set email = ?, sessionVersion = sessionVersion + 1 where id = ?", [email, userId]);
    await db.query(
      "insert into passwordResetAudits (actorUserId, actorKind, targetUserId) values (null, 'operator', ?)",
      [userId],
    );
    await db.commit();
    console.log(`Password set for userId ${userId}.`);
  } catch (error) {
    await db.rollback();
    throw error;
  } finally {
    await db.end();
  }
}

main().catch((error) => {
  console.error((error as { code?: string }).code ?? (error as Error).message);
  process.exit(1);
});
