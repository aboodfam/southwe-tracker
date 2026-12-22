import { internalMutation } from "./_generated/server";
import { v } from "convex/values";

// Reserve before doing expensive work, including for concurrent attempts.
// Use Convex Auth's existing bucket and default refill of 10 attempts/hour.
export const reserve = internalMutation({
  args: { email: v.string() },
  handler: async (ctx, { email }) => {
    const account = await ctx.db.query("authAccounts")
      .withIndex("providerAndAccountId", q => q.eq("provider", "password").eq("providerAccountId", email))
      .unique();
    if (!account?.secret) return null;
    const identifier = account._id;
    const bucket = await ctx.db.query("authRateLimits")
      .withIndex("identifier", q => q.eq("identifier", identifier)).unique();
    const now = Date.now();
    const remaining = bucket
      ? Math.min(10, bucket.attemptsLeft + (now - bucket.lastAttemptTime) / 360000)
      : 10;
    if (remaining < 1) return null;
    const update = { attemptsLeft: remaining - 1, lastAttemptTime: now };
    if (bucket) await ctx.db.patch(bucket._id, update);
    else await ctx.db.insert("authRateLimits", { identifier, ...update });
    return { id: identifier, hash: account.secret, userId: account.userId };
  },
});

export const finish = internalMutation({
  args: { id: v.id("authAccounts"), hash: v.string(), userId: v.id("users"), email: v.string() },
  handler: async (ctx, { id, hash, userId, email }) => {
    // A password reset or account deletion during verification invalidates the attempt.
    const account = await ctx.db.get(id);
    if (account?.secret !== hash || account.userId !== userId || account.provider !== "password" ||
        account.providerAccountId !== email || !(await ctx.db.get(userId))) return null;
    const bucket = await ctx.db.query("authRateLimits")
      .withIndex("identifier", q => q.eq("identifier", id)).unique();
    if (bucket) await ctx.db.delete(bucket._id);
    return { userId };
  },
});
