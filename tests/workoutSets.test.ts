/// <reference types="vite/client" />
import { expect, test } from "vitest";
import { convexTest } from "convex-test";
import schema from "../convex/schema";
import { api } from "../convex/_generated/api";
import { getUtcDateKey, shiftUtcDateKey } from "../convex/date";
import {
  setWeekBounds,
  summarizeSetWeeks,
  setDelta,
  type WorkoutSet,
} from "../convex/setMath";
const modules = import.meta.glob("../convex/**/*.{ts,js}");
const dateKey = getUtcDateKey();
async function setup() {
  const t = convexTest(schema, modules),
    userId = await t.run((ctx) => ctx.db.insert("users", { name: "Owner" }));
  const otherId = await t.run((ctx) =>
    ctx.db.insert("users", { name: "Other" }),
  );
  const user = t.withIdentity({ subject: `${userId}|session` }),
    other = t.withIdentity({ subject: `${otherId}|other` });
  const dayId = await t.run((ctx) =>
    ctx.db.insert("workoutDays", {
      userId,
      name: "Push",
      order: 0,
      isActive: true,
      exercises: [
        {
          id: "hold",
          name: "Adv tuck",
          sets: 4,
          reps: "5s",
          completed: false,
          order: 0,
        },
      ],
    }),
  );
  return { t, user, other, userId, otherId, dayId };
}
test("sets save individually, edits are idempotent, and completed checkmarks and legacy history stay intact", async () => {
  const { t, user, userId, dayId } = await setup();
  const progressId = await t.run((ctx) =>
    ctx.db.insert("workoutProgress", {
      userId,
      date: dateKey,
      workoutDayId: dayId,
      dayLabel: "Push",
      completedExercises: ["hold"],
      totalExercises: 1,
      completionRate: 100,
      completedWorkout: true,
      exerciseResults: [
        { exerciseId: "hold", name: "Adv tuck", holdSeconds: 4 },
      ],
    }),
  );
  const original = await t.run((ctx) => ctx.db.get(progressId));
  const args = { dayId, exerciseId: "hold", dateKey };
  const first = await user.mutation(api.workouts.logSet, {
    ...args,
    setNumber: 1,
    holdSeconds: 6,
  });
  await user.mutation(api.workouts.logSet, {
    ...args,
    setNumber: 2,
    holdSeconds: 5,
  });
  expect(
    await user.mutation(api.workouts.logSet, {
      ...args,
      setNumber: 1,
      reps: 8,
      weightKg: 10,
    }),
  ).toBe(first);
  await user.mutation(api.workouts.logSet, {
    ...args,
    setNumber: 1,
    holdSeconds: 7,
  });
  const rows = await user.query(api.workouts.getSetHistory, args);
  expect(rows).toHaveLength(2);
  expect(rows.find((row) => row.setNumber === 1)).toMatchObject({
    holdSeconds: 7,
  });
  expect(rows.find((row) => row.setNumber === 1)).not.toHaveProperty(
    "weightKg",
  );
  expect(rows.find((row) => row.setNumber === 1)).not.toHaveProperty("reps");
  expect(await t.run((ctx) => ctx.db.get(progressId))).toEqual(original);
  expect(await t.run((ctx) => ctx.db.query("workoutStats").collect())).toEqual(
    [],
  );
});
test("set recording validates ownership, set slots, measurements and date bounds", async () => {
  const { t, user, other, dayId } = await setup();
  const args = { dayId, exerciseId: "hold", dateKey, setNumber: 1 };
  for (const invalid of [
    {},
    { holdSeconds: 0 },
    { holdSeconds: Infinity },
    { holdSeconds: 3, reps: 4 },
    { reps: 1.5 },
    { weightKg: -2 },
    { weightKg: NaN },
    { weightKg: 1001 },
    { holdSeconds: 3601 },
    { holdSeconds: 3, setNumber: 31 },
    { holdSeconds: 3, setNumber: 0 },
    { holdSeconds: 3, dateKey: shiftUtcDateKey(dateKey, -7) },
    { holdSeconds: 3, exerciseId: "absent" },
  ])
    await expect(
      user.mutation(api.workouts.logSet, { ...args, ...invalid }),
    ).rejects.toThrow();
  await expect(
    t.mutation(api.workouts.logSet, { ...args, weightKg: 12 }),
  ).rejects.toThrow(/authenticated/);
  await expect(
    other.mutation(api.workouts.logSet, { ...args, weightKg: 12 }),
  ).rejects.toThrow(/not found/);
  await user.mutation(api.workouts.logSet, { ...args, weightKg: 12 });
  await user.mutation(api.workouts.logSet, {
    ...args,
    setNumber: 2,
    weightKg: 5,
    holdSeconds: 8.5,
  });
  expect(
    await other.query(api.workouts.getSetHistory, {
      dayId,
      exerciseId: "hold",
      dateKey,
    }),
  ).toEqual([]);
  expect(
    (
      await other.query(api.workouts.getWeeklySets, {
        dateKey,
        mode: "current",
      })
    ).exercises,
  ).toEqual([]);
});
test("today's corrections remove only the owned set, preserve older entries, and account deletion cleans up sets", async () => {
  const { t, user, other, userId, dayId } = await setup();
  const id = await user.mutation(api.workouts.logSet, {
    dayId,
    exerciseId: "hold",
    dateKey,
    setNumber: 1,
    reps: 8,
  });
  await expect(
    other.mutation(api.workouts.deleteSet, { setId: id, dateKey }),
  ).rejects.toThrow(/not found/);
  const old = await t.run((ctx) =>
    ctx.db.insert("workoutSets", {
      userId,
      workoutDayId: dayId,
      exerciseId: "hold",
      exerciseName: "Adv tuck",
      dayName: "Push",
      date: shiftUtcDateKey(dateKey, -10),
      setNumber: 1,
      holdSeconds: 4,
    }),
  );
  await expect(
    user.mutation(api.workouts.deleteSet, { setId: old, dateKey }),
  ).rejects.toThrow(/today/);
  await user.mutation(api.workouts.deleteSet, { setId: id, dateKey });
  expect(await t.run((ctx) => ctx.db.get(old))).not.toBeNull();
  await user.mutation(api.account.deleteMyAccount, { confirmation: "DELETE" });
  expect(await t.run((ctx) => ctx.db.query("workoutSets").collect())).toEqual(
    [],
  );
});
const sample = (
  date: string,
  number: number,
  fields: Partial<WorkoutSet>,
): WorkoutSet => ({
  workoutDayId: "push",
  exerciseId: "hold",
  exerciseName: "Adv tuck",
  dayName: "Push",
  date,
  setNumber: number,
  ...fields,
});
test("weekly hold totals and best holds use matching loads, calendar weeks and actual set counts", () => {
  const bounds = setWeekBounds("2026-11-15", "current");
  expect(bounds).toMatchObject({
    start: "2026-11-09",
    end: "2026-11-15",
    previousStart: "2026-11-02",
    previousEnd: "2026-11-08",
  });
  const rows = summarizeSetWeeks(
    [
      sample("2026-11-02", 1, { holdSeconds: 5 }),
      sample("2026-11-02", 2, { holdSeconds: 4 }),
      sample("2026-11-09", 1, { holdSeconds: 7 }),
      sample("2026-11-11", 1, { holdSeconds: 6 }),
      sample("2026-11-12", 1, { holdSeconds: 2, weightKg: 5 }),
      sample("2026-11-16", 1, { holdSeconds: 100 }),
      sample("2026-11-01", 1, { holdSeconds: 100 }),
    ],
    bounds,
  );
  expect(rows).toHaveLength(2);
  const body = rows.find((row) => row.load === 0)!;
  expect(body.current).toMatchObject({
    bestHold: 7,
    totalHold: 13,
    sets: 2,
    sessions: 2,
  });
  expect(body.previous).toMatchObject({
    bestHold: 5,
    totalHold: 9,
    sets: 2,
    sessions: 1,
  });
  expect(setDelta(body.current.totalHold, body.previous.totalHold)).toBe(4);
  const weighted = rows.find((row) => row.load === 5)!;
  expect(weighted.previous.bestHold).toBeNull();
  expect(
    setDelta(weighted.current.bestHold, weighted.previous.bestHold),
  ).toBeNull();
});
test("load changes retain reps context and never merge other exercises or days", () => {
  const bounds = setWeekBounds("2026-11-15", "current");
  const rows = summarizeSetWeeks(
    [
      sample("2026-11-03", 1, { exerciseId: "press", reps: 10, weightKg: 10 }),
      sample("2026-11-10", 1, { exerciseId: "press", reps: 6, weightKg: 12 }),
      sample("2026-11-10", 2, { exerciseId: "press", reps: 8, weightKg: 12 }),
      sample("2026-11-10", 1, {
        workoutDayId: "pull",
        exerciseId: "press",
        weightKg: 100,
      }),
    ],
    bounds,
  );
  expect(rows).toHaveLength(2);
  const press = rows.find((row) => row.dayId === "push")!;
  expect(setDelta(press.current.bestLoad, press.previous.bestLoad)).toBe(2);
  expect(press.currentBestLoadReps).toBe(8);
  expect(press.previousBestLoadReps).toBe(10);
  expect(setDelta(0.3, 0.1)).toBe(0.2);
  expect(setWeekBounds("2026-01-05", "completed")).toMatchObject({
    start: "2025-12-29",
    end: "2026-01-04",
    previousStart: "2025-12-22",
  });
});
test("weekly query reads saved sets for the account and reflects a corrected value", async () => {
  const { t, user, dayId, userId } = await setup();
  const bounds = setWeekBounds(dateKey, "current");
  await t.run((ctx) =>
    ctx.db.insert("workoutSets", {
      userId,
      workoutDayId: dayId,
      exerciseId: "hold",
      exerciseName: "Adv tuck",
      dayName: "Push",
      date: bounds.previousStart,
      setNumber: 1,
      holdSeconds: 5,
    }),
  );
  await user.mutation(api.workouts.logSet, {
    dayId,
    exerciseId: "hold",
    dateKey,
    setNumber: 1,
    holdSeconds: 7,
  });
  let result = await user.query(api.workouts.getWeeklySets, {
    dateKey,
    mode: "current",
  });
  expect(result.exercises[0].current.bestHold).toBe(7);
  expect(result.exercises[0].previous.bestHold).toBe(5);
  await user.mutation(api.workouts.logSet, {
    dayId,
    exerciseId: "hold",
    dateKey,
    setNumber: 1,
    holdSeconds: 6,
  });
  result = await user.query(api.workouts.getWeeklySets, {
    dateKey,
    mode: "current",
  });
  expect(result.exercises[0].current).toMatchObject({
    bestHold: 6,
    totalHold: 6,
    sets: 1,
  });
});

test("blank load with recorded reps is bodyweight, so adding load has a real zero baseline", () => {
  const [row] = summarizeSetWeeks(
    [
      sample("2026-11-03", 1, { reps: 8 }),
      sample("2026-11-10", 1, { reps: 6, weightKg: 5 }),
    ],
    setWeekBounds("2026-11-15", "current"),
  );
  expect(row.previous.bestLoad).toBe(0);
  expect(row.previousBestLoadReps).toBe(8);
  expect(setDelta(row.current.bestLoad, row.previous.bestLoad)).toBe(5);
});
