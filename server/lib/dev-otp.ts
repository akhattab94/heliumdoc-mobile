import { chmodSync, closeSync, constants, lstatSync, mkdirSync, openSync, unlinkSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const DEV_OTP_DIR = join(tmpdir(), "heliumdoc-dev");
export const DEV_OTP_FILE = join(DEV_OTP_DIR, "otp");

function ensurePrivateDir(dir: string) {
  try {
    const stat = lstatSync(dir);
    if (stat.isSymbolicLink() || !stat.isDirectory()) {
      throw new Error("Development code directory is not a private directory");
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    mkdirSync(dir, { mode: 0o700 });
  }
  chmodSync(dir, 0o700);
}

/**
 * Local development only: keep the code off the API.
 * Uses a fixed private path so a developer can find the file. Logs only that path.
 */
export function rememberDevPhoneCode(phone: string, code: string): string {
  ensurePrivateDir(DEV_OTP_DIR);
  try {
    const existing = lstatSync(DEV_OTP_FILE);
    if (existing.isSymbolicLink() || !existing.isFile()) {
      throw new Error("Development code file is not a regular file");
    }
    unlinkSync(DEV_OTP_FILE);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0);
  const fd = openSync(DEV_OTP_FILE, flags, 0o600);
  try {
    writeSync(fd, `${phone} ${code}\n`);
  } finally {
    closeSync(fd);
  }
  console.info(`[api] development phone code file: ${DEV_OTP_FILE}`);
  return DEV_OTP_FILE;
}
