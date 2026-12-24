import { groupExercises, moveItem } from "../lib/exerciseOrder";
import { ChoiceSelect } from "./ChoiceSelect";
import { WORKOUT_SPLITS, resolveWorkoutSplit, type WorkoutSplit } from "../lib/workoutSplits";
import { muscleLabel } from "../i18n/fitness";
import { t as tr, useLocale } from "../i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Id } from "../../convex/_generated/dataModel";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { useTheme } from "../contexts/ThemeContext";
import { useSound } from "../contexts/SoundContext";
import { toast } from "sonner";
import { useLocalDateKey } from "../hooks/useLocalDateKey";
import { ExerciseResultLog } from "./ExerciseResultLog";

type WorkoutDay = {
  _id: Id<"workoutDays">;
  name: string;
  warmupNotes?: string;
  order: number;
  exercises: {
    id: string;
    name: string;
    sets: number;
    reps: string | number;
    weight?: number;
    duration?: number;
    completed?: boolean;
    muscles?: string;
    isWarmup?: boolean;
    notes?: string;
    order?: number;
  }[];
};

const MUSCLE_CATEGORIES = [
  "Chest",
  "Back",
  "Shoulders",
  "Biceps",
  "Triceps",
  "Legs",
  "Glutes",
  "Abs",
  "Calves",
  "Forearms/Grip",
  "Cardio",
  "Full Body",
  "Mobility",
  "Other",
] as const;

const SPLITS = {
  days: {
    get label() { return tr("Days Split (Day 1 → Day 7)"); },
    names: WORKOUT_SPLITS.days,
  },
  ppl: {
    get label() { return tr("Push / Pull / Legs"); },
    names: WORKOUT_SPLITS.ppl,
  },
  bro: {
    get label() { return tr("Bro Split"); },
    names: WORKOUT_SPLITS.bro,
  },
  arnold: {
    get label() { return tr("Arnold Split"); },
    names: WORKOUT_SPLITS.arnold,
  },
} as const;

function rgbaFromRgb(rgb: string, a: number) {
  // rgb like "rgb(34, 211, 238)"
  const m = rgb.match(/rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)/i);
  if (!m) return `rgba(255,255,255,${a})`;
  return `rgba(${m[1]},${m[2]},${m[3]},${a})`;
}

export function WorkoutPage() {
  useLocale();
  const { getThemeColors } = useTheme();
  const colors = getThemeColors();
  const accent = colors.primary;
  const { play } = useSound();
  const dateKey = useLocalDateKey();

  // IMPORTANT: keep `undefined` while loading so we don't accidentally create defaults too early.
  const rawDays = useQuery(api.workouts.getWorkoutDays);
  const daysLoading = rawDays === undefined;
  const days = (rawDays ?? []) as WorkoutDay[];

  const stats = useQuery(api.workouts.getWorkoutStats);
  const resultHistory = useQuery(api.workouts.getExerciseResults, { dateKey });
  const copyDay = useMutation(api.workouts.copyWorkoutDay);
  const [copyName, setCopyName] = useState("");
  const [copyOpen, setCopyOpen] = useState(false);
  const [copying, setCopying] = useState(false);
  const copyLock = useRef(false);
  const workoutLock = useRef(false);
  const [workoutBusy, setWorkoutBusy] = useState(false);

  const updateDay = useMutation(api.workouts.updateWorkoutDay);
  const deleteDay = useMutation(api.workouts.deleteWorkoutDay);

  const addExercise = useMutation(api.workouts.addExercise);
  const updateExercise = useMutation(api.workouts.updateExercise);
  const deleteExercise = useMutation(api.workouts.deleteExercise);

  const toggleComplete = useMutation(api.workouts.toggleExerciseComplete);
  const completeWorkout = useMutation(api.workouts.completeWorkout);
  const applyWorkoutSplit = useMutation(api.workouts.applyWorkoutSplit);

  const [selectedIdx, setSelectedIdx] = useState(0);

  // Optimistic exercises (fallback if Convex sync is slow / mobile network hiccups)
  const [optimisticExercises, setOptimisticExercises] = useState<Record<string, WorkoutDay["exercises"]>>({});


  // Setup is explicit and atomic: opening the page never creates or resets data.

  useEffect(() => {
    if (selectedIdx >= days.length) setSelectedIdx(0);
  }, [days.length, selectedIdx]);

  const selectedDay = days[selectedIdx];

  // Convex: skip query until we actually have a selected day
  const todayProgress = useQuery(
    api.workouts.getTodayWorkoutProgress,
    selectedDay ? { dayId: selectedDay._id, dateKey } : ("skip" as any)
  );

  const completedSet = useMemo(() => {
    const arr = (todayProgress as any)?.completedExercises;
    return new Set<string>(Array.isArray(arr) ? arr : []);
  }, [todayProgress]);


  const mergedDayExercises = useMemo(() => {
  if (!selectedDay) return [];
  const base = Array.isArray(selectedDay.exercises) ? selectedDay.exercises : [];
  const extras = optimisticExercises[String(selectedDay._id)] ?? [];
  if (!extras.length) return base;

  const baseIds = new Set(base.map((e) => e.id));
  return [...base, ...extras.filter((e) => !baseIds.has(e.id))];
  }, [selectedDay, optimisticExercises]);


  // If Convex later returns the same exercises, drop the optimistic copies.
  useEffect(() => {
  if (!selectedDay) return;
  const dayKey = String(selectedDay._id);
  const extras = optimisticExercises[dayKey];
  if (!extras?.length) return;

  const baseIds = new Set((selectedDay.exercises ?? []).map((e) => e.id));
  const remaining = extras.filter((e) => !baseIds.has(e.id));
  if (remaining.length === extras.length) return;

  setOptimisticExercises((prev) => {
    const next = { ...prev };
    if (remaining.length) next[dayKey] = remaining;
    else delete next[dayKey];
    return next;
  });
  }, [selectedDay, optimisticExercises]);

// Warmups are removed from the UI; we also hide existing warmup exercises to avoid confusion.
  const grouped = useMemo(() => groupExercises(mergedDayExercises), [mergedDayExercises]);
  const orderedExercises = grouped.flatMap(group => group.items);

  const total = orderedExercises.length;
  const done = orderedExercises.reduce(
    (acc, ex) => acc + (completedSet.has(ex.id) ? 1 : 0),
    0
  );
  const rate = total > 0 ? (done / total) * 100 : 0;

  // ---- Split switcher ----
  const [splitChoice, setSplitChoice] = useState<WorkoutSplit | null>(null);
  const splitKey = resolveWorkoutSplit(rawDays, splitChoice);
  const templateKey = splitKey === "current" || splitKey === "loading" ? null : splitKey;
  const [showSplitConfirm, setShowSplitConfirm] = useState(false);
  const [applyingSplit, setApplyingSplit] = useState(false);
  const splitLock = useRef(false);
  const [splitPreviewNames, setSplitPreviewNames] = useState<string[] | null>(null);

  const applySplitTemplate = () => {
    if (daysLoading || applyingSplit || !templateKey) return;
    setShowSplitConfirm(true);
  };

  const confirmApplySplit = async () => {
    if (splitLock.current || !templateKey || daysLoading) return;
    splitLock.current = true;
    const template = [...SPLITS[templateKey].names];
    setShowSplitConfirm(false);
    setApplyingSplit(true);
    try {
      await applyWorkoutSplit({ names: template });
      setSelectedIdx(0);
      setSplitPreviewNames(null);
      toast.success(tr("Split applied"));
    } catch (e: any) {
      setSplitPreviewNames(null);
      toast.error(e?.message ?? tr("Failed to apply split"));
    } finally {
      splitLock.current = false;
      setApplyingSplit(false);
    }
  };

  // ---- Edit Day modal ----
  const [dayModalOpen, setDayModalOpen] = useState(false);
  const [dayEditId, setDayEditId] = useState<Id<"workoutDays"> | null>(null);
  const [dayName, setDayName] = useState("");

  const openEditDay = () => {
    if (!selectedDay) return;
    setDayEditId(selectedDay._id);
    setDayName(selectedDay.name);
    setDayModalOpen(true);
  };

  const saveDay = async () => {
    if (!dayEditId) return;
    const n = dayName.trim();
    if (!n) return toast.error(tr("Day name is required"));

    try {
      await updateDay({ dayId: dayEditId, name: n, warmupNotes: undefined });
      toast.success(tr("Day updated"));
      setDayModalOpen(false);
    } catch (e: any) {
      toast.error(e?.message ?? tr("Failed"));
    }
  };

  // ---- Exercise modal ----
  const [exModalOpen, setExModalOpen] = useState(false);
  const [exEditId, setExEditId] = useState<string | null>(null);
  const [exName, setExName] = useState("");
  const [setsInput, setSetsInput] = useState("3");
  const [exReps, setExReps] = useState("8-12");
  const [exMuscles, setExMuscles] = useState<(typeof MUSCLE_CATEGORIES)[number]>(
    "Chest"
  );
  const [exNotes, setExNotes] = useState("");
  const [savingExercise, setSavingExercise] = useState(false);
  const saveExerciseLock = useRef(false);
  const [exerciseError, setExerciseError] = useState("");

  const openAddExercise = (prefillMuscle?: string) => {
    if (!selectedDay) return;
    setExerciseError("");
    setExEditId(null);
    setExName("");
    setSetsInput("3");
    setExReps("8-12");

    const hit = (MUSCLE_CATEGORIES as readonly string[]).find(
      (m) => m.toLowerCase() === (prefillMuscle ?? "").toLowerCase()
    );
    setExMuscles((hit as any) ?? "Chest");

    setExNotes("");
    setExModalOpen(true);
  };

  const openEditExercise = (ex: WorkoutDay["exercises"][number]) => {
    setExerciseError("");
    setExEditId(ex.id);
    setExName(ex.name);
    setSetsInput(String(ex.sets));
    setExReps(String(ex.reps));

    const hit = (MUSCLE_CATEGORIES as readonly string[]).find(
      (m) => m.toLowerCase() === (ex.muscles ?? "").toLowerCase()
    );
    setExMuscles((hit as any) ?? "Other");

    setExNotes(ex.notes ?? "");
    setExModalOpen(true);
  };

  const saveExercise = async () => {
    if (!selectedDay || saveExerciseLock.current) return;
    setExerciseError("");
    const n = exName.trim();
    const r = exReps.trim();
    const m = String(exMuscles).trim();
    if (!n) return toast.error(tr("Exercise name is required"));
    if (!r) return toast.error(tr("Reps is required"));
    if (!m) return toast.error(tr("Muscles is required"));
    const exSets = Number(setsInput);
    if (!Number.isInteger(exSets) || exSets < 1 || exSets > 100) {
      setExerciseError(tr("Sets must be a whole number from 1 to 100."));
      return;
    }

    saveExerciseLock.current = true;
    setSavingExercise(true);
    try {
      if (exEditId) {
        await updateExercise({
          dayId: selectedDay._id,
          exerciseId: exEditId,
          name: n,
          sets: exSets,
          reps: r,
          muscles: m,
          isWarmup: false,
          notes: exNotes.trim() || undefined,
        });
        toast.success(tr("Exercise updated"));
      } else {
        const created = await addExercise({
  dayId: selectedDay._id,
  name: n,
  sets: exSets,
  reps: r,
  muscles: m,
  isWarmup: false,
  notes: exNotes.trim() || undefined,
});

// If the network is flaky, Convex query updates can lag on mobile.
// Show the new exercise immediately as a fallback.
if (created && typeof (created as any).id === "string") {
  const dayKey = String(selectedDay._id);
  setOptimisticExercises((prev) => {
    const current = prev[dayKey] ?? [];
    return { ...prev, [dayKey]: [...current, created as any] };
  });
}

toast.success(tr("Exercise added"));
play("notification", 0.9);
      }
      setExModalOpen(false);
    } catch (e: any) {
      setExerciseError(e?.message ?? tr("Couldn't save. Your entry is still here—please try again."));
    } finally {
      saveExerciseLock.current = false;
      setSavingExercise(false);
    }
  };

  const doDeleteExercise = async () => {
    if (!selectedDay || !exEditId) return;
    try {
      await deleteExercise({ dayId: selectedDay._id, exerciseId: exEditId });
      toast.success(tr("Exercise moved to My workspace → Recently deleted."));
      setExModalOpen(false);
    } catch (e: any) {
      toast.error(e?.message ?? tr("Failed"));
    }
  };

  const doToggle = async (exerciseId: string) => {
    if (!selectedDay || workoutLock.current || todayProgress === undefined) return;
    workoutLock.current = true;
    setWorkoutBusy(true);
    const willComplete = !completedSet.has(exerciseId);
    try {
      const res: any = await toggleComplete({ dayId: selectedDay._id, exerciseId, dateKey });

      // Reward only when marking an exercise as complete (not when unchecking)
      if (willComplete) {
        const nextRate = typeof res?.completionRate === "number" ? res.completionRate : undefined;
        if (nextRate !== undefined && nextRate >= 99.9) {
          play("complete", 1.1);
        } else {
          play("success", 0.75);
        }
      }
    } catch (e: any) {
      toast.error(e?.message ?? tr("Failed"));
    } finally {
      workoutLock.current = false;
      setWorkoutBusy(false);
    }
  };

  const doCompleteWorkout = async () => {
    if (!selectedDay || workoutLock.current || todayProgress === undefined) return;
    workoutLock.current = true;
    setWorkoutBusy(true);
    try {
      await completeWorkout({ dayId: selectedDay._id, dateKey });
      play("complete", 1.15);
      toast.success(tr("Workout saved as complete."));
    } catch (e: any) {
      toast.error(e?.message ?? tr("Could not complete workout"));
    } finally {
      workoutLock.current = false;
      setWorkoutBusy(false);
    }
  };

  // Delete day modal
  const [confirmDeleteDay, setConfirmDeleteDay] = useState(false);
  const doDeleteDay = async () => {
    if (!selectedDay) return;
    try {
      await deleteDay({ dayId: selectedDay._id });
      toast.success(tr("Day moved to My workspace → Recently deleted."));
      setConfirmDeleteDay(false);
    } catch (e: any) {
      toast.error(e?.message ?? tr("Failed"));
    }
  };

  const glow = rgbaFromRgb(accent, 0.18);
  const glowSoft = rgbaFromRgb(accent, 0.10);

  return (
    <div className="space-y-6 sm:space-y-8">
      {/* Header */}
      <div className="text-center pt-2 sm:pt-4 animate-float-in">
        <div className="relative inline-block">
          <h1
            className="text-3xl sm:text-4xl md:text-5xl font-extrabold tracking-tight"
            style={{ color: colors.primary }}
          >
            {tr("Workout Routine")} </h1>
          <div
            className="absolute -inset-4 sm:-inset-6 blur-2xl opacity-60 pointer-events-none"
            style={{
              background: `radial-gradient(circle, ${glow}, transparent 60%)`,
            }}
          />
        </div>

        <p className="mt-2 sm:mt-3 text-sm sm:text-base" style={{ color: "rgba(255,255,255,0.65)" }}>
          {tr("Build strength, one rep at a time")} </p>

        <div className="mt-3 sm:mt-4 flex justify-center">
          <div
            className="h-[3px] w-20 sm:w-28 rounded-full"
            style={{
              background: `linear-gradient(90deg, transparent, ${accent}, transparent)`,
              boxShadow: `0 0 18px ${glowSoft}`,
            }}
          />
        </div>
      </div>

      {/* Split selector */}
      <div
        className="rounded-2xl border bg-black/30 p-3 sm:p-4 md:p-5"
        style={{ borderColor: rgbaFromRgb(accent, 0.18) }}
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="text-sm font-semibold text-white">{tr("Split Template")}</div>
            <div className="text-xs text-white/45">{tr("Optional: apply a template to rename your workout days.")}</div>
          </div>

          <div className="flex gap-2">
            <ChoiceSelect label={tr("Split Template")} value={splitKey}
              placeholder={daysLoading ? tr("Loading workout…") : tr("Choose a template")}
              onChange={value => setSplitChoice(value as WorkoutSplit)} disabled={applyingSplit || daysLoading}
              className="min-w-0 flex-1 sm:flex-none sm:w-64"
              options={Object.entries(SPLITS).map(([value, item]) => ({value, label: item.label}))} />

            <button
              onClick={applySplitTemplate}
              disabled={applyingSplit || daysLoading || !templateKey}
              className="px-3 sm:px-4 py-2 rounded-xl font-semibold text-black text-sm whitespace-nowrap disabled:cursor-wait disabled:opacity-60"
              style={{
                background: `linear-gradient(90deg, ${rgbaFromRgb(accent, 1)}, ${rgbaFromRgb(accent, 0.75)})`,
                boxShadow: `0 0 22px ${rgbaFromRgb(accent, 0.14)}`,
              }}
            >
              {applyingSplit ? tr("Applying…") : tr("Apply")}
            </button>
          </div>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <StatCard title={tr("Total Workouts")} value={stats?.totalWorkouts ?? 0} delayMs={40} />
        <StatCard title={tr("Current Streak")} value={stats?.currentStreak ?? 0} delayMs={80} />
        <StatCard title={tr("Longest Streak")} value={stats?.longestStreak ?? 0} delayMs={120} />
        <StatCard
          title={tr("Avg Completion")}
          value={`${Math.round(stats?.averageCompletionRate ?? 0)}%`}
          delayMs={160}
        />
      </div>

      {/* Day tabs - Responsive grid layout */}
      <div className="relative">
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7 gap-2 sm:gap-3">
          <div className="contents">
            {days.map((d, i) => {
              const active = i === selectedIdx;
              const displayName = splitPreviewNames?.[i] ?? d.name;
              const isRestLike = displayName.toLowerCase().includes("rest");

              return (
                <button
                  key={d._id}
                  onClick={() => setSelectedIdx(i)}
                  className={[
                    "rounded-xl border px-3 sm:px-4 md:px-5 py-3 sm:py-4",
                    "transition-all duration-200",
                    "animate-float-in",
                    "bg-black/30 hover:bg-black/40",
                    active ? "scale-[1.02]" : "opacity-90",
                  ].join(" ")}
                  style={{
                    ["--delay" as any]: `${200 + i * 25}ms`,
                    borderColor: active ? rgbaFromRgb(accent, 0.55) : "rgba(255,255,255,0.10)",
                    boxShadow: active ? `0 0 24px ${rgbaFromRgb(accent, 0.18)}` : "none",
                  }}
                >
                  <div
                    className="text-[10px] sm:text-[11px]"
                    style={{ color: "rgba(255,255,255,0.45)" }}
                  >
                    {tr("Day")} {i + 1}
                  </div>
                  <div
                    className="text-xs sm:text-sm font-bold truncate"
                    style={{ color: active ? colors.primary : "rgba(255,255,255,0.80)" }}
                    title={displayName}
                  >
                    {displayName}
                  </div>
                  <div className="text-[10px] sm:text-[11px] mt-1" style={{ color: "rgba(255,255,255,0.45)" }}>
                    {isRestLike ? tr("Rest") : d.exercises.length ? tr("Train") : tr("Not set up")}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Loading hint */}
      {!daysLoading && days.length === 0 && <div className="rounded-2xl border border-dashed border-white/15 p-6 text-center"><h2 className="font-bold text-white">{tr("Build your first training week")}</h2><p className="mt-2 text-sm text-white/60">{tr("Choose a split above and apply it. Then add exercises to each day. Nothing is created until you choose.")}</p></div>}
      {daysLoading && (
        <div className="text-center text-white/50 text-sm">{tr("Loading workout…")}</div>
      )}

      {/* Main panel */}
      {selectedDay && (
        <div className="space-y-4 sm:space-y-5">
          {/* Top card */}
          <div
            className="rounded-2xl border bg-black/30 p-4 sm:p-5 md:p-6 animate-float-in"
            style={{
              ["--delay" as any]: "120ms",
              borderColor: rgbaFromRgb(accent, 0.25),
              boxShadow: `0 0 40px ${rgbaFromRgb(accent, 0.08)}`,
            }}
          >
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
              <div className="min-w-0 flex-1">
                <div className="text-base sm:text-lg md:text-xl font-bold text-white truncate">
                  {tr("Day")} {selectedIdx + 1}: {splitPreviewNames?.[selectedIdx] ?? selectedDay.name}
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-1 sm:gap-2">
                <button onClick={() => { setCopyName(tr("{0} copy", {0: selectedDay.name})); setCopyOpen(true); }} className="rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white/80">{tr("Copy day")}</button>
                <button
                  onClick={openEditDay}
                  className="px-2 sm:px-3 py-1.5 sm:py-2 rounded-lg sm:rounded-xl bg-white/5 border border-white/10 text-white/80 hover:bg-white/10 transition text-xs sm:text-sm"
                >
                  {tr("Edit")} </button>
                <button
                  onClick={() => setConfirmDeleteDay(true)}
                  className="px-2 sm:px-3 py-1.5 sm:py-2 rounded-lg sm:rounded-xl bg-red-500/10 border border-red-500/20 text-red-200 hover:bg-red-500/15 transition text-xs sm:text-sm"
                >
                  {tr("Delete")} </button>
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between gap-2 text-xs text-white/60">
              <span>
                {tr("Progress")} · {done}/{total} ({Math.round(rate)}%)
              </span>
              {total > 1 && (
                <ExerciseOrder key={selectedDay._id} dayId={selectedDay._id} groups={grouped} accent={accent} />
              )}
            </div>

            <div className="mt-2 sm:mt-3 h-2 w-full rounded-full bg-white/5 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${rate}%`,
                  background: `linear-gradient(90deg, ${rgbaFromRgb(accent, 1)}, ${rgbaFromRgb(accent, 0.55)})`,
                }}
              />
            </div>

            {total > 0 && (
              <button
                onClick={() => void doCompleteWorkout()}
                disabled={workoutBusy || todayProgress === undefined || todayProgress?.completedWorkout === true || rate < 70}
                className={[
                  "mt-4 w-full rounded-xl px-4 py-3 text-sm font-semibold transition",
                  (todayProgress as any)?.completedWorkout === true
                    ? "cursor-not-allowed border border-emerald-400/20 bg-emerald-400/10 text-emerald-200"
                    : rate >= 70
                      ? "text-black hover:brightness-110"
                      : "cursor-not-allowed border border-white/10 bg-white/[0.03] text-white/35",
                ].join(" ")}
                style={
                  rate >= 70 && (todayProgress as any)?.completedWorkout !== true
                    ? { background: `linear-gradient(90deg, ${rgbaFromRgb(accent, 1)}, ${rgbaFromRgb(accent, 0.72)})` }
                    : undefined
                }
              >
                {workoutBusy ? tr("Saving…") : (todayProgress as any)?.completedWorkout === true
                  ? tr("Workout Completed")
                  : rate >= 70
                    ? tr("Complete Workout")
                    : tr("Reach 70% to complete ({0}%)", {0: Math.round(rate)})}
              </button>
            )}
          </div>

          {/* No exercises */}
          {orderedExercises.length === 0 ? (
            <SectionCard title={tr("Exercises")} subtitle="" accent={accent}>
              <div className="space-y-3">
                <div className="text-white/55 text-sm">{tr("No exercises yet.")}</div>
                <button
                  onClick={() => openAddExercise()}
                  className="w-full rounded-xl border border-white/10 bg-white/[0.04] py-3 text-sm font-semibold text-white/80 transition hover:border-white/20 hover:bg-white/[0.07] hover:text-white"
                >
                  {tr("+ Add Exercise")} </button>
              </div>
            </SectionCard>
          ) : (
            grouped.map((g, gi) => (
              <div
                key={g.items[0].id}
                className="animate-float-in"
                style={{ ["--delay" as any]: `${180 + gi * 60}ms` }}
              >
                <SectionCard title={muscleLabel(g.title)} subtitle="" accent={accent}>
                <div className="space-y-2">
                  {g.items.map((ex, ei) => (
                    <div
                      key={ex.id}
                      className="animate-float-in rounded-xl border border-white/10 bg-black/25"
                      style={{ ["--delay" as any]: `${220 + gi * 60 + ei * 35}ms` }}
                    >
                      <ExerciseRow
                        ex={ex}
                        checked={completedSet.has(ex.id)}
                        disabled={workoutBusy || todayProgress === undefined || todayProgress?.completedWorkout === true}
                        onToggle={() => doToggle(ex.id)}
                        onEdit={() => openEditExercise(ex)}
                        accent={accent}
                      />
                      <ExerciseResultLog plannedSets={ex.sets} repTarget={ex.reps} dayId={selectedDay._id} exerciseId={ex.id} dateKey={dateKey} history={resultHistory?.filter(result => result.dayId === selectedDay._id && result.exerciseId === ex.id)} />
                    </div>
                  ))}
                  <button
                    onClick={() => openAddExercise(g.title)}
                    className="mt-2 w-full rounded-xl border border-white/10 bg-black/25 py-2.5 sm:py-3 text-sm text-white/70 hover:text-white/90 hover:bg-black/35 transition"
                  >
                    {tr("+ Add")} {g.title} {tr("Exercise")} </button>
                </div>
                </SectionCard>
              </div>
            ))
          )}

          {/* Quick add button */}
          <div className="max-w-4xl mx-auto animate-float-in" style={{ ["--delay" as any]: "520ms" }}>
            <button
              onClick={() => openAddExercise()}
              className="w-full rounded-2xl border border-white/10 bg-black/25 p-4 sm:p-5 text-white/70 hover:text-white/90 hover:border-white/20 transition"
              style={{ boxShadow: `0 0 40px ${rgbaFromRgb(accent, 0.06)}` }}
            >
              <div className="text-sm font-semibold">{tr("+ Add Exercise")}</div>
              <div className="text-xs text-white/40 mt-1">{tr("Pick a muscle category, set reps, done.")}</div>
            </button>
          </div>
        </div>
      )}

      {copyOpen && selectedDay && <Modal title={tr("Copy workout day")} accent={accent} onClose={() => { if (!copyLock.current) setCopyOpen(false); }}>
        <form className="space-y-4" onSubmit={async event => {
          event.preventDefault();
          if (copyLock.current || !copyName.trim()) return;
          copyLock.current = true; setCopying(true);
          try {
            await copyDay({ dayId: selectedDay._id, name: copyName.trim() });
            setCopyOpen(false); toast.success(tr("Day copied. The original and its history are unchanged."));
          } catch (error: any) { toast.error(error?.message ?? tr("Could not copy this day.")); }
          finally { copyLock.current = false; setCopying(false); }
        }}>
          <p className="text-sm text-white/60">{tr("Creates a new day with the same")} {selectedDay.exercises.length} {tr("exercises. Completion checkmarks and result history are not copied.")}</p>
          <label className="block text-sm text-white/70">{tr("New day name")}<input autoFocus required maxLength={80} value={copyName} onChange={event => setCopyName(event.target.value)} className="mt-2 w-full rounded-xl border border-white/15 bg-black/30 px-3 py-2 text-white" /></label>
          <button disabled={copying} className="w-full rounded-xl bg-[rgb(var(--sw-accent-rgb))] px-4 py-3 font-bold text-black disabled:opacity-50">{copying ? tr("Copying…") : tr("Create copy")}</button>
        </form>
      </Modal>}
      {/* Day modal */}
      {dayModalOpen && (
        <Modal onClose={() => setDayModalOpen(false)} accent={accent} title={tr("Edit Day")}>
          <div className="space-y-3">
            <label className="text-xs text-white/55">{tr("Day name")}</label>
            <input
              value={dayName}
              onChange={(e) => setDayName(e.target.value)}
              className="w-full rounded-xl bg-black/35 border border-white/10 px-3 py-2 text-white/90 placeholder:text-white/30 focus:outline-none focus:border-white/20"
              placeholder={tr("Push / Pull / Legs / Day 1...")}
              autoFocus
            />

            <div className="flex gap-2 pt-2">
              <button
                onClick={saveDay}
                className="flex-1 rounded-xl py-2 font-semibold text-black"
                style={{
                  background: `linear-gradient(90deg, ${rgbaFromRgb(accent, 1)}, ${rgbaFromRgb(accent, 0.75)})`,
                }}
              >
                {tr("Save")} </button>
              <button
                onClick={() => setDayModalOpen(false)}
                className="flex-1 rounded-xl py-2 font-semibold bg-white/10 text-white hover:bg-white/15 transition"
              >
                {tr("Cancel")} </button>
            </div>
          </div>
        </Modal>
      )}

      {/* Exercise modal */}
      {exModalOpen && selectedDay && (
        <Modal
          onClose={() => { if (!saveExerciseLock.current) setExModalOpen(false); }}
          accent={accent}
          title={exEditId ? tr("Edit Exercise") : tr("Add Exercise")}
        >
          <div className="space-y-3">
            <label className="text-xs text-white/55">{tr("Name")}</label>
            <input
              value={exName}
              onChange={(e) => setExName(e.target.value)}
              className="w-full rounded-xl bg-black/35 border border-white/10 px-3 py-2 text-white/90 placeholder:text-white/30 focus:outline-none focus:border-white/20"
              placeholder={tr("Exercise name")}
            />

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-white/55">{tr("Sets")}</label>
                <input
                  type="number"
                  min={1}
                  max={100}
                  step={1}
                  inputMode="numeric"
                  aria-label={tr("Sets")}
                  value={setsInput}
                  onChange={(e) => setSetsInput(e.target.value)}
                  className="w-full rounded-xl bg-black/35 border border-white/10 px-3 py-2 text-white/90 focus:outline-none focus:border-white/20"
                />
              </div>
              <div>
                <label className="text-xs text-white/55">{tr("Reps")}</label>
                <input
                  value={exReps}
                  onChange={(e) => setExReps(e.target.value)}
                  className="w-full rounded-xl bg-black/35 border border-white/10 px-3 py-2 text-white/90 placeholder:text-white/30 focus:outline-none focus:border-white/20"
                  placeholder={tr("8-12 / 30s hold")}
                />
              </div>
            </div>

            <label className="text-xs text-white/55">{tr("Muscle Category")}</label>
            <ChoiceSelect label={tr("Muscle Category")} value={exMuscles} onChange={value => setExMuscles(value)} className="w-full" options={MUSCLE_CATEGORIES.map(value => ({value, label: muscleLabel(value)}))} />

            <label className="text-xs text-white/55">{tr("Notes (optional)")}</label>
            <input
              value={exNotes}
              onChange={(e) => setExNotes(e.target.value)}
              className="w-full rounded-xl bg-black/35 border border-white/10 px-3 py-2 text-white/90 placeholder:text-white/30 focus:outline-none focus:border-white/20"
              placeholder={tr("Optional notes")}
            />

            {exerciseError && <p role="alert" className="text-sm text-red-300">{exerciseError}</p>}
            <div className="flex gap-2 pt-2">
              <button
                disabled={savingExercise}
                onClick={saveExercise}
                className="flex-1 rounded-xl py-2 font-semibold text-black"
                style={{
                  background: `linear-gradient(90deg, ${rgbaFromRgb(accent, 1)}, ${rgbaFromRgb(accent, 0.75)})`,
                }}
              >
                {savingExercise ? tr("Saving…") : tr("Save")}
              </button>

              {exEditId ? (
                <button disabled={savingExercise} onClick={() => { setExEditId(null); setExName(tr("{0} copy", {0: exName})); }} className="rounded-xl border border-white/10 px-3 py-2 text-sm text-white/80">{tr("Save as copy")}</button>
              ) : null}
              {exEditId ? (
                <button
                  disabled={savingExercise}
                  onClick={doDeleteExercise}
                  className="rounded-xl py-2 px-4 font-semibold bg-red-500/12 border border-red-500/20 text-red-200 hover:bg-red-500/18 transition"
                >
                  {tr("Delete")} </button>
              ) : (
                <button
                  onClick={() => setExModalOpen(false)}
                  className="flex-1 rounded-xl py-2 font-semibold bg-white/10 text-white hover:bg-white/15 transition"
                >
                  {tr("Cancel")} </button>
              )}
            </div>
          </div>
        </Modal>
      )}

      {/* Confirm delete day modal */}
      {confirmDeleteDay && (
        <Modal onClose={() => setConfirmDeleteDay(false)} accent={accent} title={tr("Delete this day?")}>
          <div className="text-white/70 text-sm">
            {tr("This removes the day from your active workouts. Restore it in My workspace → Recently deleted. Historical progress stays intact.")} </div>
          <div className="flex gap-2 pt-4">
            <button
              onClick={doDeleteDay}
              className="flex-1 rounded-xl py-2 font-semibold bg-red-500/15 border border-red-500/20 text-red-200 hover:bg-red-500/20 transition"
            >
              {tr("Delete")} </button>
            <button
              onClick={() => setConfirmDeleteDay(false)}
              className="flex-1 rounded-xl py-2 font-semibold bg-white/10 text-white hover:bg-white/15 transition"
            >
              {tr("Cancel")} </button>
          </div>
        </Modal>
      )}

      {/* Split confirmation modal */}
      {showSplitConfirm && templateKey && (
        <Modal onClose={() => setShowSplitConfirm(false)} accent={accent} title={tr("Apply Split?")}>
          <div className="text-white/70 text-sm mb-4">
            {days.length ? tr("Rename the first seven days using the ") : tr("Create seven days using the ")}<strong className="text-white">{SPLITS[templateKey].label}</strong> {tr("template? Existing exercises, notes, extra days and history will be kept.")} </div>
          <div className="flex gap-2">
            <button onClick={confirmApplySplit} className="flex-1 rounded-xl py-2 font-semibold text-black" style={{ background: `linear-gradient(90deg, ${rgbaFromRgb(accent, 1)}, ${rgbaFromRgb(accent, 0.75)})` }}>{tr("Apply")}</button>
            <button onClick={() => setShowSplitConfirm(false)} className="flex-1 rounded-xl py-2 font-semibold bg-white/10 text-white hover:bg-white/15 transition">{tr("Cancel")}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function StatCard({
  title,
  value,
  delayMs = 0,
}: {
  title: string;
  value: any;
  delayMs?: number;
}) {
  useLocale();
  return (
    <div
      className="rounded-2xl border border-white/10 bg-black/30 p-3 sm:p-4 animate-float-in"
      style={{ ["--delay" as any]: `${delayMs}ms` }}
    >
      <div className="text-xs text-white/55">{title}</div>
      <div className="mt-1 sm:mt-2 text-lg sm:text-xl font-bold text-white">{value}</div>
    </div>
  );
}

function SectionCard({
  title,
  subtitle,
  children,
  accent,
}: {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  accent: string;
}) {
  useLocale();
  return (
    <div
      className="rounded-2xl border bg-black/30 p-4 sm:p-5 md:p-6"
      style={{ borderColor: rgbaFromRgb(accent, 0.22) }}
    >
      <div className="flex items-baseline justify-between gap-4 mb-3 sm:mb-4">
        <div className="text-sm sm:text-base md:text-lg font-bold text-white">{title}</div>
        {subtitle ? <div className="text-xs text-white/45">{subtitle}</div> : null}
      </div>
      {children}
    </div>
  );
}

function ExerciseRow({
  ex,
  checked,
  disabled,
  onToggle,
  onEdit,
  accent,
}: {
  ex: { 
    id: string; 
    name: string; 
    sets: number; 
    reps: string | number; 
    weight?: number;
    duration?: number;
    completed?: boolean;
    muscles?: string; 
    isWarmup?: boolean;
    notes?: string;
    order?: number;
  };
  checked: boolean;
  disabled: boolean;
  onToggle: () => void;
  onEdit: () => void;
  accent: string;
}) {
  useLocale();
  return (
    <div className="rounded-t-xl hover:bg-black/35 transition p-3 sm:p-4 flex items-start gap-2 sm:gap-3">
      <button
        onClick={onToggle}
        disabled={disabled}
        aria-pressed={checked}
        aria-label={`${checked ? tr("Uncheck") : tr("Complete")} ${ex.name}`}
        className="mt-0.5 sm:mt-1 w-7 h-7 rounded-lg border flex items-center justify-center flex-shrink-0"
        style={{
          borderColor: checked ? rgbaFromRgb(accent, 0.8) : "rgba(255,255,255,0.18)",
          background: checked ? rgbaFromRgb(accent, 0.18) : "transparent",
        }}
        title={tr("Complete")}
      >
        {checked ? <span style={{ color: "white", fontSize: 10 }}>✓</span> : null}
      </button>

      <div className="flex-1 min-w-0">
        <div className="text-sm font-semibold text-white truncate">{ex.name}</div>
        <div className="mt-1 text-xs text-white/55">
          {ex.sets} {tr("sets ×")} {ex.reps} • {ex.muscles ? muscleLabel(ex.muscles) : tr("No muscle group")}
          {ex.notes ? <span className="text-white/40"> • {ex.notes}</span> : null}
        </div>
      </div>

      <button
        onClick={onEdit}
        className="px-2 sm:px-3 py-1.5 sm:py-2 rounded-lg sm:rounded-xl bg-white/5 border border-white/10 text-white/75 hover:bg-white/10 transition text-xs flex-shrink-0"
      >
        {tr("Edit")} </button>
    </div>
  );
}

function Modal({
  title,
  children,
  onClose,
  accent,
}: {
  title: string;
  children: React.ReactNode;
  onClose: () => void;
  accent: string;
}) {
  useLocale();
  const panel = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const previousFocus = document.activeElement as HTMLElement | null;
    document.body.style.overflow = "hidden";
    const focusables = () => Array.from(panel.current?.querySelectorAll<HTMLElement>("button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex='0']") ?? []);
    const initial = panel.current?.querySelector<HTMLElement>("[autofocus], input, select") ?? focusables()[0];
    initial?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); close.current(); }
      if (event.key === "Tab") {
        const items = focusables();
        const first = items[0];
        const last = items[items.length - 1];
        if (!first) { event.preventDefault(); return; }
        if (event.shiftKey && (document.activeElement === first || !panel.current?.contains(document.activeElement))) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && (document.activeElement === last || !panel.current?.contains(document.activeElement))) { event.preventDefault(); first.focus(); }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
      previousFocus?.focus();
    };
  }, []);

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] grid min-h-[100dvh] place-items-center overflow-hidden p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <button
        type="button"
        className="absolute inset-0 h-full w-full cursor-default bg-black/75"
        onClick={onClose}
        aria-label={tr("Close dialog")}
      />
      <div
        ref={panel}
        className="relative z-10 w-full max-w-lg max-h-[calc(100dvh-1.5rem)] overflow-y-auto overscroll-contain rounded-2xl border bg-[#090909] p-4 shadow-2xl animate-scale-in sm:max-h-[calc(100dvh-2rem)] sm:p-5 md:p-6"
        style={{
          borderColor: rgbaFromRgb(accent, 0.25),
          boxShadow: `0 0 60px ${rgbaFromRgb(accent, 0.10)}`,
        }}
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <div className="text-base font-bold text-white sm:text-lg">{title}</div>
          <button
            type="button"
            onClick={onClose}
            className="flex-shrink-0 rounded-lg px-2 py-1 text-white/60 transition hover:bg-white/5 hover:text-white/90"
            aria-label={tr("Close dialog")}
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}


type ExerciseGroup = { title: string; items: WorkoutDay["exercises"] };

function ExerciseOrder({ dayId, groups, accent }: {
  dayId: WorkoutDay["_id"];
  groups: ExerciseGroup[];
  accent: string;
}) {
  const reorder = useMutation(api.workouts.reorderExercises);
  const [draft, setDraft] = useState<ExerciseGroup[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [dragging, setDragging] = useState<string | null>(null);
  const close = () => { if (!saving) setDraft(null); };
  function move(groupIndex: number, id: string, to: number) {
    if (saving) return;
    setDraft(list => list?.map((group, index) => {
      if (index !== groupIndex) return group;
      const from = group.items.findIndex(ex => ex.id === id);
      return { ...group, items: moveItem(group.items, from, to) };
    }) ?? null);
  }
  function moveGroup(from: number, to: number) {
    setDraft(list => list && moveItem(list, from, to));
  }
  async function save() {
    if (!draft || saving) return;
    setSaving(true);
    try {
      await reorder({ dayId, ids: draft.flatMap(group => group.items.map(ex => ex.id)) });
      setDraft(null);
    } catch {
      toast.error(tr("Could not save order. Reopen and try again."));
    } finally {
      setSaving(false);
    }
  }
  const title = tr("Reorder exercises");
  const arrow = "h-11 w-11 shrink-0 rounded-lg text-xl hover:bg-white/10 disabled:opacity-20";
  return (
    <div className="shrink-0">
      <button type="button" aria-haspopup="dialog" aria-label={title}
        className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 text-xs font-semibold text-white/85 transition hover:bg-white/10"
        onClick={() => setDraft(groups)}>
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 7l4-4 4 4M7 3v16M13 17l4 4 4-4M17 21V5" />
        </svg>
        {tr("Reorder")}
      </button>
      {draft && (
        <Modal title={title} accent={accent} onClose={close}>
          {draft.map((group, gi) => (
          <section key={group.title} className="mb-3">
            <div className="flex items-center px-1 text-white">
              <h3 className="flex-1 text-sm font-bold">{muscleLabel(group.title)}</h3>
              {draft.length > 1 && <>
                <button className={arrow} disabled={saving || gi === 0} aria-label={tr("Move {0} up", {0: muscleLabel(group.title)})}
                  onClick={() => moveGroup(gi, gi - 1)}>↑</button>
                <button className={arrow} disabled={saving || gi === group.items.length - 1} aria-label={tr("Move {0} down", {0: muscleLabel(group.title)})}
                  onClick={() => moveGroup(gi, gi + 1)}>↓</button>
              </>}
            </div>
          <ol className="space-y-2"
            onLostPointerCapture={() => setDragging(null)}
            onPointerMove={event => {
              if (!dragging || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
              const row = document.elementFromPoint(event.clientX, event.clientY)?.closest("[data-exercise-position]");
              if (row && event.currentTarget.contains(row)) move(gi, dragging, Number(row.getAttribute("data-exercise-position")));
            }}>
            {group.items.map((ex, i) => (
              <li key={ex.id} data-exercise-position={i}
                className="flex items-center rounded-xl border border-white/10 bg-white/5 py-1 text-white"
                style={dragging === ex.id ? { borderColor: rgbaFromRgb(accent, 1) } : undefined}>
                <span aria-hidden="true" className="flex h-12 w-10 shrink-0 cursor-grab touch-none select-none items-center justify-center text-xl text-white/60"
                  onPointerDown={event => {
                    if (group.items.length < 2 || saving || event.button !== 0) return;
                    event.currentTarget.closest("ol")?.setPointerCapture(event.pointerId);
                    setDragging(ex.id);
                  }}>{group.items.length > 1 ? "⠿" : ""}</span>
                <div className="min-w-0 flex-1 break-words text-sm font-semibold">
                  {i + 1}. {ex.name}
                  <div className="text-xs font-normal text-white/55">{ex.sets} × {ex.reps}</div>
                </div>
                <button className={arrow} disabled={saving || i === 0} aria-label={tr("Move {0} up", {0: ex.name})}
                  onClick={() => move(gi, ex.id, i - 1)}>↑</button>
                <button className={arrow} disabled={saving || i === draft.length - 1} aria-label={tr("Move {0} down", {0: ex.name})}
                  onClick={() => move(gi, ex.id, i + 1)}>↓</button>
              </li>
            ))}
          </ol>
          </section>
          ))}
          <div className="sticky bottom-0 flex gap-2 bg-[#090909] pt-3">
            <button disabled={saving} onClick={close} className="flex-1 rounded-xl bg-white/10 py-3 text-white">{tr("Cancel")}</button>
            <button disabled={saving} onClick={save} className="flex-1 rounded-xl py-3 font-semibold text-black"
              style={{ background: rgbaFromRgb(accent, 1) }}>{saving ? tr("Saving…") : tr("Save")}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
