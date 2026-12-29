import type { Request } from "express";

/** True when the address is on this machine. */
export function isLoopbackAddress(ip: string | undefined | null): boolean {
  if (!ip) return false;
  const host = ip.trim().toLowerCase().replace(/^::ffff:/, "");
  return host === "127.0.0.1" || host === "::1" || host === "localhost";
}

function hasForwardingHeader(req: Request): boolean {
  const headers = req.headers ?? {};
  return Boolean(headers["x-forwarded-for"] || headers["x-forwarded-host"] || headers["forwarded"] || headers["x-real-ip"]);
}

/**
 * True only for a direct loopback caller.
 * Uses the socket address, not req.ip, because trust proxy can fill req.ip from X-Forwarded-For.
 * Any forwarding header means the request is not treated as local.
 */
export function isDirectLoopbackRequest(req: Request): boolean {
  if (hasForwardingHeader(req)) return false;
  return isLoopbackAddress(req.socket?.remoteAddress);
}
