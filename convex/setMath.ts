import { parseUtcDateKey, shiftUtcDateKey } from "./date";

export const MAX_SETS_PER_EXERCISE = 30;
export type WorkoutSet = {
  workoutDayId: string;
  exerciseId: string;
  exerciseName: string;
  dayName: string;
  date: string;
  setNumber: number;
  reps?: number;
  weightKg?: number;
  holdSeconds?: number;
};
export function setWeekBounds(today: string, mode: "current" | "completed") {
  const monday = shiftUtcDateKey(
    today,
    -((parseUtcDateKey(today).getUTCDay() + 6) % 7),
  );
  const start = mode === "completed" ? shiftUtcDateKey(monday, -7) : monday;
  return {
    start,
    end: mode === "completed" ? shiftUtcDateKey(monday, -1) : today,
    calendarEnd: shiftUtcDateKey(start, 6),
    previousStart: shiftUtcDateKey(start, -7),
    previousEnd: shiftUtcDateKey(start, -1),
    inProgress: mode === "current",
  };
}
const round = (n: number) => Math.round(n * 1000) / 1000;
const nullableMax = (values: number[]) =>
  values.length ? Math.max(...values) : null;
function totals(sets: WorkoutSet[]) {
  return {
    sets: sets.length,
    sessions: new Set(sets.map((set) => set.date)).size,
    bestHold: nullableMax(
      sets.flatMap((set) =>
        set.holdSeconds === undefined ? [] : [set.holdSeconds],
      ),
    ),
    totalHold: sets.some((set) => set.holdSeconds !== undefined)
      ? round(sets.reduce((sum, set) => sum + (set.holdSeconds ?? 0), 0))
      : null,
    bestLoad: nullableMax(
      sets.flatMap((set) =>
        set.weightKg !== undefined
          ? [set.weightKg]
          : set.reps !== undefined
            ? [0]
            : [],
      ),
    ),
    bestReps: nullableMax(
      sets.flatMap((set) => (set.reps === undefined ? [] : [set.reps])),
    ),
  };
}
export type SetTotals = ReturnType<typeof totals>;
export type WeeklySetMetric = {
  key: string;
  dayId: string;
  exerciseId: string;
  name: string;
  dayName: string;
  mode: "hold" | "reps";
  load: number | null;
  current: SetTotals;
  previous: SetTotals;
  currentBestLoadReps: number | null;
  previousBestLoadReps: number | null;
};
/** Never mix timed holds at different external loads, exercise IDs or workout days. */
export function summarizeSetWeeks(
  sets: WorkoutSet[],
  bounds: ReturnType<typeof setWeekBounds>,
): WeeklySetMetric[] {
  const groups = new Map<string, WorkoutSet[]>();
  for (const set of sets) {
    if (set.date < bounds.previousStart || set.date > bounds.end) continue;
    const key = JSON.stringify([
      set.workoutDayId,
      set.exerciseId,
      set.holdSeconds === undefined ? "reps" : "hold",
      set.holdSeconds === undefined ? null : (set.weightKg ?? 0),
    ]);
    const group = groups.get(key) ?? [];
    group.push(set);
    groups.set(key, group);
  }
  return Array.from(groups, ([key, group]) => {
    group.sort(
      (a, b) => b.date.localeCompare(a.date) || b.setNumber - a.setNumber,
    );
    const currentSets = group.filter((set) => set.date >= bounds.start);
    const previousSets = group.filter((set) => set.date <= bounds.previousEnd);
    const current = totals(currentSets),
      previous = totals(previousSets),
      latest = group[0];
    const repsAtBestLoad = (rows: WorkoutSet[], load: number | null) =>
      nullableMax(
        rows
          .filter(
            (set) =>
              load !== null &&
              (set.weightKg ?? (set.reps !== undefined ? 0 : null)) === load,
          )
          .flatMap((set) => (set.reps === undefined ? [] : [set.reps])),
      );
    return {
      key,
      dayId: latest.workoutDayId,
      exerciseId: latest.exerciseId,
      name: latest.exerciseName,
      dayName: latest.dayName,
      mode:
        latest.holdSeconds === undefined
          ? ("reps" as const)
          : ("hold" as const),
      load: latest.holdSeconds === undefined ? null : (latest.weightKg ?? 0),
      current,
      previous,
      currentBestLoadReps: repsAtBestLoad(currentSets, current.bestLoad),
      previousBestLoadReps: repsAtBestLoad(previousSets, previous.bestLoad),
    };
  }).sort(
    (a, b) =>
      Number(b.current.sets > 0) - Number(a.current.sets > 0) ||
      a.name.localeCompare(b.name),
  );
}
export function setDelta(current: number | null, previous: number | null) {
  return current === null || previous === null
    ? null
    : round(current - previous);
}
