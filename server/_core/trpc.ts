import { NOT_ADMIN_ERR_MSG, UNAUTHED_ERR_MSG } from "../../shared/const.js";
import { timingSafeEqual } from "node:crypto";
import { initTRPC, TRPCError } from "@trpc/server";
import superjson from "superjson";
import type { TrpcContext } from "./context";
import { ENV } from "./env";

const t = initTRPC.context<TrpcContext>().create({
  transformer: superjson,
  errorFormatter({ shape, error }) {
    // An unplanned failure can carry a database query with a patient's details in it. Keep that on the server.
    if (error.code !== "INTERNAL_SERVER_ERROR" || !error.cause) return shape;
    return {
      ...shape,
      message: "Something went wrong. Please try again.",
      data: { ...shape.data, stack: undefined },
    };
  },
});

export const router = t.router;
export const publicProcedure = t.procedure;

const requireUser = t.middleware(async (opts) => {
  const { ctx, next } = opts;

  if (!ctx.user) {
    throw new TRPCError({ code: "UNAUTHORIZED", message: UNAUTHED_ERR_MSG });
  }

  return next({
    ctx: {
      ...ctx,
      user: ctx.user,
    },
  });
});

export const protectedProcedure = t.procedure.use(requireUser);

export const adminProcedure = t.procedure.use(
  t.middleware(async (opts) => {
    const { ctx, next } = opts;

    if (!ctx.user || ctx.user.role !== "admin") {
      throw new TRPCError({ code: "FORBIDDEN", message: NOT_ADMIN_ERR_MSG });
    }

    return next({
      ctx: {
        ...ctx,
        user: ctx.user,
      },
    });
  }),
);

/** For our own schedulers and clinic systems, which send INTERNAL_SERVICE_TOKEN in the x-service-token header. */
export const serviceProcedure = t.procedure.use(
  t.middleware(async ({ ctx, next }) => {
    const given = Buffer.from(String(ctx.req.headers["x-service-token"] ?? ""));
    const expected = Buffer.from(ENV.internalServiceToken);
    if (expected.length === 0 || given.length !== expected.length || !timingSafeEqual(given, expected)) {
      throw new TRPCError({ code: "UNAUTHORIZED", message: "Not allowed" });
    }
    return next();
  }),
);
