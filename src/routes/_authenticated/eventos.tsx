import { createFileRoute, Link, type ErrorComponentProps } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Fragment, useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useI18n, type TKey } from "@/lib/i18n";
import { eventsQuery, meQuery, refQuery, risksQuery, type RefData } from "@/lib/queries";
import { codeName, eventTypePath } from "@/lib/catalogs";
import { Assignment, AssignedFilter, matchesAssigned, takenByOther } from "@/components/risk/Assignment";

/** `focus`: the event an alert points to. The rest are the register's filters. */
type Search = { focus?: string | undefined; pending?: boolean | undefined; area?: string | undefined; type?: string | undefined; assigned?: string | undefined };
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const sel = "h-9 w-full rounded border bg-card px-2 text-sm";

export const Route = createFileRoute("/_authenticated/eventos")({
  head: () => ({ meta: [{ title: "Eventos — Riesgo Operacional" }, { name: "description", content: "Registro de eventos reportados y su revisión." }, { property: "og:title", content: "Eventos" }, { property: "og:description", content: "Registro de eventos reportados y su revisión." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  validateSearch: (s: Record<string, unknown>): Search => ({ focus: str(s["focus"]), pending: s["pending"] === true || s["pending"] === "true" ? true : undefined, area: str(s["area"]), type: str(s["type"]), assigned: str(s["assigned"]) }),
  loader: ({ context }) => Promise.all([context.queryClient.ensureQueryData(eventsQuery), context.queryClient.ensureQueryData(refQuery), context.queryClient.ensureQueryData(risksQuery)]),
  errorComponent: ({ error }: ErrorComponentProps) => <p className="text-destructive">{error instanceof Error ? error.message : "Error"}</p>,
  notFoundComponent: () => <p>404</p>,
  component: Events,
});

function Events() {
  const { t, loc, money } = useI18n();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: me } = useSuspenseQuery(meQuery);
  const { data: ref } = useSuspenseQuery(refQuery);
  const { data: events } = useSuspenseQuery(eventsQuery);
  const [showForm, setShowForm] = useState(false);
  const [reviewing, setReviewing] = useState<string | null>(null);

  useEffect(() => {
    if (search.focus) document.getElementById(`ev-${search.focus}`)?.scrollIntoView({ block: "center" });
  }, [search.focus]);

  const areaName = (id: string | null) => ref.areas.find((a) => a.id === id)?.name ?? "—";
  const typeName = (id: string | null) => loc(ref.riskCategories.find((c) => c.id === id)?.name) || "—";
  const statusText = (e: (typeof events)[number]) =>
    e.reviewed_at ? `${t("evReviewed")}: ${e.review_outcome ? t(`outcome_${e.review_outcome}` as TKey) : ""}` : t("evPending");
  // An event linked to a risk is reviewed on the risk, so whoever has the risk has the event.
  const owner = (e: (typeof events)[number]) => (e.risk_id ? { assigned_to: e.risks?.assigned_to ?? null, assigned_name: e.risks?.assigned_name ?? null } : { assigned_to: e.assigned_to, assigned_name: e.assigned_name });
  const rows = events.filter((e) => (!search.pending || !e.reviewed_at) && (!search.area || e.area_id === search.area) && (!search.type || e.category_id === search.type)
    && matchesAssigned(me.isStaff ? search.assigned : undefined, owner(e).assigned_to, me.id));
  const setFilter = (patch: Search) => navigate({ to: ".", search: (prev) => ({ ...prev, ...patch }), replace: true });

  function exportCsv() {
    const head = [t("occurredOn"), t("eventDesc"), t("lossAmount"), t("category"), t("eventL2"), t("eventL3"), t("area"), t("reporter"), t("linkedRisk"), t("status"), t("triageNote"), t("assignedTo")];
    const lines = rows.map((e) => [
      e.occurred_on, e.description, Number(e.loss_amount), typeName(e.category_id).replace("—", ""), codeName(eventTypePath(ref, e.event_type_id).l2), codeName(eventTypePath(ref, e.event_type_id).l3), areaName(e.area_id), e.reporter,
      e.risks?.code ? `R${e.risks.code}` : "", statusText(e), e.review_note ?? "", owner(e).assigned_name ?? "",
    ]);
    const csv = [head, ...lines].map((l) => l.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = "eventos.csv";
    a.click();
  }

  const cols = me.isStaff ? 10 : 9;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-3xl">{t("navEvents")}</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{t("eventsIntro")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" onClick={exportCsv}>{t("exportCsv")}</Button>
          <Button onClick={() => setShowForm(!showForm)}>{t("reportEvent")}</Button>
        </div>
      </div>
      {showForm && <ReportForm onDone={() => setShowForm(false)} />}
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={!!search.pending} onChange={(e) => setFilter({ pending: e.target.checked ? true : undefined })} />
          {t("pendingOnly")}
        </label>
        <select aria-label={t("area")} className="h-9 rounded border bg-card px-2" value={search.area ?? ""} onChange={(e) => setFilter({ area: e.target.value || undefined })}>
          <option value="">{t("area")}: {t("all")}</option>
          {ref.areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <select aria-label={t("eventType")} className="h-9 rounded border bg-card px-2" value={search.type ?? ""} onChange={(e) => setFilter({ type: e.target.value || undefined })}>
          <option value="">{t("eventType")}: {t("allTypes")}</option>
          {ref.riskCategories.map((c) => <option key={c.id} value={c.id}>{loc(c.name)}</option>)}
        </select>
        {me.isStaff && <AssignedFilter value={search.assigned} onChange={(v) => setFilter({ assigned: v })} me={me} />}
      </div>
      <div className="overflow-x-auto rounded border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-muted-foreground">
            <tr>
              {[t("occurredOn"), t("eventDesc"), t("lossAmount"), t("eventType"), t("area"), t("reporter"), t("linkedRisk"), t("status"), t("assignedTo")].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}
              {me.isStaff && <th className="px-3 py-2" />}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={cols} className="px-3 py-6 text-center text-muted-foreground">{t("none")}</td></tr>}
            {rows.map((e) => (
              <Fragment key={e.id}>
                <tr id={`ev-${e.id}`} data-testid="event-row" className={`border-t align-top ${e.id === search.focus ? "bg-warning/15" : "hover:bg-muted/50"}`}>
                  <td className="whitespace-nowrap px-3 py-2">{e.occurred_on}</td>
                  <td className="max-w-sm px-3 py-2">{e.description}</td>
                  <td className="whitespace-nowrap px-3 py-2">{money(Number(e.loss_amount))}</td>
                  <td className="px-3 py-2">{typeName(e.category_id)}{e.event_type_id && <span className="mt-1 block text-xs text-muted-foreground">{codeName(eventTypePath(ref, e.event_type_id).l3)}</span>}</td>
                  <td className="px-3 py-2">{areaName(e.area_id)}</td>
                  <td className="px-3 py-2">{e.reporter || "—"}</td>
                  <td className="px-3 py-2">
                    {e.risks ? <Link to="/riesgos/$riskId" params={{ riskId: e.risks.id }} title={e.risks.risk} className="font-medium text-primary underline-offset-4 hover:underline">R{e.risks.code}</Link> : "—"}
                  </td>
                  <td className="max-w-xs px-3 py-2">
                    {e.reviewed_at
                      ? <><span className="font-medium">{statusText(e)}</span><span className="mt-1 block text-xs text-muted-foreground">{e.review_note}</span></>
                      : <><span className="rounded bg-warning/25 px-2 py-0.5 text-xs font-medium">{t("evPending")}</span>{e.risk_id ? <span className="mt-1 block text-xs text-muted-foreground">{t("evInRisk")}{e.review_note ? ` · ${e.review_note}` : ""}</span> : e.review_note && <span className="mt-1 block text-xs text-muted-foreground">{e.review_note}</span>}</>}
                  </td>
                  <td className="px-3 py-2" data-testid="event-assignee">
                    {e.risk_id || e.reviewed_at ? (owner(e).assigned_name ?? "—") : <Assignment kind="event" id={e.id} item={e} me={me} />}
                  </td>
                  {me.isStaff && (
                    <td className="px-3 py-2 text-right">
                      {!e.reviewed_at && !e.risk_id && !takenByOther(e, me) && <Button size="sm" variant="outline" onClick={() => setReviewing(reviewing === e.id ? null : e.id)}>{t("review")}</Button>}
                    </td>
                  )}
                </tr>
                {me.isStaff && reviewing === e.id && !e.reviewed_at && !e.risk_id && !takenByOther(e, me) && (
                  <tr className="border-t bg-muted/40"><td colSpan={cols} className="px-3 py-3"><ReviewPanel eventId={e.id} categoryId={e.category_id} onDone={() => setReviewing(null)} /></td></tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** The main way to report: no risk needed, and members with no area can use it too. */
function ReportForm({ onDone }: { onDone: () => void }) {
  const { t, loc } = useI18n();
  const qc = useQueryClient();
  const { data: me } = useSuspenseQuery(meQuery);
  const { data: ref } = useSuspenseQuery(refQuery);
  const { data: risks } = useSuspenseQuery(risksQuery);
  const [f, setF] = useState({ description: "", loss: "", date: new Date().toISOString().slice(0, 10), category: "", etype: "", area: me.profile?.area_id ?? "", risk: "" });
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!f.description.trim()) { toast.error(t("eventDescRequired")); return; }
    setBusy(true);
    const { error } = await supabase.from("events").insert({
      reported_by: me.id, description: f.description.trim().slice(0, 2000), loss_amount: Number(f.loss) || 0, occurred_on: f.date,
      category_id: f.category || null, event_type_id: f.etype || null, area_id: f.area || null, risk_id: f.risk || null,
    });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success(t("eventReported"));
    await qc.invalidateQueries();
    onDone();
  }

  return (
    <Card>
      <CardContent className="pt-6">
        <form onSubmit={submit} className="grid gap-4 md:grid-cols-3">
          <div className="space-y-1.5 md:col-span-3"><Label htmlFor="rep-desc">{t("eventDesc")}</Label><Textarea id="rep-desc" rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></div>
          <div className="space-y-1.5"><Label htmlFor="rep-loss">{t("lossAmount")}</Label><Input id="rep-loss" inputMode="decimal" value={f.loss} onChange={(e) => setF({ ...f, loss: e.target.value.replace(/[^\d.]/g, "") })} /></div>
          <div className="space-y-1.5"><Label htmlFor="rep-date">{t("occurredOn")}</Label><Input id="rep-date" type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></div>
          <div className="space-y-1.5">
            <Label htmlFor="rep-type">{t("eventType")} {t("optional")}</Label>
            <select id="rep-type" className={sel} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value, etype: eventTypePath(ref, f.etype).categoryId === e.target.value ? f.etype : "" })}>
              <option value="">{t("choose")}</option>
              {ref.riskCategories.map((c) => <option key={c.id} value={c.id}>{loc(c.name)}</option>)}
            </select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rep-etype">{t("eventL3")} {t("optional")}</Label>
            <Level3Select id="rep-etype" ref={ref} categoryId={f.category} value={f.etype} onChange={(v) => setF({ ...f, etype: v, category: eventTypePath(ref, v).categoryId ?? f.category })} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="rep-area">{t("area")}</Label>
            <select id="rep-area" className={sel} value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })}>
              <option value="">—</option>
              {ref.areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
          <div className="space-y-1.5 md:col-span-2">
            <Label htmlFor="rep-risk">{t("relatedRisk")}</Label>
            <select id="rep-risk" className={sel} value={f.risk} onChange={(e) => setF({ ...f, risk: e.target.value })}>
              <option value="">{t("noRiskOption")}</option>
              {risks.map((r) => <option key={r.id} value={r.id}>R{r.code} · {r.risk}</option>)}
            </select>
          </div>
          <div className="flex gap-2 md:col-span-3">
            <Button type="submit" disabled={busy}>{t("reportEvent")}</Button>
            <Button type="button" variant="ghost" onClick={onDone}>{t("cancel")}</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

/** Risk's decision on an event that has no risk. Every choice goes through review_event; events are never updated directly. */
/** Level-3 event types, limited to the chosen level 1 when there is one. */
function Level3Select({ id, ref, categoryId, value, onChange }: { id: string; ref: RefData; categoryId: string | null; value: string; onChange: (v: string) => void }) {
  const { t } = useI18n();
  return (
    <select id={id} className={sel} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{t("choose")}</option>
      {ref.eventTypes.filter((x) => x.level === 3 && x.active && (!categoryId || eventTypePath(ref, x.id).categoryId === categoryId)).map((x) => <option key={x.id} value={x.id}>{codeName(x)}</option>)}
    </select>
  );
}

function ReviewPanel({ eventId, categoryId, onDone }: { eventId: string; categoryId: string | null; onDone: () => void }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const navigate = Route.useNavigate();
  const { data: risks } = useSuspenseQuery(risksQuery);
  const [note, setNote] = useState("");
  const { data: ref } = useSuspenseQuery(refQuery);
  const [riskId, setRiskId] = useState("");
  const [etype, setEtype] = useState("");
  const [busy, setBusy] = useState(false);

  async function decide(outcome: "kept" | "linked" | "new_risk") {
    if (!note.trim()) { toast.error(t("triageNoteRequired")); return; }
    if (outcome === "new_risk") {
      // The event is marked reviewed only after the new risk is saved (see riesgos.nuevo).
      navigate({ to: "/riesgos/nuevo", search: { event: eventId, note: note.trim().slice(0, 500), ...(etype ? { etype } : {}) } });
      return;
    }
    if (outcome === "linked" && !riskId) { toast.error(t("reviewPickRisk")); return; }
    setBusy(true);
    const { error } = await supabase.rpc("review_event", {
      p_event: eventId, p_outcome: outcome, p_note: note.trim().slice(0, 1000), ...(outcome === "linked" ? { p_risk: riskId } : {}), ...(etype ? { p_event_type: etype } : {}),
    });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success(outcome === "linked" ? t("reviewLinked") : t("saved"));
    await qc.invalidateQueries();
    onDone();
  }

  return (
    <div className="space-y-3">
      <div className="space-y-1.5"><Label htmlFor="review-note">{t("triageNote")}</Label><Textarea id="review-note" rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></div>
      <div className="max-w-md space-y-1.5"><Label htmlFor="review-etype">{t("eventL3")} {t("optional")}</Label><Level3Select id="review-etype" ref={ref} categoryId={categoryId} value={etype} onChange={setEtype} /></div>
      <div className="grid gap-2 md:grid-cols-[auto_minmax(0,1fr)_auto_auto] md:items-center">
        <Button disabled={busy} onClick={() => decide("kept")}>{t("reviewKeep")}</Button>
        <select aria-label={t("linkedRisk")} className={sel} value={riskId} onChange={(e) => setRiskId(e.target.value)}>
          <option value="">{t("choose")}…</option>
          {risks.map((r) => <option key={r.id} value={r.id}>R{r.code} · {r.risk}</option>)}
        </select>
        <Button disabled={busy} variant="outline" onClick={() => decide("linked")}>{t("reviewLink")}</Button>
        <Button disabled={busy} variant="outline" onClick={() => decide("new_risk")}>{t("reviewNew")}</Button>
      </div>
    </div>
  );
}
