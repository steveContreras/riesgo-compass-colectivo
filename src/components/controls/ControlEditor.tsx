import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useI18n, type TKey } from "@/lib/i18n";
import { risksQuery, type CatalogControl } from "@/lib/queries";
import { asRating, controlCoverage, EMPTY_RATING, type ControlRating, type ScaleSet } from "@/lib/scoring";

type Me = { id: string; isStaff: boolean; profile: { area_id: string | null } | null };
type Unit = { id: string; name: string; active: boolean };
export type ControlDraft = { id?: string; code: string; name: string; description: string; supervisor: string; management_unit_id: string } & ControlRating;

export const emptyDraft = (unitId: string): ControlDraft => ({ code: "", name: "", description: "", supervisor: "", management_unit_id: unitId, ...EMPTY_RATING });
export const toDraft = (c: Tables<"controls">): ControlDraft => ({
  id: c.id, code: c.code ?? "", name: c.name, description: c.description, supervisor: c.supervisor ?? "", management_unit_id: c.management_unit_id ?? "", ...asRating(c),
});
/** The fields save_control and save_risk take for a control. */
export const draftFields = ({ id: _id, ...d }: ControlDraft) => ({
  ...d, code: d.code.trim().slice(0, 40) || null, name: d.name.trim().slice(0, 300), description: d.description.trim().slice(0, 2000),
  supervisor: d.supervisor.trim().slice(0, 300) || null, management_unit_id: d.management_unit_id || null,
});

/** Database refusals in the user's language. */
export function controlError(message: string, t: (k: TKey) => string): string {
  if (message.startsWith("taken by ")) return `${t("takenBy")} ${message.slice(9)}`;
  const known: Record<string, TKey> = {
    "change reason required": "reasonRequired", "control is used by other risks": "controlUsedElsewhere", "control name required": "controlNameRequired",
    "control code already used": "controlCodeUsed", "rate at least one impact dimension": "rateOneImpact",
  };
  const key = known[message];
  return key ? t(key) : message;
}

/** Strength and coverage of a control with a company's scale set. */
export function ControlStats({ rating, scale }: { rating: ControlRating; scale: ScaleSet }) {
  const { t } = useI18n();
  const c = controlCoverage(rating, scale);
  return (
    <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground" data-testid="control-stats">
      <span>{t("strength")}: <b className="text-foreground">{(c.strength * 100).toFixed(1)}%</b></span>
      <span>{t("cdcF")}: <b className="text-foreground">{c.cdcF.toFixed(3)}</b></span>
      <span>{t("cdcI")}: <b className="text-foreground">{c.cdcI.toFixed(3)}</b></span>
    </span>
  );
}

const sel = "h-9 w-full rounded border bg-card px-2 text-sm disabled:opacity-60";

/** Every field of a control: identification, the bank's design and execution criteria, and the mitigation levels. */
export function ControlFields({ value, onChange, scale, units, disabled }: { value: ControlDraft; onChange: (v: ControlDraft) => void; scale: ScaleSet; units: Unit[]; disabled?: boolean }) {
  const { t } = useI18n();
  const set = (patch: Partial<ControlDraft>) => onChange({ ...value, ...patch });
  const levels = (key: string, max: number) => Array.from({ length: max + 1 }, (_, n) => <option key={n} value={n}>{n} · {t(`c_${key}_${n}` as TKey)}</option>);
  return (
    <fieldset disabled={disabled} className="space-y-4">
      <div className="grid gap-3 md:grid-cols-[10rem_minmax(0,1fr)]">
        <div className="space-y-1.5"><Label htmlFor="ctl-code">{t("controlCode")}</Label><Input id="ctl-code" maxLength={40} value={value.code} onChange={(e) => set({ code: e.target.value })} /></div>
        <div className="space-y-1.5"><Label htmlFor="ctl-name">{t("controlName")}</Label><Input id="ctl-name" maxLength={300} value={value.name} onChange={(e) => set({ name: e.target.value })} /></div>
        <div className="space-y-1.5 md:col-span-2"><Label htmlFor="ctl-desc">{t("description")}</Label><Textarea id="ctl-desc" rows={2} value={value.description} onChange={(e) => set({ description: e.target.value })} /></div>
        <div className="space-y-1.5">
          <Label htmlFor="ctl-unit">{t("unit")}</Label>
          <select id="ctl-unit" className={sel} value={value.management_unit_id} onChange={(e) => set({ management_unit_id: e.target.value })}>
            <option value="">{t("choose")}</option>
            {units.filter((u) => u.active || u.id === value.management_unit_id).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
        </div>
        <div className="space-y-1.5"><Label htmlFor="ctl-sup">{t("supervisor")}</Label><Input id="ctl-sup" maxLength={300} value={value.supervisor} onChange={(e) => set({ supervisor: e.target.value })} /></div>
      </div>
      <div>
        <p className="mb-2 text-sm font-semibold">{t("designCriteria")}</p>
        <div className="grid gap-3 md:grid-cols-3">
          {scale.control.design.map((k) => (
            <div key={k.key} className="space-y-1.5">
              <Label htmlFor={`ctl-${k.key}`}>{t(`c_${k.key}` as TKey)} <span className="text-muted-foreground">({k.weight}%)</span></Label>
              <select id={`ctl-${k.key}`} className={sel} value={value[k.key]} onChange={(e) => set({ [k.key]: Number(e.target.value) })}>{levels(k.key, k.max)}</select>
            </div>
          ))}
        </div>
      </div>
      <div>
        <p className="mb-2 text-sm font-semibold">{t("executionCriteria")}</p>
        <div className="grid gap-3 md:grid-cols-3">
          {scale.control.execution.map((k) => (
            <div key={k.key} className="space-y-1.5">
              <Label htmlFor={`ctl-${k.key}`}>{t(`c_${k.key}` as TKey)} <span className="text-muted-foreground">({k.weight}%)</span></Label>
              <select id={`ctl-${k.key}`} className={sel} value={value[k.key] ? "1" : "0"} onChange={(e) => set({ [k.key]: e.target.value === "1" })}>
                <option value="1">{t("yesWord")} · {t(`c_${k.key}_yes` as TKey)}</option>
                <option value="0">{t("noWord")} · {t(`c_${k.key}_no` as TKey)}</option>
              </select>
            </div>
          ))}
        </div>
      </div>
      <div>
        <p className="mb-2 text-sm font-semibold">{t("mitigation")}</p>
        <div className="grid gap-3 md:grid-cols-2">
          {(["mit_probability", "mit_impact"] as const).map((k) => (
            <div key={k} className="space-y-1.5">
              <Label htmlFor={`ctl-${k}`}>{t(`c_${k}`)}</Label>
              <select id={`ctl-${k}`} className={sel} value={value[k]} onChange={(e) => set({ [k]: Number(e.target.value) })}>{levels(k, 3)}</select>
            </div>
          ))}
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={value.active} onChange={(e) => set({ active: e.target.checked })} />{t("activeWord")}</label>
    </fieldset>
  );
}

/**
 * Creates or edits a control. A saved control is shared: it saves at once through save_control, which writes the change
 * in the history of every linked risk, so the dialog lists those risks first. With `onLocalSave` nothing is sent:
 * the caller keeps the draft (a new control saved together with its risk).
 */
export function ControlDialog({ control, initial, onLocalSave, onClose, scale, units, me }: {
  control: CatalogControl | null; initial: ControlDraft; onLocalSave?: (d: ControlDraft) => void; onClose: () => void;
  scale: ScaleSet; units: Unit[]; me: Me;
}) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const [draft, setDraft] = useState(initial);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const { data: risks } = useQuery({ ...risksQuery, enabled: !!control });
  const linked = control ? (risks ?? []).filter((r) => r.controls.some((c) => c.id === control.id)) : [];
  const usage = control?.usage ?? 0;
  // The database decides; this mirrors it so owners see why they can't edit. Owners: only their own drafts use it.
  const myArea = me.profile?.area_id ?? null;
  const ownerOk = !control || (usage === linked.length && linked.every((r) => r.status === "borrador" && r.area_id === myArea) && (usage > 0 || control.created_by === me.id));
  const canEdit = me.isStaff || ownerOk;
  const needsReason = !!control && me.isStaff && linked.some((r) => r.status !== "borrador");

  async function save() {
    if (!draft.name.trim()) { toast.error(t("controlNameRequired")); return; }
    if (onLocalSave) { onLocalSave(draft); onClose(); return; }
    if (needsReason && !reason.trim()) { toast.error(t("reasonRequired")); return; }
    setBusy(true);
    const { error } = await supabase.rpc("save_control", {
      ...(control ? { p_control: control.id } : {}), p_fields: draftFields(draft), ...(reason.trim() ? { p_reason: reason.trim().slice(0, 1000) } : {}),
    });
    setBusy(false);
    if (error) { toast.error(controlError(error.message, t)); return; }
    await qc.invalidateQueries();
    toast.success(t("saved"));
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent aria-describedby={undefined} className="max-h-[90vh] max-w-3xl overflow-y-auto" data-testid="control-dialog">
        <DialogHeader><DialogTitle>{control ? t("editControl") : t("newControl")}</DialogTitle></DialogHeader>
        {control && usage > 0 && (
          <div className="rounded border border-warning bg-warning/15 p-3 text-sm" data-testid="control-usage">
            <p className="font-medium">{t("usedBy")} {usage} {t("risksWord")}</p>
            <ul className="mt-1 space-y-0.5">
              {linked.map((r) => (
                <li key={r.id}><Link to="/riesgos/$riskId" params={{ riskId: r.id }} className="underline-offset-4 hover:underline" onClick={onClose}>R{r.code} · {r.risk}</Link> <span className="text-muted-foreground">({t(`status_${r.status}`)})</span></li>
              ))}
              {usage > linked.length && <li className="text-muted-foreground">+{usage - linked.length} {t("hiddenRisks")}</li>}
            </ul>
          </div>
        )}
        {!canEdit && <p className="rounded border bg-muted p-3 text-sm" data-testid="control-locked">{t("controlUsedElsewhere")}</p>}
        <ControlFields value={draft} onChange={setDraft} scale={scale} units={units} disabled={!canEdit || busy} />
        <ControlStats rating={draft} scale={scale} />
        {canEdit && control && me.isStaff && usage > 0 && (
          <div className="space-y-1.5">
            <Label htmlFor="ctl-reason">{t("changeReason")}</Label>
            <Textarea id="ctl-reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>{t("cancel")}</Button>
          {canEdit && <Button disabled={busy} onClick={save}>{onLocalSave ? t("add") : t("saveChanges")}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
