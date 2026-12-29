import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { and, asc, count, desc, eq, gte, inArray, ne, sql } from "drizzle-orm";
import { protectedProcedure, router } from "../_core/trpc";
import { getDb } from "../db";
import { isDuplicateEntry } from "../lib/errors";
import { getOpenSlots, type Slot } from "../lib/slots";
import { clinicNow } from "../../shared/clinic-time";
import { CURRENCY, priceVisit } from "../../shared/pricing";
import { appointments, doctors, hospitals, specialties, users } from "../../drizzle/schema";

type Db = NonNullable<Awaited<ReturnType<typeof getDb>>>;

const MAX_OPEN_BOOKINGS = 10;

async function requireDb(): Promise<Db> {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });
  return db;
}

/** Bookings store their day as midnight UTC, so today's own bookings still count as upcoming. */
const startOfToday = () => new Date(clinicNow(null).date);

async function requireOwn(db: Db, userId: number, id: number) {
  const [appointment] = await db
    .select()
    .from(appointments)
    .where(and(eq(appointments.id, id), eq(appointments.userId, userId)))
    .limit(1);
  if (!appointment) throw new TRPCError({ code: "NOT_FOUND", message: "Appointment not found" });
  return appointment;
}

async function requireOpenSlot(db: Db, doctorId: number, date: string, startTime: string, ignoreId?: number): Promise<Slot> {
  const slot = (await getOpenSlots(db, doctorId, date, ignoreId)).find((s) => s.startTime === startTime);
  if (!slot) throw new TRPCError({ code: "CONFLICT", message: "That time is not available. Please choose another." });
  return slot;
}

/** Two patients can pass the check above together. The unique index then lets one through and refuses the other. */
async function holdSlot<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    if (isDuplicateEntry(error)) {
      throw new TRPCError({ code: "CONFLICT", message: "Someone just took that time. Please choose another." });
    }
    throw error;
  }
}

export const appointmentsRouter = router({
  // List user's appointments
  list: protectedProcedure
    .input(
      z.object({
        status: z.enum(["pending", "confirmed", "completed", "cancelled", "no_show"]).optional(),
        upcoming: z.boolean().optional(),
        limit: z.number().min(1).max(100).default(20),
        offset: z.number().min(0).default(0),
      })
    )
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) return { appointments: [], total: 0 };

      const conditions = [eq(appointments.userId, ctx.user.id)];

      if (input.status) {
        conditions.push(eq(appointments.status, input.status));
      }

      if (input.upcoming) {
        conditions.push(gte(appointments.appointmentDate, startOfToday()), ne(appointments.status, "cancelled"));
      }

      // Get total count
      const countResult = await db
        .select({ count: sql<number>`count(*)` })
        .from(appointments)
        .where(and(...conditions));
      const total = Number(countResult[0]?.count || 0);

      // Get appointments with doctor and hospital info
      const result = await db
        .select({
          id: appointments.id,
          appointmentDate: appointments.appointmentDate,
          startTime: appointments.startTime,
          endTime: appointments.endTime,
          consultationType: appointments.consultationType,
          status: appointments.status,
          consultationFee: appointments.consultationFee,
          serviceFee: appointments.serviceFee,
          totalAmount: appointments.totalAmount,
          notes: appointments.notes,
          videoCallUrl: appointments.videoCallUrl,
          createdAt: appointments.createdAt,
          doctorId: appointments.doctorId,
          doctorName: doctors.name,
          doctorPhotoUrl: doctors.photoUrl,
          hospitalId: appointments.hospitalId,
          hospitalName: hospitals.name,
          hospitalAddress: hospitals.address,
          specialtyName: specialties.name,
        })
        .from(appointments)
        .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
        .leftJoin(hospitals, eq(appointments.hospitalId, hospitals.id))
        .leftJoin(specialties, eq(doctors.specialtyId, specialties.id))
        .where(and(...conditions))
        .orderBy(...(input.upcoming ? [asc(appointments.appointmentDate), asc(appointments.startTime)] : [desc(appointments.appointmentDate)]))
        .limit(input.limit)
        .offset(input.offset);

      return { appointments: result, total };
    }),

  // Get single appointment by ID
  getById: protectedProcedure
    .input(z.object({ id: z.number() }))
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) return null;

      const result = await db
        .select({
          id: appointments.id,
          appointmentDate: appointments.appointmentDate,
          startTime: appointments.startTime,
          endTime: appointments.endTime,
          consultationType: appointments.consultationType,
          status: appointments.status,
          consultationFee: appointments.consultationFee,
          serviceFee: appointments.serviceFee,
          totalAmount: appointments.totalAmount,
          notes: appointments.notes,
          cancelReason: appointments.cancelReason,
          videoCallUrl: appointments.videoCallUrl,
          createdAt: appointments.createdAt,
          doctorId: appointments.doctorId,
          doctorName: doctors.name,
          doctorPhotoUrl: doctors.photoUrl,
          doctorRating: doctors.rating,
          hospitalId: appointments.hospitalId,
          hospitalName: hospitals.name,
          hospitalAddress: hospitals.address,
          hospitalCity: hospitals.city,
          specialtyName: specialties.name,
        })
        .from(appointments)
        .leftJoin(doctors, eq(appointments.doctorId, doctors.id))
        .leftJoin(hospitals, eq(appointments.hospitalId, hospitals.id))
        .leftJoin(specialties, eq(doctors.specialtyId, specialties.id))
        .where(
          and(
            eq(appointments.id, input.id),
            eq(appointments.userId, ctx.user.id)
          )
        )
        .limit(1);

      return result.length > 0 ? result[0] : null;
    }),

  // Book a new appointment
  book: protectedProcedure
    .input(
      z.object({
        doctorId: z.number().int(),
        date: z.string().max(10), // YYYY-MM-DD
        startTime: z.string().max(5), // HH:MM
        consultationType: z.enum(["clinic", "video"]),
        notes: z.string().max(1000).optional(),
      })
    )
    .mutation(async ({ ctx, input }) => {
      const db = await requireDb();

      const [doctor] = await db
        .select()
        .from(doctors)
        .where(and(eq(doctors.id, input.doctorId), eq(doctors.isActive, true)))
        .limit(1);
      if (!doctor) throw new TRPCError({ code: "NOT_FOUND", message: "This doctor is not taking bookings." });
      if (input.consultationType === "video" && !doctor.videoConsultEnabled) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "This doctor does not offer video visits." });
      }

      const slot = await requireOpenSlot(db, input.doctorId, input.date, input.startTime);
      const price = priceVisit(doctor, input.consultationType);
      const created = await holdSlot(() =>
        db.transaction(async (tx) => {
          // Lock this patient's row so two bookings cannot both pass the ten-visit limit.
          await tx.select({ id: users.id }).from(users).where(eq(users.id, ctx.user.id)).for("update");
          const [open] = await tx
            .select({ n: count() })
            .from(appointments)
            .where(and(eq(appointments.userId, ctx.user.id), inArray(appointments.status, ["pending", "confirmed"]), gte(appointments.appointmentDate, startOfToday())));
          if (open.n >= MAX_OPEN_BOOKINGS) {
            throw new TRPCError({
              code: "FORBIDDEN",
              message: `You already have ${MAX_OPEN_BOOKINGS} upcoming bookings. Cancel one before booking another.`,
            });
          }
          const [row] = await tx.insert(appointments).values({
            userId: ctx.user.id,
            doctorId: doctor.id,
            hospitalId: doctor.hospitalId,
            appointmentDate: new Date(input.date),
            ...slot,
            consultationType: input.consultationType,
            status: "confirmed",
            ...price,
            notes: input.notes,
          });
          return row;
        }),
      );

      return { id: created.insertId, date: input.date, ...slot, ...price, currency: CURRENCY };
    }),

  // Cancel an appointment
  cancel: protectedProcedure
    .input(z.object({ id: z.number().int(), reason: z.string().max(1000).optional() }))
    .mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const existing = await requireOwn(db, ctx.user.id, input.id);
      if (existing.status !== "confirmed" && existing.status !== "pending") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "This appointment can no longer be cancelled." });
      }
      await db
        .update(appointments)
        .set({ status: "cancelled", cancelReason: input.reason })
        .where(eq(appointments.id, input.id));
      return { success: true, message: "Appointment cancelled successfully" };
    }),

  // Reschedule an appointment
  reschedule: protectedProcedure
    .input(z.object({ id: z.number().int(), date: z.string().max(10), startTime: z.string().max(5) }))
    .mutation(async ({ ctx, input }) => {
      const db = await requireDb();
      const existing = await requireOwn(db, ctx.user.id, input.id);
      if (existing.status !== "confirmed" && existing.status !== "pending") {
        throw new TRPCError({ code: "BAD_REQUEST", message: "This appointment can no longer be moved." });
      }
      const slot = await requireOpenSlot(db, existing.doctorId, input.date, input.startTime, existing.id);
      await holdSlot(() =>
        db
          .update(appointments)
          .set({ appointmentDate: new Date(input.date), ...slot })
          .where(eq(appointments.id, input.id)),
      );
      return { success: true, message: "Appointment rescheduled successfully" };
    }),
});
