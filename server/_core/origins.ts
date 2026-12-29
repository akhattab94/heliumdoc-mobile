import type { Request } from "express";

function originOf(url: string | undefined): string | null {
  try {
    return url ? new URL(url).origin : null;
  } catch {
    return null;
  }
}

function allowedOrigins(): string[] {
  return (process.env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((o: string) => o.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

function previewOrigins(): string[] {
  return [originOf(process.env.EXPO_WEB_PREVIEW_URL), originOf(process.env.EXPO_PACKAGER_PROXY_URL)].filter(
    (origin): origin is string => Boolean(origin),
  );
}

/**
 * Whether a website may call the API with a patient's session.
 * Only ALLOWED_ORIGINS and explicitly configured preview URLs are trusted.
 * The phone apps send no Origin and are not affected.
 * x-forwarded-host is ignored: a caller can set that header.
 */
export function isAllowedOrigin(origin: string, req: Request): boolean {
  let page: URL;
  try {
    page = new URL(origin);
  } catch {
    return false; // includes the opaque origin "null"
  }

  if (allowedOrigins().includes(page.origin)) return true;
  if (previewOrigins().includes(page.origin)) return true;

  if (process.env.NODE_ENV === "production") return false;

  if (["localhost", "127.0.0.1"].includes(page.hostname)) return true;

  // Local preview sandboxes serve the app at 8081-<id> and this API at 3000-<id>.
  // Use the Host header only; never x-forwarded-host. Dropped entirely in production.
  const host = req.headers.host || "";
  if (page.host.startsWith("8081-") && page.host.replace(/^8081-/, "3000-") === host) return true;

  return false;
}
