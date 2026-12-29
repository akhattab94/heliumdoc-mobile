export const ENV = {
  appId: process.env.VITE_APP_ID ?? "",
  cookieSecret: process.env.JWT_SECRET ?? "",
  databaseUrl: process.env.DATABASE_URL ?? "",
  oAuthServerUrl: process.env.OAUTH_SERVER_URL ?? "",
  ownerOpenId: process.env.OWNER_OPEN_ID ?? "",
  get isProduction() {
    return process.env.NODE_ENV === "production";
  },
  get isDevelopment() {
    return process.env.NODE_ENV === "development";
  },
  // Text messages: see _core/sms.ts. Phone sign-in is switched off until this is set.
  smsWebhookUrl: process.env.SMS_WEBHOOK_URL ?? "",
  smsWebhookToken: process.env.SMS_WEBHOOK_TOKEN ?? "",
  // Shared secret for our own schedulers and clinic systems. Internal jobs are refused until this is set.
  internalServiceToken: process.env.INTERNAL_SERVICE_TOKEN ?? "",
  // Websites allowed to call the API with a patient's session, comma separated: "https://app.example.com"
  get allowedOrigins() {
    return (process.env.ALLOWED_ORIGINS ?? "").split(",").map((o: string) => o.trim().replace(/\/+$/, "")).filter(Boolean);
  },
  // How many of our own proxies sit in front of the API. Rate limits need this to see the real address.
  trustProxyHops: Number(process.env.TRUST_PROXY_HOPS ?? 1),
  forgeApiUrl: process.env.BUILT_IN_FORGE_API_URL ?? "",
  forgeApiKey: process.env.BUILT_IN_FORGE_API_KEY ?? "",
};
