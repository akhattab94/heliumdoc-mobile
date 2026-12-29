import { closeSync, constants, mkdtempSync, openSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Local development only: keep the code off the API and off the log.
 * Creates a private directory and refuses to follow a pre-existing file or symlink.
 */
export function rememberDevPhoneCode(phone: string, code: string): string {
  const dir = mkdtempSync(join(tmpdir(), "heliumdoc-dev-"));
  const file = join(dir, "otp");
  const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW ?? 0);
  const fd = openSync(file, flags, 0o600);
  try {
    writeSync(fd, `${phone} ${code}\n`);
  } finally {
    closeSync(fd);
  }
  return file;
}
