import { afterEach, describe, expect, it } from "vitest";
import type { Request } from "express";
import { isAllowedOrigin } from "../server/_core/origins";

function req(headers: Record<string, string>): Request {
  return { headers } as Request;
}

const original = {
  NODE_ENV: process.env.NODE_ENV,
  ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS,
  EXPO_WEB_PREVIEW_URL: process.env.EXPO_WEB_PREVIEW_URL,
};

afterEach(() => {
  process.env.NODE_ENV = original.NODE_ENV;
  if (original.ALLOWED_ORIGINS === undefined) delete process.env.ALLOWED_ORIGINS;
  else process.env.ALLOWED_ORIGINS = original.ALLOWED_ORIGINS;
  if (original.EXPO_WEB_PREVIEW_URL === undefined) delete process.env.EXPO_WEB_PREVIEW_URL;
  else process.env.EXPO_WEB_PREVIEW_URL = original.EXPO_WEB_PREVIEW_URL;
});

describe("allowed origins", () => {
  it("allows an origin listed in ALLOWED_ORIGINS", () => {
    process.env.ALLOWED_ORIGINS = "https://app.example.com";
    expect(isAllowedOrigin("https://app.example.com", req({ host: "api.example.com" }))).toBe(true);
  });

  it("allows an explicitly configured preview URL", () => {
    process.env.EXPO_WEB_PREVIEW_URL = "https://preview.example.com/app";
    expect(isAllowedOrigin("https://preview.example.com", req({ host: "api.example.com" }))).toBe(true);
  });

  it("does not trust x-forwarded-host", () => {
    process.env.NODE_ENV = "production";
    process.env.ALLOWED_ORIGINS = "https://app.example.com";
    const allowed = isAllowedOrigin(
      "https://evil.example",
      req({ host: "api.heliumdoc.test", "x-forwarded-host": "evil.example" }),
    );
    expect(allowed).toBe(false);
  });

  it("drops the 8081-to-3000 rewrite in production", () => {
    process.env.NODE_ENV = "production";
    delete process.env.ALLOWED_ORIGINS;
    delete process.env.EXPO_WEB_PREVIEW_URL;
    expect(
      isAllowedOrigin("https://8081-sandbox.example.com", req({ host: "3000-sandbox.example.com" })),
    ).toBe(false);
  });

  it("rejects an unknown website", () => {
    process.env.NODE_ENV = "production";
    expect(isAllowedOrigin("https://evil.example", req({ host: "localhost:3000" }))).toBe(false);
  });

  it("rejects the opaque origin", () => {
    expect(isAllowedOrigin("null", req({ host: "localhost:3000" }))).toBe(false);
  });
});
