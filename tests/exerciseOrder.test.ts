/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import schema from "../convex/schema";
import { api } from "../convex/_generated/api";

test("reorder preserves records, warmups and ownership", async () => {
  const db = convexTest(schema, import.meta.glob("../convex/**/*.{ts,js}"));
  const userId = await db.run(ctx => ctx.db.insert("users", {}));
  const otherId = await db.run(ctx => ctx.db.insert("users", {}));
  const exercises = ["a", "warm", "b", "c"].map((id, i) => ({
    id, name: id, order: i + 1, sets: i + 2, reps: "10", isWarmup: i === 1,
    muscles: i === 2 ? "Back" : "Chest", notes: id, completed: i === 3,
  }));
  const dayId = await db.run(ctx => ctx.db.insert("workoutDays", {
    userId, exercises, name: "Day", order: 1, isActive: true,
  }));
  const user = db.withIdentity({ subject: userId + "|test" });
  const other = db.withIdentity({ subject: otherId + "|test" });
  const reorder = api.workouts.reorderExercises;
  const ids = ["c", "b", "a"];
  await expect(other.mutation(reorder, { dayId, ids })).rejects.toThrow("not found");
  for (const bad of [["a"], ["a","a","b"], ["a","b","warm"], ["a","b","x"]]) {
    await expect(user.mutation(reorder, { dayId, ids: bad })).rejects.toThrow("changed");
  }
  await user.mutation(reorder, { dayId, ids });
  expect(await db.run(async ctx => (await ctx.db.get(dayId))?.exercises))
    .toEqual([3, 1, 2, 0].map((index, i) => ({ ...exercises[index], order: i + 1 })));
});
