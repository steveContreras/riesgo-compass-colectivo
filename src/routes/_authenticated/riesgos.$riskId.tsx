import { createFileRoute, Link, notFound, useNavigate, type ErrorComponentProps } from "@tanstack/react-router";
import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { RiskForm } from "@/components/risk/RiskForm";
import { RiskHistory } from "@/components/risk/RiskHistory";
import { Assignment, takenByOther } from "@/components/risk/Assignment";
import { RiskPlans } from "@/components/plans/RiskPlans";
import { hasCoveringPlan } from "@/lib/plans";
import { needsActionPlan } from "@/lib/scoring";
import { scoreOf } from "@/lib/method";
import { useI18n, type TKey } from "@/lib/i18n";
import { meQuery, refQuery, riskPlansQuery, riskQuery } from "@/lib/queries";

export const Route = createFileRoute("/_authenticated/riesgos/$riskId")({
  head: () => ({ meta: [{ title: "Riesgo — Riesgo Operacional" }, { name: "description", content: "Detalle y valoración del riesgo." }, { property: "og:title", content: "Riesgo" }, { property: "og:description", content: "Detalle y valoración del riesgo." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  loader: async ({ context, params }) => {
    const [risk] = await Promise.all([context.queryClient.ensureQueryData(riskQuery(params.riskId)), context.queryClient.ensureQueryData(refQuery), context.queryClient.ensureQueryData(riskPlansQuery(params.riskId))]);
    if (!risk) throw notFound();
  },
  errorComponent: ({ error }: ErrorComponentProps) => <p className="text-destructive">{error instanceof Error ? error.message : "Error"}</p>,
  notFoundComponent: () => <p>404</p>,
  component: RiskPage,
});

const SOURCE_FIELDS = ["unit", "department", "procedure", "user", "registered", "status", "plan_id", "plan_name", "plan_progress", "inherent", "residual"];

function RiskPage() {
  const { riskId } = Route.useParams();
  const { t, loc, money } = useI18n();
  const qc = useQueryClient();
  const { data: me } = useSuspenseQuery(meQuery);
  const { data: ref } = useSuspenseQuery(refQuery);
  const { data: risk } = useSuspenseQuery(riskQuery(riskId));
  const { data: plans } = useSuspenseQuery(riskPlansQuery(riskId));
  const navigate = useNavigate();
  // The risk this one was merged into; its code is missing when the reader may not see that risk.
  const { data: merged } = useQuery({
    queryKey: ["risk-code", risk?.merged_into], enabled: !!risk?.merged_into,
    queryFn: async () => (await supabase.from("risks").select("id, code").eq("id", risk?.merged_into ?? "").maybeSingle()).data,
  });
  const [ev, setEv] = useState({ description: "", loss: "", date: new Date().toISOString().slice(0, 10), category: "" });
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  if (!risk) return null;

  const covered = hasCoveringPlan(plans);
  const scored = scoreOf(ref, risk);
  const planWarning = needsActionPlan(scored.scale, scored.s.residualLevel) && !covered;
  const changes = [...risk.risk_changes].sort((a, b) => b.created_at.localeCompare(a.created_at));
  const events = [...risk.events].sort((a, b) => b.created_at.localeCompare(a.created_at));
  // A draft whose latest recorded change moved it back to draft was returned by Risk.
  // Taking or reassigning the risk and edits to a shared control are logged too, so those entries are skipped.
  const SIDE = ["assigned", "control_edit", "control_migrated"];
  const onlyAssignment = (details: unknown) => Array.isArray(details) && details.length > 0
    && details.every((d) => !!d && typeof d === "object" && !Array.isArray(d) && SIDE.includes(String(d["field"])));
  const lastChange = changes.find((c) => !onlyAssignment(c.details));
  const returned = risk.status === "borrador" && lastChange?.summary.includes("→ borrador") ? lastChange : null;
  const locked = takenByOther(risk, me);
  // What the bank's matrix said about this risk and has no field in the app.
  const src = risk.import_source && typeof risk.import_source === "object" && !Array.isArray(risk.import_source) ? risk.import_source : {};
  const source = SOURCE_FIELDS.flatMap((k) => { const v = src[k]; return typeof v === "string" && v ? [[k, v] as const] : []; });

  /** Event triage: "keep" closes the alert with a note; "new" does the same and opens a new risk prefilled from the event. */
  async function triage(kind: "keep" | "new") {
    if (!risk) return;
    if (!note.trim()) { toast.error(t("triageNoteRequired")); return; }
    if (kind === "new") {
      // The flag is cleared only after the new risk is saved (see riesgos.nuevo), so abandoning the form keeps the alert.
      navigate({ to: "/riesgos/nuevo", search: { from: risk.id, ev: events[0]?.id, note: note.trim().slice(0, 500) } });
      return;
    }
    setBusy(true);
    const { error } = await supabase.from("risks").update({
      needs_review: false, change_reason: (t("triageKeptPrefix") + note.trim()).slice(0, 1000),
    }).eq("id", risk.id);
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    setNote("");
    toast.success(t("saved"));
    qc.invalidateQueries();
  }

  function reassess() {
    toast(t("triageReassessHint"));
    document.getElementById("risk-form")?.scrollIntoView({ behavior: "smooth" });
  }

  async function report(e: React.FormEvent) {
    e.preventDefault();
    if (!ev.description.trim() || !risk) return;
    const { error } = await supabase.from("events").insert({
      risk_id: riskId, reported_by: me.id, description: ev.description.trim().slice(0, 2000),
      loss_amount: Number(ev.loss) || 0, occurred_on: ev.date, category_id: ev.category || risk.category_id,
    });
    if (error) { toast.error(error.message); return; }
    setEv({ ...ev, description: "", loss: "" });
    toast.success(t("saved"));
    qc.invalidateQueries();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl">{risk.code ? <span className="mr-2 text-muted-foreground">R{risk.code}</span> : null}{risk.risk || t("risk")}</h1>
        <span className="rounded border px-2 py-0.5 text-xs">{t(`status_${risk.status}`)}</span>
        {risk.archived_at && (
          <span data-testid="archived-badge" className="rounded border border-dashed px-2 py-0.5 text-xs text-muted-foreground">
            {risk.archive_reason === "unificado" ? <>{t("mergedInto")} {merged ? <Link to="/riesgos/$riskId" params={{ riskId: merged.id }} className="font-medium text-primary underline-offset-4 hover:underline">R{merged.code}</Link> : "—"}</>
              : risk.archive_reason === "eliminado" ? t("reason_eliminado") : t("archived")}
          </span>
        )}
        {risk.needs_review && <span className="rounded bg-destructive px-2 py-0.5 text-xs text-primary-foreground">{t("needsReview")}</span>}
        <Assignment kind="risk" id={risk.id} item={risk} me={me} canTake={!risk.archived_at} />
      </div>
      {returned && (
        <div className="rounded border border-warning bg-warning/15 p-3 text-sm">
          <p className="font-medium">{t("returnedBanner")}</p>
          <p>{returned.reason.replace(/^(Devuelto para corrección|Returned for correction): /, "")}</p>
          {!me.isStaff && <p className="mt-1 text-muted-foreground">{t("returnedAndSend")}</p>}
        </div>
      )}
      {me.isStaff && !locked && risk.needs_review && (
        <Card className="border-destructive">
          <CardHeader><CardTitle className="text-lg">{t("triageTitle")}</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm">
            {events[0] && <p className="rounded bg-muted p-2">{events[0].description} · {events[0].occurred_on} · {money(Number(events[0].loss_amount))}</p>}
            <p className="text-muted-foreground">{t("triageHint")}</p>
            <div className="space-y-1.5"><Label htmlFor="triage-note">{t("triageNote")}</Label><Textarea id="triage-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></div>
            <div className="flex flex-wrap gap-2">
              <Button disabled={busy} onClick={() => triage("keep")}>{t("triageKeep")}</Button>
              <Button disabled={busy} variant="outline" onClick={reassess}>{t("triageReassess")}</Button>
              <Button disabled={busy} variant="outline" onClick={() => triage("new")}>{t("triageNew")}</Button>
            </div>
          </CardContent>
        </Card>
      )}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <RiskForm key={`${risk.updated_at}-${risk.controls.length}`} risk={risk} me={me} ref={ref} hasPlan={covered} locked={locked} />
        <div className="space-y-6">
          <RiskPlans risk={risk} me={me} plans={plans} warn={planWarning} />
          <Card>
            <CardHeader><CardTitle className="text-lg">{t("events")}</CardTitle></CardHeader>
            <CardContent className="space-y-4">
              <form onSubmit={report} className="space-y-3">
                <div className="space-y-1.5"><Label htmlFor="ev-desc">{t("eventDesc")}</Label><Textarea id="ev-desc" rows={2} value={ev.description} onChange={(e) => setEv({ ...ev, description: e.target.value })} /></div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1.5"><Label htmlFor="ev-loss">{t("lossAmount")}</Label><Input id="ev-loss" inputMode="decimal" value={ev.loss} onChange={(e) => setEv({ ...ev, loss: e.target.value.replace(/[^\d.]/g, "") })} /></div>
                  <div className="space-y-1.5"><Label htmlFor="ev-date">{t("occurredOn")}</Label><Input id="ev-date" type="date" value={ev.date} onChange={(e) => setEv({ ...ev, date: e.target.value })} /></div>
                </div>
                <select aria-label={t("category")} className="h-9 w-full rounded border bg-card px-2 text-sm" value={ev.category} onChange={(e) => setEv({ ...ev, category: e.target.value })}>
                  <option value="">{t("category")}</option>
                  {ref.riskCategories.map((c) => <option key={c.id} value={c.id}>{loc(c.name)}</option>)}
                </select>
                <Button type="submit" variant="outline" className="w-full">{t("reportEvent")}</Button>
              </form>
              {events.map((e) => (
                <div key={e.id} className="border-t pt-3 text-sm">
                  <p>{e.description}</p>
                  <p className="text-xs text-muted-foreground">{e.occurred_on} · {money(Number(e.loss_amount))} · {loc(ref.riskCategories.find((c) => c.id === e.category_id)?.name)}</p>
                </div>
              ))}
            </CardContent>
          </Card>
          {source.length > 0 && (
            <details className="rounded-xl border bg-card p-4 text-sm" data-testid="import-source">
              <summary className="cursor-pointer font-medium">{t("origData")}</summary>
              <dl className="mt-3 space-y-2">
                {source.map(([k, v]) => <div key={k}><dt className="text-xs text-muted-foreground">{t(`src_${k}` as TKey)}</dt><dd className="break-words">{v}</dd></div>)}
              </dl>
            </details>
          )}
          <RiskHistory changes={changes} />
        </div>
      </div>
    </div>
  );
}
