import { createFileRoute, Link } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { notificationsQuery } from "@/lib/queries";

export const Route = createFileRoute("/_authenticated/alertas")({
  head: () => ({ meta: [{ title: "Alertas — Riesgo Operacional" }, { name: "description", content: "Eventos y cambios en tus riesgos." }, { property: "og:title", content: "Alertas" }, { property: "og:description", content: "Eventos y cambios en tus riesgos." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(notificationsQuery),
  component: Alerts,
});

function Alerts() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { data } = useSuspenseQuery(notificationsQuery);
  async function markRead(id: string) {
    await supabase.from("notifications").update({ read: true }).eq("id", id);
    qc.invalidateQueries({ queryKey: notificationsQuery.queryKey });
  }
  return (
    <div className="space-y-4">
      <h1 className="text-3xl">{t("navAlerts")}</h1>
      {data.length === 0 && <p className="text-muted-foreground">{t("none")}</p>}
      <ul className="divide-y rounded border bg-card">
        {data.map((n) => (
          <li key={n.id} className={`grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4 ${n.read ? "opacity-60" : ""}`}>
            <div className="min-w-0">
              <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{n.kind === "event" ? t("alertEvent") : n.kind === "action_plan" ? t("alertPlan") : n.kind === "submitted" ? t("alertSubmitted") : n.kind === "assigned" ? t("alertAssigned") : t("alertChange")} · {new Date(n.created_at).toLocaleString()}{n.taken_by_name ? ` · ${t("takenBy")} ${n.taken_by_name}` : ""}</p>
              <p className="truncate">{n.message}</p>
            </div>
            <div className="flex shrink-0 gap-2">
              {/* A plan's responsible person may not see the risk, so plan alerts open the plans list. */}
              {n.risk_id && n.kind === "action_plan" && <Button asChild size="sm" variant="outline"><Link to="/planes" search={{ risk: n.risk_id }}>{t("open")}</Link></Button>}
              {n.risk_id && n.kind !== "action_plan" && <Button asChild size="sm" variant="outline"><Link to="/riesgos/$riskId" params={{ riskId: n.risk_id }}>{t("open")}</Link></Button>}
              {!n.risk_id && n.event_id && <Button asChild size="sm" variant="outline"><Link to="/eventos" search={{ focus: n.event_id }}>{t("open")}</Link></Button>}
              {!n.read && <Button size="sm" variant="ghost" onClick={() => markRead(n.id)}>{t("markRead")}</Button>}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
