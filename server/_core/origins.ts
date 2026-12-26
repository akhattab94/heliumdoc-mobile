import type { Request } from "express";
import { ENV } from "./env";

function originOf(url: string | undefined): string | null {
  try {
    return url ? new URL(url).origin : null;
  } catch {
    return null;
  }
}

/** Whether a website may call the API with a patient's session. The phone apps send no Origin and are not affected. */
export function isAllowedOrigin(origin: string, req: Request): boolean {
  let page: URL;
  try {
    page = new URL(origin);
  } catch {
    return false; // includes the opaque origin "null"
  }
  if (ENV.allowedOrigins.includes(page.origin)) return true;
  if (originOf(process.env.EXPO_WEB_PREVIEW_URL) === page.origin) return true;
  if (originOf(process.env.EXPO_PACKAGER_PROXY_URL) === page.origin) return true;

  const forwarded = req.headers["x-forwarded-host"];
  const host = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0].trim() || req.headers.host || "";
  if (page.host === host) return true;
  // Preview sandboxes serve the app at 8081-<id> and this API at 3000-<id>.
  if (page.host.startsWith("8081-") && page.host.replace(/^8081-/, "3000-") === host) return true;

  return !ENV.isProduction && ["localhost", "127.0.0.1"].includes(page.hostname);
}
