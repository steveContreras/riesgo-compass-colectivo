import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useI18n } from "@/lib/i18n";
import { sortPlans } from "@/lib/plans";
import { usersQuery } from "@/lib/queries";
import { PlanBadges, PlanDetail, canUpdatePlan, type Plan } from "./PlanParts";

type Me = { id: string; isStaff: boolean; profile: { area_id: string | null } | null };
type Risk = Pick<Tables<"risks">, "id" | "area_id" | "archived_at"> & { controls: Pick<Tables<"controls">, "id" | "code" | "name">[] };
const sel = "h-9 w-full rounded border bg-card px-2 text-sm";

/** The risk's action plans. Plans are created only through create_action_plan, which applies the same rules as this card. */
export function RiskPlans({ risk, me, plans, warn }: { risk: Risk; me: Me; plans: Plan[]; warn: boolean }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  // Only Risk staff may read the organization's members, and only they pick the responsible person.
  const { data: users } = useQuery({ ...usersQuery, enabled: me.isStaff });
  const [open, setOpen] = useState<string | null>(null);
  const [f, setF] = useState({ description: "", control: "", responsible: me.id, due: "" });
  const [busy, setBusy] = useState(false);
  const canCreate = !risk.archived_at && (me.isStaff || (!!me.profile?.area_id && me.profile.area_id === risk.area_id));

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!f.description.trim() || !f.due) { toast.error(t("planFieldsRequired")); return; }
    setBusy(true);
    const { error } = await supabase.rpc("create_action_plan", {
      p_risk: risk.id, p_description: f.description.trim().slice(0, 2000), p_due: f.due,
      ...(f.control ? { p_control: f.control } : {}),
      ...(me.isStaff ? { p_responsible: f.responsible } : {}),
    });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    setF({ description: "", control: "", responsible: me.id, due: "" });
    toast.success(t("planSaved"));
    await qc.invalidateQueries();
  }

  return (
    <Card data-testid="risk-plans" className={warn ? "border-warning" : undefined}>
      <CardHeader><CardTitle className="text-lg">{t("navPlans")}</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        {warn && <p data-testid="plan-warning" className="rounded border border-warning bg-warning/15 p-3 text-sm">{t("planRequired")}</p>}
        {plans.length === 0 && !warn && <p className="text-sm text-muted-foreground">{t("none")}</p>}
        {sortPlans(plans).map((p) => (
          <div key={p.id} data-testid="plan-item" className="space-y-2 border-t pt-3 text-sm first:border-t-0 first:pt-0">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
              <p className="min-w-0">{p.description}</p>
              <PlanBadges plan={p} />
            </div>
            <p className="text-xs text-muted-foreground">{t("planControl")}: {p.control_text ?? t("newControl")}</p>
            <p className="text-xs text-muted-foreground">{t("responsible")}: {p.responsible_name ?? "—"} · {t("dueDate")}: {p.due_date}</p>
            <Button size="sm" variant="outline" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>
              {canUpdatePlan(p, me) ? t("update") : t("planLog")}
            </Button>
            {open === p.id && <div className="rounded bg-muted/40 p-3"><PlanDetail plan={p} me={me} /></div>}
          </div>
        ))}
        {canCreate && (
          <form onSubmit={create} className="space-y-3 border-t pt-4">
            <div className="space-y-1.5"><Label htmlFor="plan-desc">{t("planDesc")}</Label><Textarea id="plan-desc" rows={2} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
            <div className="space-y-1.5">
              <Label htmlFor="plan-control">{t("planControl")}</Label>
              <select id="plan-control" className={sel} value={f.control} onChange={(e) => setF({ ...f, control: e.target.value })}>
                <option value="">{t("newControl")}</option>
                {risk.controls.map((c) => <option key={c.id} value={c.id}>{c.code ? `${c.code} · ` : ""}{c.name}</option>)}
              </select>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {me.isStaff && (
                <div className="space-y-1.5">
                  <Label htmlFor="plan-responsible">{t("responsible")}</Label>
                  <select id="plan-responsible" className={sel} value={f.responsible} onChange={(e) => setF({ ...f, responsible: e.target.value })}>
                    {(users ?? []).map((u) => <option key={u.id} value={u.id}>{u.full_name || u.email}</option>)}
                  </select>
                </div>
              )}
              <div className="space-y-1.5"><Label htmlFor="plan-due">{t("dueDate")}</Label><Input id="plan-due" type="date" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} /></div>
            </div>
            {!me.isStaff && <p className="text-xs text-muted-foreground">{t("planSelf")}</p>}
            <Button type="submit" variant="outline" className="w-full" disabled={busy}>{me.isStaff ? t("addPlan") : t("proposePlan")}</Button>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
