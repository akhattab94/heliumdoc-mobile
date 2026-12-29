import type { CookieOptions, Request, Response } from "express";
import { COOKIE_NAME } from "../../shared/const.js";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1"]);

function isIpAddress(host: string) {
  // Basic IPv4 check and IPv6 presence detection.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return true;
  return host.includes(":");
}

function isSecureRequest(req: Request) {
  if (req.protocol === "https") return true;

  const forwardedProto = req.headers["x-forwarded-proto"];
  if (!forwardedProto) return false;

  const protoList = Array.isArray(forwardedProto) ? forwardedProto : forwardedProto.split(",");

  return protoList.some((proto) => proto.trim().toLowerCase() === "https");
}

/** Earlier versions shared the cookie with every sibling subdomain. This finds that domain so it can be cleared. */
function getLegacyDomain(hostname: string | undefined): string | undefined {
  if (!hostname || LOCAL_HOSTS.has(hostname) || isIpAddress(hostname)) return undefined;
  const parts = hostname.split(".");
  return parts.length < 3 ? undefined : "." + parts.slice(-2).join(".");
}

/**
 * The cookie belongs to the API's own host only, so other sites on the same domain never receive it.
 *
 * SameSite=Lax: the web app and this API share a site (same host, or sibling preview hosts under one
 * parent). Native apps send a Bearer token and do not use this cookie. Cross-site cookies are not required.
 */
export function getSessionCookieOptions(
  req: Request,
): Pick<CookieOptions, "httpOnly" | "path" | "sameSite" | "secure"> {
  const secure = isSecureRequest(req);
  return { httpOnly: true, path: "/", sameSite: "lax", secure };
}

export function setSessionCookie(req: Request, res: Response, token: string, maxAge: number) {
  clearLegacyCookie(req, res);
  res.cookie(COOKIE_NAME, token, { ...getSessionCookieOptions(req), maxAge });
}

export function clearSessionCookie(req: Request, res: Response) {
  clearLegacyCookie(req, res);
  res.clearCookie(COOKIE_NAME, { ...getSessionCookieOptions(req), maxAge: -1 });
}

function clearLegacyCookie(req: Request, res: Response) {
  const domain = getLegacyDomain(req.hostname);
  if (domain) res.clearCookie(COOKIE_NAME, { ...getSessionCookieOptions(req), domain, maxAge: -1 });
}
