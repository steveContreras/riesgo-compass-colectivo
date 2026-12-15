import { createFileRoute, notFound, type ErrorComponentProps } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { RiskForm } from "@/components/risk/RiskForm";
import { useI18n } from "@/lib/i18n";
import { meQuery, refQuery, riskQuery } from "@/lib/queries";

export const Route = createFileRoute("/_authenticated/riesgos/$riskId")({
  head: () => ({ meta: [{ title: "Riesgo — Riesgo Operacional" }, { name: "description", content: "Detalle y valoración del riesgo." }, { property: "og:title", content: "Riesgo" }, { property: "og:description", content: "Detalle y valoración del riesgo." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  loader: async ({ context, params }) => {
    const [risk] = await Promise.all([context.queryClient.ensureQueryData(riskQuery(params.riskId)), context.queryClient.ensureQueryData(refQuery)]);
    if (!risk) throw notFound();
  },
  errorComponent: ({ error }: ErrorComponentProps) => <p className="text-destructive">{error instanceof Error ? error.message : "Error"}</p>,
  notFoundComponent: () => <p>404</p>,
  component: RiskPage,
});

function RiskPage() {
  const { riskId } = Route.useParams();
  const { t, loc, money } = useI18n();
  const qc = useQueryClient();
  const { data: me } = useSuspenseQuery(meQuery);
  const { data: ref } = useSuspenseQuery(refQuery);
  const { data: risk } = useSuspenseQuery(riskQuery(riskId));
  const [ev, setEv] = useState({ description: "", loss: "", date: new Date().toISOString().slice(0, 10), category: "" });
  if (!risk) return null;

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
        {risk.archived_at && <span className="rounded border border-dashed px-2 py-0.5 text-xs text-muted-foreground">{t("archived")}</span>}
        {risk.needs_review && <span className="rounded bg-level-critico px-2 py-0.5 text-xs text-primary-foreground">{t("needsReview")}</span>}
      </div>
      <div className="grid gap-6 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <RiskForm key={risk.updated_at} risk={risk} me={me} ref={ref} />
        <div className="space-y-6">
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
              {[...risk.events].sort((a, b) => b.created_at.localeCompare(a.created_at)).map((e) => (
                <div key={e.id} className="border-t pt-3 text-sm">
                  <p>{e.description}</p>
                  <p className="text-xs text-muted-foreground">{e.occurred_on} · {money(Number(e.loss_amount))} · {loc(ref.riskCategories.find((c) => c.id === e.category_id)?.name)}</p>
                </div>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-lg">{t("history")}</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-sm">
              {risk.risk_changes.length === 0 && <p className="text-muted-foreground">{t("none")}</p>}
              {[...risk.risk_changes].sort((a, b) => b.created_at.localeCompare(a.created_at)).map((c) => (
                <div key={c.id} className="border-t pt-3 first:border-0 first:pt-0">
                  <p>{c.reason}</p>
                  <p className="text-xs text-muted-foreground">{new Date(c.created_at).toLocaleString()}{c.summary ? ` · ${c.summary}` : ""}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
