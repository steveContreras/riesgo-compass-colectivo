import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useI18n, type TKey } from "@/lib/i18n";
import { PLAN_STATUSES, isClosed, isOverdue } from "@/lib/plans";

export type Plan = Tables<"action_plans"> & { action_plan_updates: Tables<"action_plan_updates">[] };
type Me = { id: string; isStaff: boolean };
const sel = "h-9 w-full rounded border bg-card px-2 text-sm";

export const planStatusKey = (status: string) => `plan_${status}` as TKey;

/** Admins can always update a plan; the responsible person can until it is completed or cancelled. */
export const canUpdatePlan = (plan: Plan, me: Me) => me.isStaff || (plan.responsible_id === me.id && !isClosed(plan));

export function PlanBadges({ plan }: { plan: Plan }) {
  const { t } = useI18n();
  return (
    <span className="inline-flex flex-wrap gap-1">
      <span className="rounded border px-2 py-0.5 text-xs">{t(planStatusKey(plan.status))}</span>
      {isOverdue(plan) && <span data-testid="overdue-badge" className="rounded bg-destructive px-2 py-0.5 text-xs text-primary-foreground">{t("overdue")}</span>}
    </span>
  );
}

/** A plan's update form (for those who may change it) and its log. Changes go only through update_action_plan. */
export function PlanDetail({ plan, me }: { plan: Plan; me: Me }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [status, setStatus] = useState(plan.status);
  const [note, setNote] = useState("");
  const [due, setDue] = useState(plan.due_date);
  const [busy, setBusy] = useState(false);
  const log = [...plan.action_plan_updates].sort((a, b) => b.created_at.localeCompare(a.created_at));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!note.trim()) { toast.error(t("planNoteRequired")); return; }
    setBusy(true);
    const { error } = await supabase.rpc("update_action_plan", {
      p_plan: plan.id, p_status: status, p_note: note.trim().slice(0, 2000),
      ...(me.isStaff && due && due !== plan.due_date ? { p_due: due } : {}),
    });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    setNote("");
    toast.success(t("planSaved"));
    await qc.invalidateQueries();
  }

  return (
    <div className="space-y-3 text-sm" data-testid="plan-detail">
      {canUpdatePlan(plan, me) && (
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor={`plan-status-${plan.id}`}>{t("status")}</Label>
            <select id={`plan-status-${plan.id}`} className={sel} value={status} onChange={(e) => setStatus(e.target.value)}>
              {PLAN_STATUSES.map((s) => <option key={s} value={s}>{t(planStatusKey(s))}</option>)}
            </select>
          </div>
          {me.isStaff && (
            <div className="space-y-1.5">
              <Label htmlFor={`plan-due-${plan.id}`}>{t("newDueDate")}</Label>
              <Input id={`plan-due-${plan.id}`} type="date" value={due} onChange={(e) => setDue(e.target.value)} />
            </div>
          )}
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor={`plan-note-${plan.id}`}>{t("planNote")}</Label>
            <Textarea id={`plan-note-${plan.id}`} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="sm:col-span-2"><Button type="submit" size="sm" disabled={busy}>{t("update")}</Button></div>
        </form>
      )}
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{t("planLog")}</p>
        <ul className="mt-1 divide-y">
          {log.map((u, i) => (
            <li key={u.id} data-testid="plan-log-entry" className="py-2">
              <p className="text-xs text-muted-foreground">{new Date(u.created_at).toLocaleString()} · {u.changed_by_name ?? "—"}</p>
              <p><span className="font-medium">{t(planStatusKey(u.status))}</span> · {t("dueDate")}: {u.due_date}</p>
              <p>{[i === log.length - 1 ? t("planCreated") : "", u.note ?? ""].filter(Boolean).join(" · ")}</p>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
