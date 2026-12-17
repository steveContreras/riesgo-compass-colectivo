import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { usersQuery } from "@/lib/queries";

type Me = { id: string; isAdmin: boolean; isStaff: boolean };
type Item = { assigned_to: string | null; assigned_name: string | null };

export { matchesAssigned, takenByOther } from "@/lib/assignment";

/** Who attends a risk or event. Staff take an unassigned item; only administrators reassign or unassign (take_item / assign_item). */
export function Assignment({ kind, id, item, me, canTake = true }: { kind: "risk" | "event"; id: string; item: Item; me: Me; canTake?: boolean }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { data: users } = useQuery({ ...usersQuery, enabled: me.isAdmin });
  const staff = (users ?? []).filter((u) => u.isStaff);

  async function run(p: PromiseLike<{ error: { message: string } | null }>) {
    const { error } = await p;
    if (error) toast.error(error.message.startsWith("taken by ") ? `${t("takenBy")} ${error.message.slice(9)}` : error.message);
    else toast.success(t("saved"));
    await qc.invalidateQueries();
  }

  if (!me.isStaff && !item.assigned_to) return null;
  return (
    <span className="inline-flex flex-wrap items-center gap-2 text-sm" data-testid="assignment">
      {item.assigned_to
        ? <span>{t("attendedBy")} <span className="font-medium">{item.assigned_name ?? "—"}</span></span>
        : canTake
          ? <Button size="sm" variant="outline" onClick={() => run(supabase.rpc("take_item", { p_kind: kind, p_id: id }))}>{t("take")}</Button>
          : <span className="text-muted-foreground">{t("unassigned")}</span>}
      {me.isAdmin && (
        <select aria-label={t("reassign")} className="h-8 max-w-44 rounded border bg-card px-2 text-sm" value=""
          onChange={(e) => { if (e.target.value) void run(supabase.rpc("assign_item", { p_kind: kind, p_id: id, p_user: (e.target.value === "__none" ? null : e.target.value) as string })); }}>
          <option value="">{t("reassign")}…</option>
          {staff.filter((u) => u.id !== item.assigned_to).map((u) => <option key={u.id} value={u.id}>{u.full_name || u.email}</option>)}
          {item.assigned_to && <option value="__none">{t("unassign")}</option>}
        </select>
      )}
    </span>
  );
}

/** The "Asignado a" filter of the matrix and the events register. */
export function AssignedFilter({ value, onChange, me }: { value: string | undefined; onChange: (v: string | undefined) => void; me: Me }) {
  const { t } = useI18n();
  const { data: users } = useQuery({ ...usersQuery, enabled: me.isAdmin });
  return (
    <select aria-label={t("assignedTo")} className="h-9 max-w-48 rounded border bg-card px-2 text-sm" value={value ?? ""} onChange={(e) => onChange(e.target.value || undefined)}>
      <option value="">{t("assignedTo")}: {t("all")}</option>
      <option value="none">{t("unassigned")}</option>
      <option value="mine">{t("mine")}</option>
      {me.isAdmin && (users ?? []).filter((u) => u.isStaff && u.id !== me.id).map((u) => <option key={u.id} value={u.id}>{u.full_name || u.email}</option>)}
    </select>
  );
}
