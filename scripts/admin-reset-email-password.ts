/**
 * Operator-run recovery for an existing email account. Keeps the current userId.
 * Verify the patient's identity out of band before running this.
 *
 *   RESET_EMAIL=patient@example.com RESET_PASSWORD='...' npx tsx scripts/admin-reset-email-password.ts
 *
 * Does not create a new users row. Does not print the password.
 */
import "dotenv/config";
import mysql from "mysql2/promise";
import { hashPassword } from "../server/lib/passwords";

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

async function main() {
  const email = process.env.RESET_EMAIL ? normalizeEmail(process.env.RESET_EMAIL) : "";
  const password = process.env.RESET_PASSWORD ?? "";
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set");
  if (!email || !password) throw new Error("Set RESET_EMAIL and RESET_PASSWORD");
  if (password.length < 8) throw new Error("Use a password of at least 8 characters");

  const db = await mysql.createConnection(process.env.DATABASE_URL);
  try {
    const [rows] = await db.query<mysql.RowDataPacket[]>(
      "select id, email from users where lower(trim(email)) = ?",
      [email],
    );
    if (rows.length === 0) throw new Error("No account uses that email");
    if (rows.length > 1) throw new Error("More than one account uses that email");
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
    await db.query("update users set email = ? where id = ?", [email, userId]);
    console.log(`Password set for userId ${userId}.`);
  } finally {
    await db.end();
  }
}

main().catch((error) => {
  console.error(error.code ?? error.message);
  process.exit(1);
});
