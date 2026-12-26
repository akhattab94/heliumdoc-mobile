import { safeError } from "../lib/errors";
import { ENV } from "./env";

export const smsConfigured = () => ENV.smsWebhookUrl !== "";

/**
 * Hands a text message to the SMS gateway as JSON: { to, text }.
 * Never log the arguments: they hold a phone number and a sign-in code.
 */
export async function sendSms(to: string, text: string): Promise<boolean> {
  try {
    const response = await fetch(ENV.smsWebhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(ENV.smsWebhookToken ? { Authorization: `Bearer ${ENV.smsWebhookToken}` } : {}),
      },
      body: JSON.stringify({ to, text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) console.error(`[SMS] Gateway answered ${response.status}`);
    return response.ok;
  } catch (error) {
    console.error(`[SMS] Gateway unreachable: ${safeError(error)}`);
    return false;
  }
}
