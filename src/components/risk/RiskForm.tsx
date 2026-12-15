import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Archive, ArchiveRestore, Plus, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { LevelBadge } from "./LevelBadge";
import { useI18n, type TKey } from "@/lib/i18n";
import { asImpacts } from "@/lib/queries";
import { scoreRisk } from "@/lib/scoring";

type Ref = {
  areas: Tables<"areas">[];
  processes: Tables<"processes">[];
  impacts: Array<Tables<"impact_categories"> & { weight: number }>;
  riskCategories: Tables<"risk_categories">[];
};
type Me = { id: string; isAdmin: boolean; profile: { area_id: string | null } | null };
type ControlDraft = { description: string; design: number; effectiveness: number; annual_cost: string };
type Risk = Tables<"risks"> & { controls: Tables<"controls">[] };

const FIELDS = ["activity", "risk", "cause", "consequence"] as const;
const sel = "h-9 w-full rounded border bg-card px-2 text-sm disabled:opacity-60";

export function RiskForm({ risk, me, ref }: { risk: Risk | null; me: Me; ref: Ref }) {
  const { t, loc } = useI18n();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [areaId, setAreaId] = useState(risk?.area_id ?? me.profile?.area_id ?? ref.areas[0]?.id ?? "");
  const [processId, setProcessId] = useState(risk?.process_id ?? "");
  const [categoryId, setCategoryId] = useState(risk?.category_id ?? "");
  const [text, setText] = useState<Record<(typeof FIELDS)[number], string>>({
    activity: risk?.activity ?? "", risk: risk?.risk ?? "", cause: risk?.cause ?? "", consequence: risk?.consequence ?? "",
  });
  const [probability, setProbability] = useState(risk?.probability ?? 1);
  const [impacts, setImpacts] = useState<Record<string, number>>(asImpacts(risk?.impacts));
  const [controls, setControls] = useState<ControlDraft[]>(
    (risk?.controls ?? []).map((c) => ({ description: c.description, design: c.design, effectiveness: c.effectiveness, annual_cost: c.annual_cost?.toString() ?? "" })),
  );
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const canEdit = me.isAdmin || !risk || risk.status === "borrador";
  const needsReason = !!risk && me.isAdmin && (risk.status !== "borrador" || risk.created_by !== me.id);
  const score = scoreRisk({ probability, impacts, controls }, ref.impacts);

  async function save(action: "draft" | "submit" | "save" | "validate") {
    if (!text.risk.trim()) { toast.error(`${t("risk")}?`); return; }
    if (needsReason && !reason.trim()) { toast.error(t("reasonRequired")); return; }
    setBusy(true);
    try {
      const fields = {
        area_id: areaId, process_id: processId || null, category_id: categoryId || null,
        activity: text.activity.trim().slice(0, 2000), risk: text.risk.trim().slice(0, 2000),
        cause: text.cause.trim().slice(0, 2000), consequence: text.consequence.trim().slice(0, 2000),
        probability, impacts,
      };
      const status = action === "submit" ? "enviado" : action === "validate" ? "validado" : action === "draft" ? "borrador" : (risk?.status ?? "borrador");
      const controlRows = (id: string) => controls.filter((c) => c.description.trim()).map((c) => ({
        risk_id: id, description: c.description.trim().slice(0, 1000), design: c.design, effectiveness: c.effectiveness,
        annual_cost: c.annual_cost ? Number(c.annual_cost) : null,
      }));
      let id = risk?.id;
      if (!id) {
        const { data, error } = await supabase.from("risks").insert({ ...fields, created_by: me.id, status: "borrador" }).select("id").single();
        if (error) throw error;
        id = data.id;
      } else {
        const del = await supabase.from("controls").delete().eq("risk_id", id);
        if (del.error) throw del.error;
      }
      const rows = controlRows(id);
      if (rows.length) {
        const ins = await supabase.from("controls").insert(rows);
        if (ins.error) throw ins.error;
      }
      // The database writes the history entry from change_reason; the browser never inserts it.
      const up = await supabase.from("risks").update({
        ...fields, status, ...(me.isAdmin ? { needs_review: false } : {}),
        ...(needsReason ? { change_reason: reason.trim().slice(0, 1000) } : {}),
      }).eq("id", id);
      if (up.error) throw up.error;
      await qc.invalidateQueries();
      toast.success(t("saved"));
      setReason("");
      if (!risk) navigate({ to: "/riesgos/$riskId", params: { riskId: id } });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Error");
    } finally {
      setBusy(false);
    }
  }

  async function toggleArchive() {
    if (!risk) return;
    if (needsReason && !reason.trim()) { toast.error(t("reasonRequired")); return; }
    setBusy(true);
    const { error } = await supabase.from("risks").update({
      archived_at: risk.archived_at ? null : new Date().toISOString(),
      ...(needsReason ? { change_reason: reason.trim().slice(0, 1000) } : {}),
    }).eq("id", risk.id);
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    await qc.invalidateQueries();
    toast.success(t("saved"));
    setReason("");
  }

  const scaleOpts = (prefix: "prob" | "imp" | "q", n: number) =>
    Array.from({ length: n }, (_, k) => <option key={k} value={k + 1}>{k + 1} · {t(`${prefix}_${k + 1}` as TKey)}</option>);

  return (
    <div className="space-y-6">
      {!canEdit && <p className="rounded border border-level-alto bg-level-alto/15 p-3 text-sm">{t("readOnly")}</p>}
      <fieldset disabled={!canEdit || busy} className="space-y-6">
        <Card>
          <CardHeader><CardTitle className="text-lg">{t("identification")}</CardTitle></CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="area">{t("area")}</Label>
              <select id="area" className={sel} value={areaId} disabled={!me.isAdmin} onChange={(e) => { setAreaId(e.target.value); setProcessId(""); }}>
                {ref.areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="process">{t("process")}</Label>
              <select id="process" className={sel} value={processId} onChange={(e) => setProcessId(e.target.value)}>
                <option value="">{t("choose")}</option>
                {ref.processes.filter((p) => p.area_id === areaId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="category">{t("category")}</Label>
              <select id="category" className={sel} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                <option value="">{t("choose")}</option>
                {ref.riskCategories.map((c) => <option key={c.id} value={c.id}>{loc(c.name)}</option>)}
              </select>
            </div>
            {FIELDS.map((f) => (
              <div key={f} className={f === "risk" || f === "activity" ? "space-y-1.5 md:col-span-3" : "space-y-1.5 md:col-span-3 lg:col-span-3"}>
                <Label htmlFor={f}>{t(f)}</Label>
                <Textarea id={f} rows={2} value={text[f]} onChange={(e) => setText({ ...text, [f]: e.target.value })} />
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="text-lg">{t("valuation")}</CardTitle>
            <LevelBadge level={score.inherentLevel} score={score.inherent} />
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1.5 md:col-span-2">
              <Label htmlFor="prob">{t("probability")}</Label>
              <select id="prob" className={sel} value={probability} onChange={(e) => setProbability(Number(e.target.value))}>{scaleOpts("prob", 5)}</select>
            </div>
            {ref.impacts.map((c) => (
              <div key={c.id} className="space-y-1.5">
                <Label htmlFor={`imp-${c.id}`}>{t("impact")} {loc(c.name).toLowerCase()} <span className="text-muted-foreground">({c.weight})</span></Label>
                <select id={`imp-${c.id}`} className={sel} value={impacts[c.id] ?? 1} onChange={(e) => setImpacts({ ...impacts, [c.id]: Number(e.target.value) })}>{scaleOpts("imp", 5)}</select>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="text-lg">{t("controls")}</CardTitle>
            <div className="flex items-center gap-2 text-sm"><span className="text-muted-foreground">{t("residual")}</span><LevelBadge level={score.residualLevel} score={score.residual} /></div>
          </CardHeader>
          <CardContent className="space-y-4">
            {controls.map((c, k) => {
              const set = (patch: Partial<ControlDraft>) => setControls(controls.map((x, j) => (j === k ? { ...x, ...patch } : x)));
              return (
                <div key={k} className="grid gap-3 rounded border p-3 md:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))_auto]">
                  <Input aria-label={t("controlDesc")} placeholder={t("controlDesc")} value={c.description} onChange={(e) => set({ description: e.target.value })} />
                  <select aria-label={t("design")} className={sel} value={c.design} onChange={(e) => set({ design: Number(e.target.value) })}>{Array.from({ length: 3 }, (_, n) => <option key={n} value={n + 1}>{t("design")}: {t(`q_${n + 1}` as TKey)}</option>)}</select>
                  <select aria-label={t("effectiveness")} className={sel} value={c.effectiveness} onChange={(e) => set({ effectiveness: Number(e.target.value) })}>{Array.from({ length: 3 }, (_, n) => <option key={n} value={n + 1}>{t("effectiveness")}: {t(`q_${n + 1}` as TKey)}</option>)}</select>
                  <Input aria-label={t("annualCost")} placeholder={t("annualCost")} inputMode="decimal" value={c.annual_cost} onChange={(e) => set({ annual_cost: e.target.value.replace(/[^\d.]/g, "") })} />
                  <Button type="button" variant="ghost" size="icon" aria-label={t("delete")} onClick={() => setControls(controls.filter((_, j) => j !== k))}><Trash2 /></Button>
                </div>
              );
            })}
            <Button type="button" variant="outline" onClick={() => setControls([...controls, { description: "", design: 2, effectiveness: 2, annual_cost: "" }])}><Plus />{t("addControl")}</Button>
          </CardContent>
        </Card>

        {needsReason && (
          <div className="space-y-1.5">
            <Label htmlFor="reason">{t("changeReason")}</Label>
            <Textarea id="reason" rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          {!me.isAdmin && <><Button variant="outline" onClick={() => save("draft")}>{t("saveDraft")}</Button><Button onClick={() => save("submit")}>{t("submit")}</Button></>}
          {me.isAdmin && <><Button variant="outline" onClick={() => save("save")}>{risk ? t("saveChanges") : t("saveDraft")}</Button>{risk && <Button onClick={() => save("validate")}>{t("validate")}</Button>}{risk && <Button variant="ghost" onClick={toggleArchive}>{risk.archived_at ? <ArchiveRestore /> : <Archive />}{risk.archived_at ? t("restore") : t("archive")}</Button>}</>}
        </div>
      </fieldset>
    </div>
  );
}
