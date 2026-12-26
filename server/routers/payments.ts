/**
 * Payments. No online provider is connected, so patients pay at the clinic and nothing here can mark a booking paid.
 *
 * When one is added: work the amount out from the stored booking, never from the app, and set "paid" or "refunded" only
 * after a signed message from the provider. Card details must never reach our screens or this server.
 */
import { TRPCError } from "@trpc/server";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { appointments } from "../../drizzle/schema";
import { CURRENCY } from "../../shared/pricing";
import { protectedProcedure, publicProcedure, router } from "../_core/trpc";
import { getDb } from "../db";

async function requireDb() {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });
  return db;
}

async function requireOwnAppointment(userId: number, id: number) {
  const [appointment] = await (await requireDb())
    .select()
    .from(appointments)
    .where(and(eq(appointments.id, id), eq(appointments.userId, userId)))
    .limit(1);
  if (!appointment) throw new TRPCError({ code: "NOT_FOUND", message: "Appointment not found" });
  return appointment;
}

export const paymentsRouter = router({
  getPaymentMethods: publicProcedure.query(() => ({
    methods: [{ id: "clinic", name: "Pay at the clinic", description: "Pay when you arrive for your visit" }],
    currency: CURRENCY,
  })),

  createPaymentIntent: protectedProcedure
    .input(z.object({ appointmentId: z.number().int() }))
    .mutation(async ({ ctx, input }) => {
      await requireOwnAppointment(ctx.user.id, input.appointmentId);
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Online payment isn't available yet. Please pay at the clinic." });
    }),

  getPaymentHistory: protectedProcedure
    .input(z.object({ limit: z.number().int().min(1).max(50).default(20), offset: z.number().int().min(0).default(0) }).optional())
    .query(async ({ ctx, input }) =>
      (await requireDb())
        .select({
          id: appointments.id,
          doctorId: appointments.doctorId,
          appointmentDate: appointments.appointmentDate,
          totalAmount: appointments.totalAmount,
          paymentStatus: appointments.paymentStatus,
          createdAt: appointments.createdAt,
        })
        .from(appointments)
        .where(eq(appointments.userId, ctx.user.id))
        .orderBy(desc(appointments.createdAt))
        .limit(input?.limit ?? 20)
        .offset(input?.offset ?? 0),
    ),

  requestRefund: protectedProcedure
    .input(z.object({ appointmentId: z.number().int(), reason: z.string().min(10).max(500) }))
    .mutation(async ({ ctx, input }) => {
      await requireOwnAppointment(ctx.user.id, input.appointmentId);
      throw new TRPCError({
        code: "PRECONDITION_FAILED",
        message: "Refunds can't be made in the app. Please ask the clinic where you paid.",
      });
    }),
});
