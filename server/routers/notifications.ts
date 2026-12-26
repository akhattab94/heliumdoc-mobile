import { z } from "zod";
import { router, protectedProcedure, serviceProcedure } from "../_core/trpc";
import { getDb } from "../db";
import { notifications, appointments, referrals, users } from "../../drizzle/schema";
import { eq, and, desc } from "drizzle-orm";
import { TRPCError } from "@trpc/server";

export const notificationsRouter = router({
  // Register device push token
  registerPushToken: protectedProcedure
    .input(z.object({
      token: z.string(),
      platform: z.enum(["ios", "android", "web"]),
    }))
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });

      // TODO: store the token. Nothing sends push notifications yet.

      return { success: true };
    }),

  // Get user's notifications
  list: protectedProcedure
    .input(z.object({
      limit: z.number().min(1).max(50).default(20),
      offset: z.number().min(0).default(0),
    }).optional())
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });

      const limit = input?.limit || 20;
      const offset = input?.offset || 0;

      const userNotifications = await db
        .select()
        .from(notifications)
        .where(eq(notifications.userId, ctx.user.id))
        .orderBy(desc(notifications.createdAt))
        .limit(limit)
        .offset(offset);

      return userNotifications;
    }),

  // Mark notification as read
  markAsRead: protectedProcedure
    .input(z.object({
      notificationId: z.number(),
    }))
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });

      await db
        .update(notifications)
        .set({ isRead: true })
        .where(
          and(
            eq(notifications.id, input.notificationId),
            eq(notifications.userId, ctx.user.id)
          )
        );

      return { success: true };
    }),

  // Mark all notifications as read
  markAllAsRead: protectedProcedure.mutation(async ({ ctx }) => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });

    await db
      .update(notifications)
      .set({ isRead: true })
      .where(
        and(
          eq(notifications.userId, ctx.user.id),
          eq(notifications.isRead, false)
        )
      );

    return { success: true };
  }),

  // Get unread count
  getUnreadCount: protectedProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });

    const unread = await db
      .select()
      .from(notifications)
      .where(
        and(
          eq(notifications.userId, ctx.user.id),
          eq(notifications.isRead, false)
        )
      );

    return { count: unread.length };
  }),

  // Send appointment reminder (called by cron job or scheduler)
  sendAppointmentReminder: serviceProcedure
    .input(z.object({
      appointmentId: z.number(),
      reminderType: z.enum(["24h", "1h"]),
    }))
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });

      // Get appointment details
      const appointment = await db
        .select()
        .from(appointments)
        .where(eq(appointments.id, input.appointmentId))
        .then((r: any[]) => r[0]);

      if (!appointment) {
        throw new TRPCError({ code: "NOT_FOUND", message: "Appointment not found" });
      }

      // Get user details
      const user = await db
        .select()
        .from(users)
        .where(eq(users.id, appointment.userId))
        .then((r: any[]) => r[0]);

      if (!user) {
        throw new TRPCError({ code: "NOT_FOUND", message: "User not found" });
      }

      // Create notification message
      const reminderText = input.reminderType === "24h" 
        ? "You have an appointment tomorrow"
        : "Your appointment is in 1 hour";

      const title = "Appointment Reminder";
      const body = `${reminderText} at ${appointment.startTime}`;

      // Store notification in database
      await db.insert(notifications).values({
        userId: user.id,
        type: "appointment_reminder",
        title,
        body,
        data: JSON.stringify({
          appointmentId: appointment.id,
          reminderType: input.reminderType,
        }),
      });

      // TODO: Send actual push notification if user has registered a push token
      // This would require storing push tokens in the database

      return { success: true };
    }),

  // Send referral status notification
  sendReferralUpdate: serviceProcedure
    .input(z.object({
      userId: z.number(),
      referralId: z.number(),
      status: z.string(),
      message: z.string().min(1).max(500),
    }))
    .mutation(async ({ input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });

      const [referral] = await db.select({ patientId: referrals.patientId }).from(referrals).where(eq(referrals.id, input.referralId));
      if (!referral || referral.patientId !== input.userId) {
        throw new TRPCError({ code: "NOT_FOUND", message: "That referral does not belong to this patient" });
      }

      const title = "Referral Update";

      // Store notification in database
      await db.insert(notifications).values({
        userId: input.userId,
        type: "referral_update",
        title,
        body: input.message,
        data: JSON.stringify({
          referralId: input.referralId,
          status: input.status,
        }),
      });

      return { success: true };
    }),

  // Update notification preferences
  updatePreferences: protectedProcedure
    .input(z.object({
      appointmentReminders: z.boolean().optional(),
      referralUpdates: z.boolean().optional(),
      promotions: z.boolean().optional(),
      emailNotifications: z.boolean().optional(),
      smsNotifications: z.boolean().optional(),
    }))
    .mutation(async ({ ctx, input }) => {
      // In a full implementation, store these preferences in a user_preferences table
      return { success: true };
    }),
});
