import { z } from "zod";
import { randomBytes } from "node:crypto";
import { TRPCError } from "@trpc/server";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { publicProcedure, protectedProcedure, router } from "../_core/trpc";
import { getDb } from "../db";
import { loyaltyTiers, userLoyalty, loyaltyTransactions, rewards, userRewards } from "../../drizzle/schema";

export const loyaltyRouter = router({
  // Get all loyalty tiers
  getTiers: publicProcedure.query(async () => {
    const db = await getDb();
    if (!db) return [];

    const result = await db
      .select()
      .from(loyaltyTiers)
      .where(eq(loyaltyTiers.isActive, true))
      .orderBy(loyaltyTiers.minPoints);

    return result.map((tier) => ({
      ...tier,
      benefits: tier.benefits ? JSON.parse(tier.benefits) : [],
    }));
  }),

  // Get user's loyalty status
  getStatus: protectedProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    if (!db) return null;

    // Get or create user loyalty record
    let userLoyaltyRecord = await db
      .select()
      .from(userLoyalty)
      .where(eq(userLoyalty.userId, ctx.user.id))
      .limit(1);

    if (userLoyaltyRecord.length === 0) {
      // Create default loyalty record (Bronze tier)
      const bronzeTier = await db
        .select()
        .from(loyaltyTiers)
        .where(eq(loyaltyTiers.name, "Bronze"))
        .limit(1);

      if (bronzeTier.length > 0) {
        await db.insert(userLoyalty).values({
          userId: ctx.user.id,
          totalPoints: 0,
          lifetimePoints: 0,
          tierId: bronzeTier[0].id,
        });

        userLoyaltyRecord = await db
          .select()
          .from(userLoyalty)
          .where(eq(userLoyalty.userId, ctx.user.id))
          .limit(1);
      }
    }

    if (userLoyaltyRecord.length === 0) return null;

    // Get tier info
    const tier = await db
      .select()
      .from(loyaltyTiers)
      .where(eq(loyaltyTiers.id, userLoyaltyRecord[0].tierId))
      .limit(1);

    // Get next tier
    const nextTier = await db
      .select()
      .from(loyaltyTiers)
      .where(sql`${loyaltyTiers.minPoints} > ${userLoyaltyRecord[0].lifetimePoints}`)
      .orderBy(loyaltyTiers.minPoints)
      .limit(1);

    return {
      ...userLoyaltyRecord[0],
      tier: tier.length > 0 ? {
        ...tier[0],
        benefits: tier[0].benefits ? JSON.parse(tier[0].benefits) : [],
      } : null,
      nextTier: nextTier.length > 0 ? {
        ...nextTier[0],
        benefits: nextTier[0].benefits ? JSON.parse(nextTier[0].benefits) : [],
        pointsNeeded: nextTier[0].minPoints - userLoyaltyRecord[0].lifetimePoints,
      } : null,
    };
  }),

  // Get user's transaction history
  getTransactions: protectedProcedure
    .input(
      z.object({
        limit: z.number().min(1).max(100).default(20),
        offset: z.number().min(0).default(0),
      })
    )
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) return { transactions: [], total: 0 };

      const countResult = await db
        .select({ count: sql<number>`count(*)` })
        .from(loyaltyTransactions)
        .where(eq(loyaltyTransactions.userId, ctx.user.id));
      const total = Number(countResult[0]?.count || 0);

      const result = await db
        .select()
        .from(loyaltyTransactions)
        .where(eq(loyaltyTransactions.userId, ctx.user.id))
        .orderBy(desc(loyaltyTransactions.createdAt))
        .limit(input.limit)
        .offset(input.offset);

      return { transactions: result, total };
    }),

  // Get available rewards
  getRewards: publicProcedure.query(async () => {
    const db = await getDb();
    if (!db) return [];

    const result = await db
      .select()
      .from(rewards)
      .where(eq(rewards.isActive, true));

    return result;
  }),

  // Redeem a reward
  redeemReward: protectedProcedure
    .input(z.object({ rewardId: z.number() }))
    .mutation(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Database unavailable" });

      const [reward] = await db
        .select()
        .from(rewards)
        .where(and(eq(rewards.id, input.rewardId), eq(rewards.isActive, true)))
        .limit(1);
      if (!reward) throw new TRPCError({ code: "NOT_FOUND", message: "This reward is no longer available" });

      const code = `HD${randomBytes(6).toString("hex").toUpperCase()}`;
      const expiresAt = new Date(Date.now() + (reward.validDays || 30) * 86_400_000);

      // All or nothing. Each update carries its own condition, so two taps at once cannot spend the same points
      // or take the last reward twice.
      await db.transaction(async (tx) => {
        const [spent] = await tx
          .update(userLoyalty)
          .set({ totalPoints: sql`${userLoyalty.totalPoints} - ${reward.pointsCost}` })
          .where(and(eq(userLoyalty.userId, ctx.user.id), gte(userLoyalty.totalPoints, reward.pointsCost)));
        if (spent.affectedRows === 0) throw new TRPCError({ code: "BAD_REQUEST", message: "You do not have enough points for this reward" });

        const [counted] = await tx
          .update(rewards)
          .set({ currentRedemptions: sql`coalesce(${rewards.currentRedemptions}, 0) + 1` })
          .where(
            and(
              eq(rewards.id, reward.id),
              sql`(${rewards.maxRedemptions} is null or coalesce(${rewards.currentRedemptions}, 0) < ${rewards.maxRedemptions})`,
            ),
          );
        if (counted.affectedRows === 0) throw new TRPCError({ code: "CONFLICT", message: "This reward has just run out" });

        const [entry] = await tx.insert(loyaltyTransactions).values({
          userId: ctx.user.id,
          type: "redeem",
          points: -reward.pointsCost,
          description: `Redeemed: ${reward.name}`,
          referenceType: "reward",
          referenceId: reward.id,
        });
        await tx.insert(userRewards).values({
          userId: ctx.user.id,
          rewardId: reward.id,
          transactionId: entry.insertId,
          code,
          status: "active",
          expiresAt,
        });
      });

      return { success: true, code, expiresAt, message: `You redeemed ${reward.name}` };
    }),

  // Get user's redeemed rewards
  getMyRewards: protectedProcedure
    .input(
      z.object({
        status: z.enum(["active", "used", "expired"]).optional(),
        limit: z.number().min(1).max(100).default(20),
        offset: z.number().min(0).default(0),
      })
    )
    .query(async ({ ctx, input }) => {
      const db = await getDb();
      if (!db) return { rewards: [], total: 0 };

      const conditions = [eq(userRewards.userId, ctx.user.id)];
      if (input.status) {
        conditions.push(eq(userRewards.status, input.status));
      }

      const countResult = await db
        .select({ count: sql<number>`count(*)` })
        .from(userRewards)
        .where(sql`${userRewards.userId} = ${ctx.user.id}`);
      const total = Number(countResult[0]?.count || 0);

      const result = await db
        .select({
          id: userRewards.id,
          code: userRewards.code,
          status: userRewards.status,
          expiresAt: userRewards.expiresAt,
          usedAt: userRewards.usedAt,
          createdAt: userRewards.createdAt,
          rewardName: rewards.name,
          rewardDescription: rewards.description,
          rewardCategory: rewards.category,
          rewardIcon: rewards.icon,
        })
        .from(userRewards)
        .leftJoin(rewards, eq(userRewards.rewardId, rewards.id))
        .where(eq(userRewards.userId, ctx.user.id))
        .orderBy(desc(userRewards.createdAt))
        .limit(input.limit)
        .offset(input.offset);

      return { rewards: result, total };
    }),
});
