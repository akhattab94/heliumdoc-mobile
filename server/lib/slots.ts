import { and, eq, ne } from "drizzle-orm";
import { addDays, clinicNow, parseDay, toMinutes, toTime } from "../../shared/clinic-time";
import { appointments, doctors, doctorSchedules, hospitals } from "../../drizzle/schema";
import type { getDb } from "../db";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

export type Slot = { startTime: string; endTime: string };

const BOOKING_HORIZON_DAYS = 180;

/**
 * The times a patient can book with a doctor on one day: inside the doctor's hours, still in the future at the
 * clinic, and not taken. The app shows this list and booking accepts nothing outside it.
 */
export async function getOpenSlots(db: Db, doctorId: number, date: string, ignoreAppointmentId?: number): Promise<Slot[]> {
  const day = parseDay(date);
  if (!day) return [];
  const [doctor] = await db
    .select({ city: hospitals.city })
    .from(doctors)
    .leftJoin(hospitals, eq(doctors.hospitalId, hospitals.id))
    .where(and(eq(doctors.id, doctorId), eq(doctors.isActive, true)))
    .limit(1);
  if (!doctor) return [];

  const now = clinicNow(doctor.city);
  if (date < now.date || date > addDays(now.date, BOOKING_HORIZON_DAYS)) return [];

  const [shifts, booked] = await Promise.all([
    db
      .select()
      .from(doctorSchedules)
      .where(
        and(
          eq(doctorSchedules.doctorId, doctorId),
          eq(doctorSchedules.dayOfWeek, day.getUTCDay()), // 0 = Sunday
          eq(doctorSchedules.isActive, true),
        ),
      ),
    db
      .select({ id: appointments.id, startTime: appointments.startTime, endTime: appointments.endTime })
      .from(appointments)
      .where(and(eq(appointments.doctorId, doctorId), eq(appointments.appointmentDate, day), ne(appointments.status, "cancelled"))),
  ]);
  const taken = booked
    .filter((b) => b.id !== ignoreAppointmentId)
    .map((b) => ({ start: toMinutes(b.startTime), end: toMinutes(b.endTime) }));

  const open = new Map<string, Slot>();
  for (const shift of shifts) {
    if (shift.slotDuration <= 0) continue;
    const close = toMinutes(shift.endTime);
    for (let start = toMinutes(shift.startTime); start + shift.slotDuration <= close; start += shift.slotDuration) {
      const end = start + shift.slotDuration;
      if (date === now.date && start <= now.minutes) continue;
      if (taken.some((t) => start < t.end && t.start < end)) continue;
      open.set(toTime(start), { startTime: toTime(start), endTime: toTime(end) });
    }
  }
  return [...open.values()].sort((a, b) => a.startTime.localeCompare(b.startTime));
}
