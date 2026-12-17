export const PLAN_STATUSES = ["pendiente", "en_curso", "completado", "cancelado"] as const;
type PlanLike = { status: string; due_date: string };

/** Today's date (YYYY-MM-DD) where the user is, so a plan isn't late hours early in the evening. */
export function todayLocal(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export const isClosed = (p: { status: string }) => p.status === "completado" || p.status === "cancelado";

/** Late: the due date has passed and the plan is neither completed nor cancelled. */
export const isOverdue = (p: PlanLike, today: string = todayLocal()) => p.due_date < today && !isClosed(p);

/** A risk is covered by a plan that is pending, in progress or completed; a cancelled plan doesn't count. */
export const hasCoveringPlan = (plans: { status: string }[]) => plans.some((p) => p.status !== "cancelado");

/** Overdue plans first, then open ones, then closed ones; each group by due date. */
export function sortPlans<T extends PlanLike>(plans: T[], today: string = todayLocal()): T[] {
  const rank = (p: T) => (isOverdue(p, today) ? 0 : isClosed(p) ? 2 : 1);
  return [...plans].sort((a, b) => rank(a) - rank(b) || a.due_date.localeCompare(b.due_date));
}
