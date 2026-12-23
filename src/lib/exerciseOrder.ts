type Exercise = { muscles?: string; order?: number; isWarmup?: boolean };

export function groupExercises<T extends Exercise>(exercises: readonly T[]) {
  const groups = new Map<string, { title: string; items: T[] }>();
  const sorted = exercises.filter(ex => !ex.isWarmup).sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  for (const ex of sorted) {
    const muscle = ex.muscles?.split(",")[0].trim().replace(/\s+/g, " ").replace(/\s*\/\s*/g, "/") || "Other";
    const title = /^shoulders?$/i.test(muscle) ? "Shoulders" : muscle;
    const key = title.toLowerCase();
    if (!groups.has(key)) groups.set(key, { title, items: [] });
    groups.get(key)!.items.push(ex);
  }
  return [...groups.values()];
}

export function moveItem<T>(items: T[], from: number, to: number) {
  if (from < 0 || from >= items.length || to < 0 || to >= items.length || from === to) return items;
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
