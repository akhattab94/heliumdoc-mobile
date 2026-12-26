/** Appointment times are the clinic's local time, whatever the phone or server is set to. Dates are "YYYY-MM-DD". */
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const UAE = /dubai|abu dhabi|sharjah|ajman|al ain|ras al|fujairah|umm al q|emirates|uae/i;
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** Qatar is UTC+3 and the UAE UTC+4. Neither changes its clocks during the year. */
export function clinicNow(city: string | null | undefined, now = Date.now()) {
  const local = new Date(now + (UAE.test(city ?? "") ? 4 : 3) * HOUR_MS);
  return { date: local.toISOString().slice(0, 10), minutes: local.getUTCHours() * 60 + local.getUTCMinutes() };
}

/** A date as stored in the database: midnight UTC on that day. Null when it is not a real date. */
export function parseDay(date: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const day = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(date) ? day : null;
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export function toMinutes(time: string): number {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
}

export function toTime(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** "Sun 4 Jan" */
export function formatDay(date: string | Date): string {
  const day = typeof date === "string" ? parseDay(date) : date;
  return day ? `${DAYS[day.getUTCDay()]} ${day.getUTCDate()} ${MONTHS[day.getUTCMonth()]}` : "";
}

/** "5:30 PM" */
export function formatTime(time: string): string {
  if (!/^\d{2}:\d{2}$/.test(time)) return "";
  const minutes = toMinutes(time);
  const hours = Math.floor(minutes / 60);
  return `${hours % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${hours >= 12 ? "PM" : "AM"}`;
}
