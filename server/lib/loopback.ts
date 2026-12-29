/** True when the caller is on this machine. Used only for a local development shortcut. */
export function isLoopbackAddress(ip: string | undefined | null): boolean {
  if (!ip) return false;
  const host = ip.trim().toLowerCase().replace(/^::ffff:/, "");
  return host === "127.0.0.1" || host === "::1" || host === "localhost";
}
