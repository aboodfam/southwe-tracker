import { ChoiceSelect } from "./ChoiceSelect";
import { t as tr, useLocale } from "../i18n";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import type { Id, Doc } from "../../convex/_generated/dataModel";
import { type ExerciseResult } from "../../convex/progressMath";
import { MAX_SETS_PER_EXERCISE } from "../../convex/setMath";

export type SavedExerciseResult = ExerciseResult & {
  date: string;
  dayId?: Id<"workoutDays">;
  dayName: string;
};
export function resultLabel(result: ExerciseResult) {
  if (result.holdSeconds !== undefined)
    return tr("{0}s hold", { 0: result.holdSeconds });
  return (
    tr("{0} reps", { 0: result.reps ?? 0 }) +
    (result.weightKg !== undefined
      ? tr(" · {0} kg load", { 0: result.weightKg })
      : tr(" · bodyweight"))
  );
}
export function setLabel(set: {
  reps?: number;
  weightKg?: number;
  holdSeconds?: number;
}) {
  const parts: string[] = [];
  if (set.holdSeconds !== undefined)
    parts.push(tr("{0}s hold", { 0: set.holdSeconds }));
  if (set.reps !== undefined) parts.push(tr("{0} reps", { 0: set.reps }));
  if (set.weightKg !== undefined) parts.push(tr("{0} kg", { 0: set.weightKg }));
  return parts.join(" · ");
}
function nextSet(rows: { setNumber: number }[]) {
  for (let i = 1; i <= MAX_SETS_PER_EXERCISE; i++)
    if (!rows.some((row) => row.setNumber === i)) return i;
  return null;
}
export function ExerciseResultLog({
  dayId,
  exerciseId,
  dateKey,
  history,
  plannedSets = 3,
  repTarget = "",
}: {
  dayId: Id<"workoutDays">;
  exerciseId: string;
  dateKey: string;
  history: SavedExerciseResult[] | undefined;
  plannedSets?: number;
  repTarget?: string | number;
}) {
  useLocale();
  const save = useMutation(api.workouts.logSet),
    remove = useMutation(api.workouts.deleteSet);
  const [open, setOpen] = useState(false),
    [mode, setMode] = useState("reps"),
    [value, setValue] = useState(""),
    [load, setLoad] = useState("");
  const [editing, setEditing] = useState<number | null>(null),
    [dirty, setDirty] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [saved, setSaved] = useState(false);
  const lock = useRef(false);
  const [ackSlots, setAckSlots] = useState<number[]>([]);
  const entries = useQuery(
    api.workouts.getSetHistory,
    open ? { dayId, exerciseId, dateKey } : "skip",
  );
  const today = useMemo(
    () =>
      entries
        ?.filter((row) => row.date === dateKey)
        .sort((a, b) => a.setNumber - b.setNumber) ?? [],
    [entries, dateKey],
  );
  const number =
    editing ??
    nextSet([...today, ...ackSlots.map((setNumber) => ({ setNumber }))]);
  const legacy = history?.find((result) => result.date === dateKey);
  useEffect(() => {
    setDirty(false);
    setEditing(null);
    setValue("");
    setError("");
    setSaved(false);
    setAckSlots([]);
  }, [dateKey, dayId, exerciseId]);
  useEffect(() => {
    if (
      entries === undefined ||
      dirty ||
      editing !== null ||
      ackSlots.length > 0
    )
      return;
    const latest = [...entries].sort(
      (a, b) => b.date.localeCompare(a.date) || b.setNumber - a.setNumber,
    )[0];
    setMode(
      latest
        ? latest.holdSeconds !== undefined
          ? "hold"
          : "reps"
        : legacy?.holdSeconds !== undefined ||
            /(?:s\b|sec|hold|ث|秒)/i.test(String(repTarget))
          ? "hold"
          : "reps",
    );
    setLoad(String(latest?.weightKg ?? legacy?.weightKg ?? ""));
  }, [
    entries,
    dirty,
    editing,
    legacy?.holdSeconds,
    legacy?.weightKg,
    repTarget,
    ackSlots.length,
  ]);
  useEffect(() => {
    if (entries === undefined) return;
    setAckSlots((slots) => {
      const pending = slots.filter(
        (slot) => !today.some((row) => row.setNumber === slot),
      );
      return pending.length === slots.length ? slots : pending;
    });
  }, [entries, today, ackSlots.length]);
  function edit(row: Doc<"workoutSets">) {
    setEditing(row.setNumber);
    setMode(row.holdSeconds !== undefined ? "hold" : "reps");
    setValue(String(row.holdSeconds ?? row.reps ?? ""));
    setLoad(String(row.weightKg ?? ""));
    setDirty(true);
    setError("");
    setSaved(false);
  }
  const field =
    "mt-1 min-h-11 w-full min-w-0 rounded-xl border border-white/15 bg-white/[.04] px-3 py-2 text-base tabular-nums text-white focus:border-[rgb(var(--sw-accent-rgb))]";
  return (
    <div className="border-t border-white/[.07]">
      <button
        type="button"
        aria-expanded={open}
        disabled={busy}
        onClick={() => setOpen(!open)}
        className="flex min-h-11 w-full items-center gap-2.5 rounded-b-xl px-3 text-start text-xs font-semibold text-white/80 transition hover:bg-white/[.04] sm:px-4"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="text-[rgb(var(--sw-accent-rgb))]">
          <path d="M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11" />
        </svg>
        <span className="flex-1">{tr("Log sets")}</span>
        {open && entries && <span className="tabular-nums text-white/60">{today.length} / {plannedSets}</span>}
        <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" className={open ? "rotate-180 text-white" : "text-white/45"}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <div className="space-y-3 px-3 pb-3 sm:px-4 sm:pb-4">
          {entries === undefined ? (
            <p role="status" className="text-xs text-white/60">
              {tr("Loading results…")}
            </p>
          ) : (
            <>
              {today.length > 0 && (
                <ol className="divide-y divide-white/10">
                  {today.map((row) => (
                    <li
                      key={row._id}
                      className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 py-1"
                    >
                      <span className="text-xs text-white/50">
                        {tr("Set {0}", { 0: row.setNumber })}
                      </span>
                      <span className="min-w-0 flex-1 break-words text-sm font-semibold text-white">
                        {setLabel(row)}
                      </span>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => edit(row)}
                        className="min-h-11 px-2 text-xs text-[rgb(var(--sw-accent-rgb))] disabled:opacity-50"
                      >
                        {tr("Edit")}
                      </button>
                      <button
                        type="button"
                        aria-label={tr("Remove set {0}", { 0: row.setNumber })}
                        disabled={busy}
                        onClick={async () => {
                          if (lock.current) return;
                          lock.current = true;
                          setBusy(true);
                          setError("");
                          try {
                            await remove({ setId: row._id, dateKey });
                            setAckSlots((slots) =>
                              slots.filter((slot) => slot !== row.setNumber),
                            );
                            if (editing === row.setNumber) {
                              setEditing(null);
                              setDirty(false);
                              setValue("");
                            }
                          } catch {
                            setError(
                              tr(
                                "Couldn't save this result. Your entry is still here—please try again.",
                              ),
                            );
                          } finally {
                            lock.current = false;
                            setBusy(false);
                          }
                        }}
                        className="min-h-11 px-2 text-xs text-white/50 hover:text-red-300 disabled:opacity-50"
                      >
                        {tr("Remove")}
                      </button>
                    </li>
                  ))}
                </ol>
              )}
              {number !== null ? (
                <form
                  className="space-y-3"
                  onSubmit={async (event) => {
                    event.preventDefault();
                    if (lock.current) return;
                    setError("");
                    setSaved(false);
                    const n = value.trim() ? Number(value) : undefined,
                      w = load.trim() ? Number(load) : undefined;
                    if (
                      mode === "hold" &&
                      (n === undefined ||
                        !Number.isFinite(n) ||
                        n <= 0 ||
                        n > 3600)
                    ) {
                      setError(
                        tr("Enter a hold above 0 and up to 3600 seconds."),
                      );
                      return;
                    }
                    if (
                      mode === "reps" &&
                      n !== undefined &&
                      (!Number.isInteger(n) || n < 1 || n > 1000)
                    ) {
                      setError(tr("Enter whole reps from 1 to 1000."));
                      return;
                    }
                    if (
                      w !== undefined &&
                      (!Number.isFinite(w) || w < 0 || w > 1000)
                    ) {
                      setError(
                        tr(
                          "Enter a load from 0 to 1000 kg, or leave blank for bodyweight.",
                        ),
                      );
                      return;
                    }
                    if (mode === "reps" && n === undefined && w === undefined) {
                      setError(tr("Enter reps, weight or hold time."));
                      return;
                    }
                    lock.current = true;
                    setBusy(true);
                    try {
                      await save({
                        dayId,
                        exerciseId,
                        dateKey,
                        setNumber: number,
                        ...(mode === "hold" ? { holdSeconds: n } : { reps: n }),
                        weightKg: w,
                      });
                      setAckSlots((slots) => [...new Set([...slots, number])]);
                      setSaved(true);
                      setValue("");
                      setEditing(null);
                      setDirty(false);
                    } catch {
                      setError(
                        tr(
                          "Couldn't save this result. Your entry is still here—please try again.",
                        ),
                      );
                    } finally {
                      lock.current = false;
                      setBusy(false);
                    }
                  }}
                >
                  <p className="text-xs font-semibold text-white/80">
                    {editing !== null
                      ? tr("Edit set {0}", { 0: number })
                      : tr("Log set {0}", { 0: number })}
                  </p>
                  <ChoiceSelect
                    label={tr("Track")}
                    value={mode}
                    onChange={(mode) => {
                      setMode(mode);
                      setValue("");
                      setDirty(true);
                      setSaved(false);
                    }}
                    disabled={busy}
                    options={[
                      { value: "reps", label: tr("Reps / weight") },
                      { value: "hold", label: tr("Hold duration") },
                    ]}
                    className="w-full"
                  />
                  <div className="grid min-w-0 grid-cols-2 gap-3">
                    <label className="min-w-0 text-xs text-white/60">
                      {mode === "hold"
                        ? tr("Hold duration (seconds)")
                        : tr("Reps (optional)")}
                      <input
                        aria-label={
                          mode === "hold"
                            ? tr("Hold duration (seconds)")
                            : tr("Reps (optional)")
                        }
                        required={mode === "hold"}
                        disabled={busy}
                        type="number"
                        inputMode="decimal"
                        min={mode === "hold" ? 0.1 : 1}
                        max={mode === "hold" ? 3600 : 1000}
                        step={mode === "hold" ? 0.1 : 1}
                        value={value}
                        onChange={(e) => {
                          setValue(e.target.value);
                          setDirty(true);
                          setSaved(false);
                        }}
                        className={field}
                      />
                    </label>
                    <label className="min-w-0 text-xs text-white/60">
                      {tr("External load (kg, optional)")}
                      <input
                        disabled={busy}
                        type="number"
                        inputMode="decimal"
                        min="0"
                        max="1000"
                        step="0.01"
                        value={load}
                        onChange={(e) => {
                          setLoad(e.target.value);
                          setDirty(true);
                          setSaved(false);
                        }}
                        placeholder={tr("Blank = bodyweight")}
                        className={field}
                      />
                    </label>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="submit"
                      disabled={busy}
                      className="min-h-11 flex-1 rounded-xl bg-[rgb(var(--sw-accent-rgb))] px-4 py-2 text-sm font-bold text-black disabled:opacity-50"
                    >
                      {busy
                        ? tr("Saving…")
                        : editing !== null
                          ? tr("Update set")
                          : tr("Save set")}
                    </button>
                    {editing !== null && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setEditing(null);
                          setValue("");
                          setDirty(false);
                          setError("");
                        }}
                        className="min-h-11 rounded-xl border border-white/15 px-4 py-2 text-sm text-white/70"
                      >
                        {tr("Cancel")}
                      </button>
                    )}
                  </div>
                </form>
              ) : (
                <p className="text-xs text-white/60">
                  {tr(
                    "All 30 set slots are filled. Edit a set to make a correction.",
                  )}
                </p>
              )}
            </>
          )}
          {saved && (
            <p
              role="status"
              className="text-xs text-[rgb(var(--sw-accent-rgb))]"
            >
              {tr("Set saved.")}
            </p>
          )}
          {error && (
            <p role="alert" className="text-xs text-red-300">
              {error}
            </p>
          )}
          <p className="text-xs leading-5 text-white/45">
            {tr(
              "Logging sets does not change exercise checkmarks. See weekly changes in Progress → Training.",
            )}
          </p>
          {legacy && (
            <p className="text-xs text-white/50">
              {tr("Earlier best-set record:")} {resultLabel(legacy)}
            </p>
          )}
          {entries && entries.some((row) => row.date < dateKey) && (
            <details className="text-xs text-white/60">
              <summary className="min-h-11 cursor-pointer py-3">
                {tr("Recent sets · last 6 weeks")}
              </summary>
              <ul className="max-h-48 space-y-2 overflow-y-auto">
                {entries
                  .filter((row) => row.date < dateKey)
                  .sort(
                    (a, b) =>
                      b.date.localeCompare(a.date) || a.setNumber - b.setNumber,
                  )
                  .slice(0, 60)
                  .map((row) => (
                    <li key={row._id}>
                      {row.date} · {tr("Set {0}", { 0: row.setNumber })} ·{" "}
                      {setLabel(row)}
                    </li>
                  ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
