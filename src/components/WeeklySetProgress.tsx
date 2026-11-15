import { useState } from "react";
import { useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { setDelta, type WeeklySetMetric } from "../../convex/setMath";
import { t as tr, useLocale, getIntlLocale } from "../i18n";
import { ChoiceSelect } from "./ChoiceSelect";
const dateLabel = (key: string) =>
  new Date(key + "T00:00:00Z").toLocaleDateString(getIntlLocale(), {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
function Metric({
  label,
  current,
  previous,
  unit,
}: {
  label: string;
  current: number | null;
  previous: number | null;
  unit: string;
}) {
  const delta = setDelta(current, previous);
  return (
    <div className="rounded-xl border border-white/10 bg-black/25 p-3">
      <p className="text-xs text-white/60">{tr(label)}</p>
      <div className="mt-2 flex flex-wrap items-baseline gap-2">
        <span className="text-xl font-bold text-white">
          {current === null ? "—" : tr("{0}", { 0: current })}
          {current !== null && (
            <span className="ms-1 text-xs font-normal text-white/60">
              {tr(unit)}
            </span>
          )}
        </span>
        {delta !== null && (
          <span
            className={`text-xs font-semibold ${delta > 0 ? "text-[rgb(var(--sw-accent-rgb))]" : "text-white/60"}`}
          >
            {tr("{0}{1} {2}", {
              0: delta > 0 ? "+" : "",
              1: delta,
              2: tr(unit),
            })}
          </span>
        )}
      </div>
      <p className="mt-1 text-xs text-white/45">
        {tr("Previous:")}{" "}
        {previous === null ? "—" : tr("{0} {1}", { 0: previous, 1: tr(unit) })}
      </p>
    </div>
  );
}
export function WeeklySetCard({ row }: { row: WeeklySetMetric }) {
  const hasLoad =
    (row.current.bestLoad ?? 0) > 0 ||
    (row.previous.bestLoad ?? 0) > 0 ||
    (row.current.bestReps === null &&
      row.previous.bestReps === null &&
      (row.current.bestLoad !== null || row.previous.bestLoad !== null));
  return (
    <article className="min-w-0 rounded-2xl border border-white/10 bg-white/[.025] p-4">
      <p className="text-xs text-white/45">{row.dayName}</p>
      <h3 className="mt-1 break-words font-bold text-white">{row.name}</h3>
      {row.mode === "hold" && (
        <p className="mt-1 text-xs text-white/50">
          {row.load === 0
            ? tr("Bodyweight holds")
            : tr("Holds at {0} kg external load", { 0: row.load ?? 0 })}
        </p>
      )}
      <div className="mt-3 grid grid-cols-2 gap-2">
        {row.mode === "hold" ? (
          <>
            <Metric
              label="Best hold"
              current={row.current.bestHold}
              previous={row.previous.bestHold}
              unit="s"
            />
            <Metric
              label="Total hold time"
              current={row.current.totalHold}
              previous={row.previous.totalHold}
              unit="s"
            />
          </>
        ) : (
          <>
            {hasLoad && (
              <Metric
                label="Heaviest logged load"
                current={row.current.bestLoad}
                previous={row.previous.bestLoad}
                unit="kg"
              />
            )}
            {!hasLoad &&
              (row.current.bestReps !== null ||
                row.previous.bestReps !== null) && (
                <Metric
                  label="Best reps"
                  current={row.current.bestReps}
                  previous={row.previous.bestReps}
                  unit="reps"
                />
              )}
          </>
        )}
      </div>
      {row.mode === "reps" && hasLoad && (
        <p className="mt-3 text-xs leading-5 text-white/50">
          {tr("Reps at heaviest load: {0} now · {1} previously", {
            0: row.currentBestLoadReps === null ? "—" : row.currentBestLoadReps,
            1:
              row.previousBestLoadReps === null
                ? "—"
                : row.previousBestLoadReps,
          })}
        </p>
      )}
      <p className="mt-3 text-xs text-white/60">
        {tr("Sets: {0} → {1} · Sessions: {2} → {3}", {
          0: row.previous.sets,
          1: row.current.sets,
          2: row.previous.sessions,
          3: row.current.sessions,
        })}
      </p>
      {!row.current.sets || !row.previous.sets ? (
        <p className="mt-2 text-xs text-white/45">
          {tr("Log sets in both weeks to see a change.")}
        </p>
      ) : null}
    </article>
  );
}
export function WeeklySetProgress({ dateKey }: { dateKey: string }) {
  useLocale();
  const [mode, setMode] = useState<"current" | "completed">("current"),
    [expanded, setExpanded] = useState(false);
  const data = useQuery(api.workouts.getWeeklySets, { dateKey, mode });
  const rows = data?.exercises ?? [];
  return (
    <section className="rounded-2xl border border-white/10 bg-black/30 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white">
            {tr("Weekly set progress")}
          </h2>
          <p className="mt-1 text-xs text-white/50">
            {tr("Your recorded time, load and reps.")}
          </p>
        </div>
        <ChoiceSelect
          label={tr("Comparison week")}
          value={mode}
          onChange={(value) => {
            setMode(value);
            setExpanded(false);
          }}
          options={[
            { value: "current", label: tr("This week so far") },
            { value: "completed", label: tr("Last completed week") },
          ]}
          className="w-full sm:w-auto"
        />
      </div>
      {data === undefined ? (
        <p role="status" className="mt-4 text-sm text-white/60">
          {tr("Loading results…")}
        </p>
      ) : (
        <>
          <p className="mt-4 text-xs text-white/60">
            {dateLabel(data.start)}–{dateLabel(data.end)} · {tr("Previous:")}{" "}
            {dateLabel(data.previousStart)}–{dateLabel(data.previousEnd)}
          </p>
          {data.inProgress && (
            <p className="mt-1 text-xs text-white/45">
              {tr(
                "This week is still in progress; the previous week is complete.",
              )}
            </p>
          )}
          {!data.complete ? (
            <p role="status" className="mt-5 text-sm text-white/60">
              {tr(
                "Too many sets for one overview. Use each exercise's recent set history.",
              )}
            </p>
          ) : rows.length ? (
            <>
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                {(expanded ? rows : rows.slice(0, 6)).map((row) => (
                  <WeeklySetCard key={row.key} row={row} />
                ))}
              </div>
              {rows.length > 6 && (
                <button
                  type="button"
                  onClick={() => setExpanded(!expanded)}
                  className="mt-3 min-h-11 text-sm text-[rgb(var(--sw-accent-rgb))]"
                >
                  {expanded
                    ? tr("Show less")
                    : tr("Show all exercises ({0})", { 0: rows.length })}
                </button>
              )}
            </>
          ) : (
            <p className="mt-5 text-sm leading-6 text-white/60">
              {tr(
                "Open an exercise in Workout and tap Log sets. Your weekly comparison will appear here.",
              )}
            </p>
          )}
          <p className="mt-4 text-xs leading-5 text-white/45">
            {tr(
              "Only logged sets count. More total time may mean more sets, not a longer best hold. Compare load alongside reps and use the same exercise variation.",
            )}
          </p>
        </>
      )}
    </section>
  );
}
