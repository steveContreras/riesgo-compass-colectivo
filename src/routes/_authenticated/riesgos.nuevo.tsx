import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { RiskForm, type RiskPrefill } from "@/components/risk/RiskForm";
import { useI18n } from "@/lib/i18n";
import { eventQuery, meQuery, refQuery, riskQuery } from "@/lib/queries";

/**
 * `from` + `ev` + `note`: a new risk born from an event reported on another risk (event triage).
 * `event` + `note`: a new risk born from an event reported without a risk (events register).
 */
type Search = { from?: string | undefined; ev?: string | undefined; note?: string | undefined; event?: string | undefined; etype?: string | undefined };
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);

export const Route = createFileRoute("/_authenticated/riesgos/nuevo")({
  head: () => ({ meta: [{ title: "Nuevo riesgo — Riesgo Operacional" }, { name: "description", content: "Registrar un riesgo operacional." }, { property: "og:title", content: "Nuevo riesgo" }, { property: "og:description", content: "Registrar un riesgo operacional." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  validateSearch: (s: Record<string, unknown>): Search => ({ from: str(s["from"]), ev: str(s["ev"]), note: str(s["note"]), event: str(s["event"]), etype: str(s["etype"]) }),
  loaderDeps: ({ search }) => ({ from: search.from, event: search.event }),
  loader: async ({ context, deps }) => {
    await Promise.all([
      context.queryClient.ensureQueryData(refQuery),
      deps.from ? context.queryClient.ensureQueryData(riskQuery(deps.from)) : null,
      deps.event ? context.queryClient.ensureQueryData(eventQuery(deps.event)) : null,
    ]);
  },
  component: NewRisk,
});

function NewRisk() {
  const { t } = useI18n();
  const search = Route.useSearch();
  const { data: me } = useSuspenseQuery(meQuery);
  const { data: ref } = useSuspenseQuery(refQuery);
  if (!me.isStaff && !me.profile?.area_id) return <p className="rounded border bg-card p-6">{t("noArea")}</p>;
  return (
    <div className="space-y-6">
      <h1 className="text-3xl">{t("navNew")}</h1>
      {search.event && me.isStaff ? <FromReportedEvent eventId={search.event} note={search.note ?? ""} etype={search.etype ?? ""} />
        : search.from && me.isStaff ? <FromEvent search={search} /> : <RiskForm risk={null} me={me} ref={ref} />}
    </div>
  );
}

function FromEvent({ search }: { search: Search }) {
  const { t } = useI18n();
  const { data: me } = useSuspenseQuery(meQuery);
  const { data: ref } = useSuspenseQuery(refQuery);
  const { data: origin } = useSuspenseQuery(riskQuery(search.from ?? ""));
  if (!origin) return <RiskForm risk={null} me={me} ref={ref} />;
  const event = origin.events.find((e) => e.id === search.ev);
  const prefill: RiskPrefill = {
    area_id: origin.area_id, process_ids: origin.process_ids,
    category_id: event?.category_id ?? origin.category_id, event_type_id: event?.event_type_id ?? null, risk: event?.description ?? "",
  };
  // Closing the origin's alert waits for the new risk to exist; its history then names the new risk's code.
  async function onCreated(created: { id: string; code: number | null }) {
    const code = created.code ? ` (R${created.code})` : "";
    const { error } = await supabase.from("risks").update({
      needs_review: false, change_reason: (t("triageNewPrefix") + (search.note ?? "") + code).slice(0, 1000),
    }).eq("id", origin!.id);
    if (error) throw error;
  }
  return (
    <>
      <p className="rounded border bg-muted p-3 text-sm">{t("triageNew")}: R{origin.code} {origin.risk}</p>
      <RiskForm risk={null} me={me} ref={ref} prefill={prefill} onCreated={onCreated} />
    </>
  );
}

/** An event reported without a risk becomes a risk; the event stays pending unless the new risk is saved. */
function FromReportedEvent({ eventId, note, etype }: { eventId: string; note: string; etype: string }) {
  const { t } = useI18n();
  const { data: me } = useSuspenseQuery(meQuery);
  const { data: ref } = useSuspenseQuery(refQuery);
  const { data: event } = useSuspenseQuery(eventQuery(eventId));
  if (!event || event.reviewed_at || event.risk_id) return <RiskForm risk={null} me={me} ref={ref} />;
  const prefill: RiskPrefill = { risk: event.description, category_id: event.category_id, event_type_id: etype || event.event_type_id, ...(event.area_id ? { area_id: event.area_id } : {}) };
  async function onCreated(created: { id: string; code: number | null }) {
    const { error } = await supabase.rpc("review_event", {
      p_event: eventId, p_outcome: "new_risk", p_note: note.trim() || t("fromEventNote"), p_risk: created.id, ...(etype ? { p_event_type: etype } : {}),
    });
    if (error) throw error;
  }
  return (
    <>
      <p className="rounded border bg-muted p-3 text-sm">{t("fromEvent")}: {event.description}</p>
      <RiskForm risk={null} me={me} ref={ref} prefill={prefill} onCreated={onCreated} />
    </>
  );
}
