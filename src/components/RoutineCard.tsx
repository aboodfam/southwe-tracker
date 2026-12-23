import { dragTarget, rowShift } from "../lib/routineDrag";
import { t as tr, useLocale } from "../i18n";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import { api } from "../../convex/_generated/api";
import { Id } from "../../convex/_generated/dataModel";
import { useTheme } from "../contexts/ThemeContext";
import { useSound } from "../contexts/SoundContext";
import { toast } from "sonner";
import { Icon } from "./icons";
import { useLocalDateKey } from "../hooks/useLocalDateKey";

interface Task {
  id: string;
  name: string;
  completed: boolean;
  order: number;
}

interface Routine {
  _id: Id<"routines">;
  name: string;
  timeSlot: string;
  tasks: Task[];
}

interface RoutineCardProps {
  routine: Routine;
  /** True when this block just got created, used for entry animation */
  appear?: boolean;
}

export function RoutineCard({ routine, appear }: RoutineCardProps) {
  useLocale();
  const { getThemeColors } = useTheme();
  const colors = getThemeColors();
  const { play } = useSound();
  const dateKey = useLocalDateKey();
  const todayProgress = useQuery(api.routines.getTodayProgress, { dateKey });
  const dayLocked = todayProgress === undefined || todayProgress?.countedInStats === true;
  const taskToggleLock = useRef(false);
  const [taskToggleBusy, setTaskToggleBusy] = useState(false);

  // Animations: smooth add/delete without extra libs
  const [isRemovingBlock, setIsRemovingBlock] = useState(false);
  const [removingTaskIds, setRemovingTaskIds] = useState<Record<string, boolean>>({});
  const [newTaskIds, setNewTaskIds] = useState<Record<string, boolean>>({});
  const prevTaskIdsRef = useRef<string[]>(routine.tasks.map((t) => t.id));

  useEffect(() => {
    const prev = new Set(prevTaskIdsRef.current);
    const curr = routine.tasks.map((t) => t.id);
    const added = curr.filter((id) => !prev.has(id));
    if (added.length) {
      setNewTaskIds((m) => {
        const next = { ...m };
        for (const id of added) next[id] = true;
        return next;
      });
      window.setTimeout(() => {
        setNewTaskIds((m) => {
          const next = { ...m };
          for (const id of added) delete next[id];
          return next;
        });
      }, 1200);
    }
    prevTaskIdsRef.current = curr;
  }, [routine.tasks]);


  const [editingTask, setEditingTask] = useState<string | null>(null);
  const [editValue, setEditValue] = useState("");
  const [newTaskName, setNewTaskName] = useState("");
  const [showAddTask, setShowAddTask] = useState(false);

  const toggleTask = useMutation(api.routines.toggleTask);
  const updateTask = useMutation(api.routines.updateTask);
  const addTask = useMutation(api.routines.addTask);
  const deleteTask = useMutation(api.routines.deleteTask);
  const deleteRoutine = useMutation(api.routines.deleteRoutine);
  const reorderTasks = useMutation(api.routines.reorderTasks);

  const completedTasks = routine.tasks.filter((t) => t.completed).length;
  const totalTasks = routine.tasks.length;
  const completionRate = totalTasks > 0 ? (completedTasks / totalTasks) * 100 : 0;

// Ensure tasks are shown in their saved order.
const routineSorted = useMemo(
  () => [...routine.tasks].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
  [routine.tasks]
);

  const [pendingOrder, setPendingOrder] = useState<string[] | null>(null);
  const tasksToRender = useMemo(() => {
    if (!pendingOrder) return routineSorted;
    const rank = new Map(pendingOrder.map((id, i) => [id, i]));
    return [...routineSorted].sort((a, b) =>
      (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity));
  }, [pendingOrder, routineSorted]);

  const handleTaskToggle = async (taskId: string) => {
    if (dayLocked || taskToggleLock.current) return;
    taskToggleLock.current = true;
    setTaskToggleBusy(true);
    const task = routine.tasks.find((t) => t.id === taskId);
    const willComplete = task ? !task.completed : true;

    try {
      const result = await toggleTask({ routineId: routine._id, taskId, dateKey });
      if (!result?.locked && willComplete) play("success", 0.9);
    } catch {
      toast.error(tr("Could not save task progress"), { id: "routine-task-save" });
    } finally {
      taskToggleLock.current = false;
      setTaskToggleBusy(false);
    }
  };

  const handleEditStart = (task: Task) => {
    setEditingTask(task.id);
    setEditValue(task.name);
  };

  const taskSaveLock = useRef(false);
  const handleEditSave = async () => {
    if (taskSaveLock.current) return;
    if (editingTask && editValue.trim()) {
      taskSaveLock.current = true;
      try { await updateTask({
        routineId: routine._id,
        taskId: editingTask,
        name: editValue.trim(),
      });
        setEditingTask(null); setEditValue(""); toast.success(tr("Task updated."));
      } catch (error: any) { toast.error(error?.message ?? tr("Couldn't update the task. Your text is still here.")); }
      finally { taskSaveLock.current = false; }
    }
  };

  const handleEditCancel = () => {
    setEditingTask(null);
    setEditValue("");
  };

  const handleAddTask = async () => {
    if (taskSaveLock.current) return;
    if (newTaskName.trim()) {
      taskSaveLock.current = true;
      try { await addTask({ routineId: routine._id, name: newTaskName.trim() });
      setNewTaskName("");
      setShowAddTask(false);

      // Small reward when creating something
      play("notification", 0.85);
      } catch (error: any) { toast.error(error?.message ?? tr("Couldn't add the task. Your text is still here.")); }
      finally { taskSaveLock.current = false; }
    }
  };

  const handleDeleteTask = (taskId: string) => {
    // play exit animation first, then delete
    setRemovingTaskIds((m) => ({ ...m, [taskId]: true }));
    window.setTimeout(async () => {
      try { await deleteTask({ routineId: routine._id, taskId }); toast.success(tr("Task moved to My workspace → Recently deleted.")); }
      catch (error: any) { toast.error(error?.message ?? tr("Couldn't delete the task.")); }
      // cleanup flag (in case deletion fails / slow)
      setRemovingTaskIds((m) => {
        const next = { ...m };
        delete next[taskId];
        return next;
      });
    }, 320);
  };

  // ✅ Premium toast confirm (NO browser popup)
  const handleDeleteBlock = (e: React.MouseEvent) => {
    e.stopPropagation();

    toast.custom(
      (t) => (
        <div className="w-[340px] sm:w-[380px] rounded-2xl border border-white/10 bg-black/60 backdrop-blur-xl shadow-2xl px-4 py-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-white">{tr("Delete this block?")}</p>
              <p className="mt-1 text-xs text-white/60">
                {tr("You can restore it in My workspace → Recently deleted.")} </p>
            </div>

            <button
              onClick={() => toast.dismiss(t)}
              className="shrink-0 rounded-lg p-1.5 text-white/50 hover:text-white/80 hover:bg-white/5 transition"
              title={tr("Close")}
            >
              <Icon name="x" className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-3 flex gap-2">
            <button
              onClick={async () => {
                try {
                  await deleteRoutine({ routineId: routine._id });
                  toast.dismiss(t);
                  toast.success(tr("Block moved to My workspace → Recently deleted."));
                } catch (err: any) {
                  toast.dismiss(t);
                  toast.error(err?.message ?? tr("Failed to delete block"));
                }
              }}
              className="flex-1 rounded-xl px-3 py-2 text-sm font-semibold text-white bg-red-500/20 border border-red-400/30 hover:bg-red-500/25 transition"
            >
              {tr("Delete")} </button>

            <button
              onClick={() => toast.dismiss(t)}
              className="flex-1 rounded-xl px-3 py-2 text-sm font-semibold text-white/85 bg-white/10 border border-white/10 hover:bg-white/15 transition"
            >
              {tr("Cancel")} </button>
          </div>
        </div>
      ),
      { duration: 100000 }
    );
  };

// -----------------------------
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const cancelDrag = useRef<(() => void) | null>(null);
  const [drag, setDrag] = useState<{
    from: number; to: number; dy: number; distance: number;
  } | null>(null);
  const orderKey = JSON.stringify(tasksToRender.map(task => task.id));
  useEffect(() => () => cancelDrag.current?.(), [orderKey, routine._id]);

  function startHoldDrag(taskId: string, event: React.PointerEvent<HTMLButtonElement>) {
    if (pendingOrder || cancelDrag.current || editingTask || removingTaskIds[taskId] ||
        event.button !== 0 || !event.isPrimary || tasksToRender.length < 2) return;
    const ids = tasksToRender.map(task => task.id);
    const from = ids.indexOf(taskId);
    const rows = ids.map(id => rowRefs.current[id]);
    if (from < 0 || rows.some(row => !row)) return;
    event.preventDefault();
    event.stopPropagation();
    const { pointerId, clientY: startY, currentTarget: handle } = event;
    handle.setPointerCapture(pointerId);
    const controller = new AbortController();
    const options = { signal: controller.signal, capture: true };
    // Measure once. Transforms during the preview must never affect hit testing.
    const rects = rows.map(row => row!.getBoundingClientRect());
    const centers = rects.map(row => row.top + row.height / 2);
    const distance = rects[from].height + rects[1].top - rects[0].bottom;
    const previousSelect = document.body.style.userSelect;
    document.body.style.userSelect = "none";
    function cancel() {
      controller.abort();
      cancelDrag.current = null;
      document.body.style.userSelect = previousSelect;
      setDrag(null);
    }
    cancelDrag.current = cancel;
    window.addEventListener("blur", cancel, options);
    window.addEventListener("keydown", e => { if (e.key === "Escape") cancel(); }, options);
    handle.addEventListener("lostpointercapture", cancel, options);
    window.addEventListener("pointercancel", e => { if (e.pointerId === pointerId) cancel(); }, options);
    window.addEventListener("pointermove", e => {
      if (e.pointerId !== pointerId) return;
      const dy = Math.max(rects[0].top - rects[from].top,
        Math.min(e.clientY - startY, rects[rects.length - 1].bottom - rects[from].bottom));
      setDrag({ from, to: dragTarget(centers, e.clientY, from), dy, distance });
    }, options);
    window.addEventListener("pointerup", async e => {
      if (e.pointerId !== pointerId) return;
      const to = dragTarget(centers, e.clientY, from);
      cancel();
      if (to === from) return;
      const next = [...ids];
      next.splice(to, 0, ...next.splice(from, 1));
      setPendingOrder(next);
      try {
        await reorderTasks({ routineId: routine._id, orderedTaskIds: next });
      } catch {
        toast.error(tr("Failed to reorder tasks"));
      } finally {
        setPendingOrder(null);
      }
    }, options);
  }

  return (
    <div
      className={`relative rounded-2xl overflow-hidden shadow-2xl transition-all duration-[650ms] ease-[cubic-bezier(0.16,1,0.3,1)] ${isRemovingBlock ? "opacity-0 -translate-y-2 scale-[0.98]" : "opacity-100 translate-y-0 scale-100"} ${appear ? "animate-pop-in" : ""} backdrop-blur-md border ${colors.border} ${colors.backgroundSecondary}`}
    >
      <div className="relative z-10">
        {/* Header */}
        <div className="p-4 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-3 mb-2">
                <div className="h-2.5 w-2.5 rounded-full bg-[color:var(--sw-accent)] shadow-[0_0_10px_var(--sw-accent)]" />
                <h3 className={`text-lg sm:text-xl font-bold ${colors.text} truncate`}>
                  {routine.timeSlot === "Flexible" ? tr(routine.name) : routine.name}
                </h3>
              </div>

              <p className={`${colors.textSecondary} text-sm flex items-center gap-2`}>
                <Icon name="clock" className="h-4 w-4" />
                {routine.timeSlot === "Flexible" ? tr("Flexible") : routine.timeSlot}
              </p>

              {/* Quick stats */}
              <div className="mt-4 flex items-center justify-between text-xs sm:text-sm">
                <div className={`flex items-center gap-4 ${colors.textSecondary}`}>
                  <span className="flex items-center gap-1.5">
                    <Icon name="checkCircle" className="h-3.5 w-3.5" />
                    {completedTasks}/{totalTasks} {tr("tasks")} </span>
                  {completionRate === 100 && (
                    <span className="flex items-center gap-1.5 text-green-400">
                      <Icon name="sparkles" className="h-3.5 w-3.5" />
                      {tr("Complete!")} </span>
                  )}
                </div>
              </div>

              {/* Progress bar */}
              <div className="mt-3 w-full bg-gray-800/50 rounded-full h-1.5 overflow-hidden">
                <div
                  className={`h-full bg-[image:var(--sw-gradient)] transition-all duration-700 ease-out`}
                  style={{ width: `${completionRate}%` }}
                />
              </div>
            </div>

            {/* Right side */}
            <div className="flex flex-col items-end gap-2 shrink-0">
              <button
                onClick={handleDeleteBlock}
                className="grid h-8 w-8 place-items-center rounded-lg text-red-400 transition-colors hover:bg-red-400/10 hover:text-red-300"
                title={tr("Delete block")}
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                  />
                </svg>
              </button>

              <div className="relative w-12 h-12 sm:w-16 sm:h-16">
                <svg className="w-full h-full transform -rotate-90" viewBox="0 0 36 36">
                  <path
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                    fill="none"
                    stroke="rgba(255, 255, 255, 0.06)"
                    strokeWidth="2"
                  />
                  <path
                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                    fill="none"
                    stroke={colors.primary}
                    strokeWidth="2"
                    strokeDasharray={`${completionRate}, 100`}
                    className="transition-all duration-500"
                  />
                </svg>
                <div className="absolute inset-0 flex items-center justify-center">
                  <span className={`text-xs sm:text-sm font-bold ${colors.text}`}>
                    {Math.round(completionRate)}%
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Tasks */}
        <div className="px-4 sm:px-6 pb-4 sm:pb-6">
          <div className={`border-t ${colors.border} pt-4`}>
            <div className="space-y-2 sm:space-y-3">
              {tasksToRender.map((task, index) => {
                const isActive = drag?.from === index;
                const style: React.CSSProperties | undefined = isActive
                  ? {
                      transform: `translateY(${drag.dy}px)`,
                      zIndex: 50,
                      position: "relative",
                      willChange: "transform",
                    }
                  : drag ? { transform: `translateY(${rowShift(index, drag.from, drag.to, drag.distance)}px)`, transition: "transform 140ms ease-out" } : undefined;

                return (
                  <div
                    key={task.id}
                    ref={(el) => {
                      rowRefs.current[task.id] = el;
                    }}
                    style={style}
                  >
                    <TaskItem
                      task={task}
                      disabled={dayLocked || taskToggleBusy}
                      completionLocked={todayProgress?.countedInStats === true}
                      index={index}
                      editingTask={editingTask}
                      editValue={editValue}
                      onToggle={handleTaskToggle}
                      onEditStart={handleEditStart}
                      onEditSave={handleEditSave}
                      onEditCancel={handleEditCancel}
                      onDelete={handleDeleteTask}
                      setEditValue={setEditValue}
                      isNew={!!newTaskIds[task.id]}
                      isRemoving={!!removingTaskIds[task.id]}
                      isDragging={isActive}
                      dragActive={!!drag}
                      onDragHandlePointerDown={(e) => startHoldDrag(task.id, e)}
                    />
                  </div>
                );
              })}

              {/* Add New Task */}
              {showAddTask ? (
                <div
                  className={`animate-scale-in flex flex-col sm:flex-row gap-2 p-3 sm:p-4 ${colors.backgroundTertiary} border border-gray-700/20 rounded-xl`}
                >
                  <input
                    type="text"
                    value={newTaskName}
                    onChange={(e) => setNewTaskName(e.target.value)}
                    placeholder={tr("Enter new task...")}
                    className={`min-w-0 flex-1 ${colors.backgroundTertiary} border ${colors.borderHover} rounded-lg px-3 py-2 ${colors.textSecondary} text-sm focus:outline-none`}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") handleAddTask();
                      if (e.key === "Escape") setShowAddTask(false);
                    }}
                    autoFocus
                  />
                  <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0">
                    <button
                      onClick={handleAddTask}
                      className="min-w-[72px] rounded-lg bg-[image:var(--sw-gradient)] px-4 py-2 text-sm font-medium text-black transition hover:brightness-110"
                    >
                      {tr("Add")} </button>
                    <button
                      onClick={() => setShowAddTask(false)}
                      className="min-w-[72px] rounded-lg border border-white/10 bg-white/[0.06] px-4 py-2 text-sm font-medium text-white/70 transition hover:bg-white/10 hover:text-white"
                    >
                      {tr("Cancel")} </button>
                  </div>
                </div>
              ) : (
                <button
                  onClick={() => setShowAddTask(true)}
                  className="w-full p-3 sm:p-4 border-2 border-dashed border-white/10 rounded-xl text-white/60 hover:text-white/80 transition-all duration-200 text-sm font-medium hover:border-white/20"
                >
                  <span className="flex items-center justify-center gap-2">
                    <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
                    </svg>
                    {tr("Add New Task")} </span>
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function TaskItem(props: {
  task: Task;
  disabled: boolean;
  completionLocked: boolean;
  index: number;
  editingTask: string | null;
  editValue: string;
  onToggle: (id: string) => void;
  onEditStart: (task: Task) => void;
  onEditSave: () => void;
  onEditCancel: () => void;
  onDelete: (id: string) => void;
  setEditValue: (value: string) => void;
  isNew?: boolean;
  isRemoving?: boolean;
  isDragging?: boolean;
  dragActive?: boolean;
  onDragHandlePointerDown: (e: React.PointerEvent<HTMLButtonElement>) => void;
}) {
  useLocale();
  const { task, disabled, completionLocked, index, editingTask, editValue, onToggle, onEditStart, onEditSave, onEditCancel, onDelete, setEditValue, isNew, isRemoving, isDragging, dragActive, onDragHandlePointerDown } = props;

  const { getThemeColors } = useTheme();
  const colors = getThemeColors();

  return (
    <div
      className={`group flex min-w-0 items-center gap-2.5 sm:gap-3 p-3 sm:p-4 rounded-xl border transition-all duration-[520ms] ease-[cubic-bezier(0.16,1,0.3,1)] ${isRemoving ? "opacity-0 -translate-y-1 scale-[0.98] pointer-events-none" : "opacity-100 translate-y-0 scale-100"} ${isNew ? "animate-pop-in" : ""} ${isDragging ? "ring-2 ring-white/20 shadow-2xl" : ""} ${
        task.completed
          ? `${colors.backgroundTertiary} ${colors.border} ${colors.textSecondary}`
          : `${colors.backgroundTertiary} border-gray-700/20 text-gray-300`
      }`}
      style={{ animationDelay: `${index * 0.05}s`, opacity: dragActive && !isDragging ? 0.92 : 1 }}
    >
      {/* Drag handle */}
      <button
        type="button"
        onPointerDown={onDragHandlePointerDown}
        onContextMenu={(e) => e.preventDefault()}
        className={`shrink-0 w-7 h-7 sm:w-8 sm:h-8 rounded-lg border border-white/10 text-white/50 hover:text-white/80 hover:bg-white/5 transition flex items-center justify-center cursor-grab active:cursor-grabbing touch-none ${
          isDragging ? "bg-white/10 text-white/90" : ""
        }`}
        style={{ touchAction: "none" }}
        title={tr("Reorder task")}
        aria-label={tr("Reorder task")}
      >
        <svg className="w-4 h-4" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <path d="M7 4h2v2H7V4zm4 0h2v2h-2V4zM7 9h2v2H7V9zm4 0h2v2h-2V9zM7 14h2v2H7v-2zm4 0h2v2h-2v-2z" />
        </svg>
      </button>
      <button
        type="button"
        onClick={() => onToggle(task.id)}
        disabled={disabled}
        aria-pressed={task.completed}
        aria-label={`${task.completed ? tr("Uncheck") : tr("Complete")} ${task.name}`}
        title={completionLocked ? `${tr("Day Completed")}. ${tr("Tasks reset automatically tomorrow.")}` : undefined}
        className={`w-6 h-6 sm:w-7 sm:h-7 shrink-0 rounded-lg border-2 flex items-center justify-center transition-all duration-200 ${
          task.completed
            ? `bg-[image:var(--sw-gradient)] border-transparent text-black shadow-lg ${colors.shadow}`
            : `border-gray-500`
        }`}
      >
        {task.completed && <Icon name="check" className="h-3.5 w-3.5" />}
      </button>

      {editingTask === task.id ? (
        <div className="min-w-0 flex-1 flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={editValue}
            onChange={(e) => setEditValue(e.target.value)}
            className={`min-w-0 flex-1 ${colors.backgroundTertiary} border ${colors.borderHover} rounded-lg px-3 py-2 ${colors.textSecondary} text-sm focus:outline-none`}
            onKeyDown={(e) => {
              if (e.key === "Enter") onEditSave();
              if (e.key === "Escape") onEditCancel();
            }}
            autoFocus
          />
          <div className="flex shrink-0 gap-2">
            <button
              onClick={onEditSave}
              className="grid h-9 w-9 place-items-center rounded-lg bg-[image:var(--sw-gradient)] text-sm font-bold text-black transition hover:brightness-110"
              title={tr("Save task")}
              aria-label={tr("Save task")}
            >
              <Icon name="check" className="h-4 w-4" />
            </button>
            <button
              onClick={onEditCancel}
              className="grid h-9 w-9 place-items-center rounded-lg border border-white/10 bg-white/[0.06] text-sm font-bold text-white/70 transition hover:bg-white/10 hover:text-white"
              title={tr("Cancel editing")}
              aria-label={tr("Cancel editing")}
            >
              ✕
            </button>
          </div>
        </div>
      ) : (
        <>
          <span className={`min-w-0 flex-1 break-words text-sm sm:text-base font-medium ${task.completed ? "line-through opacity-60" : ""}`}>
            {task.name}
          </span>

          <div className="flex shrink-0 gap-1 opacity-100 transition-opacity sm:opacity-0 sm:group-hover:opacity-100">
            <button
              onClick={() => onEditStart(task)}
              className={`grid h-8 w-8 place-items-center rounded-lg ${colors.text} transition-colors hover:bg-white/5`}
              title={tr("Edit task")}
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
                />
              </svg>
            </button>

            <button
              onClick={() => onDelete(task.id)}
              className="grid h-8 w-8 place-items-center rounded-lg text-red-400 transition-colors hover:bg-red-400/10 hover:text-red-300"
              title={tr("Delete task")}
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
                />
              </svg>
            </button>
          </div>
        </>
      )}
    </div>
  );
}
