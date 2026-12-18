import { createFileRoute, Link, type ErrorComponentProps } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Fragment, useState } from "react";
import { Button } from "@/components/ui/button";
import { PlanBadges, PlanDetail, canUpdatePlan, planStatusKey } from "@/components/plans/PlanParts";
import { useI18n } from "@/lib/i18n";
import { PLAN_STATUSES, isOverdue, sortPlans } from "@/lib/plans";
import { meQuery, plansQuery, refQuery } from "@/lib/queries";

/** The list's filters. `risk` is set by an alert: it shows one risk's plans. */
type Search = { status?: string | undefined; overdue?: boolean | undefined; area?: string | undefined; responsible?: string | undefined; risk?: string | undefined };
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const sel = "h-9 rounded border bg-card px-2";

export const Route = createFileRoute("/_authenticated/planes")({
  head: () => ({ meta: [{ title: "Planes de acción — Riesgo Operacional" }, { name: "description", content: "Planes de acción de los riesgos, con responsable, fecha límite y estado." }, { property: "og:title", content: "Planes de acción" }, { property: "og:description", content: "Planes de acción de los riesgos, con responsable, fecha límite y estado." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  validateSearch: (s: Record<string, unknown>): Search => ({
    status: str(s["status"]), overdue: s["overdue"] === true || s["overdue"] === "true" ? true : undefined,
    area: str(s["area"]), responsible: str(s["responsible"]), risk: str(s["risk"]),
  }),
  loader: ({ context }) => Promise.all([context.queryClient.ensureQueryData(plansQuery), context.queryClient.ensureQueryData(refQuery)]),
  errorComponent: ({ error }: ErrorComponentProps) => <p className="text-destructive">{error instanceof Error ? error.message : "Error"}</p>,
  notFoundComponent: () => <p>404</p>,
  component: Plans,
});

function Plans() {
  const { t } = useI18n();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: me } = useSuspenseQuery(meQuery);
  const { data: ref } = useSuspenseQuery(refQuery);
  const { data: plans } = useSuspenseQuery(plansQuery);
  const [open, setOpen] = useState<string | null>(null);

  const areaName = (id: string | null | undefined) => ref.areas.find((a) => a.id === id)?.name ?? "—";
  const people = [...new Map(plans.map((p) => [p.responsible_id, p.responsible_name ?? "—"])).entries()];
  const rows = sortPlans(plans.filter((p) =>
    (!search.status || p.status === search.status) && (!search.overdue || isOverdue(p)) && (!search.area || p.risks?.area_id === search.area)
    && (!search.responsible || p.responsible_id === search.responsible) && (!search.risk || p.risk_id === search.risk)));
  const setFilter = (patch: Search) => navigate({ to: ".", search: (prev) => ({ ...prev, ...patch }), replace: true });

  function exportCsv() {
    const head = [t("risk"), t("area"), t("planDesc"), t("planControl"), t("responsible"), t("dueDate"), t("status"), t("overdue")];
    const lines = rows.map((p) => [
      p.risks?.code ? `R${p.risks.code}` : "", areaName(p.risks?.area_id), p.description, p.control_text ?? t("newControl"),
      p.responsible_name ?? "", p.due_date, t(planStatusKey(p.status)), isOverdue(p) ? t("overdue") : "",
    ]);
    const csv = [head, ...lines].map((l) => l.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = "planes-de-accion.csv";
    a.click();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-3xl">{t("navPlans")}</h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{t("plansIntro")}</p>
        </div>
        <Button variant="outline" onClick={exportCsv}>{t("exportCsv")}</Button>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={!!search.overdue} onChange={(e) => setFilter({ overdue: e.target.checked ? true : undefined })} />
          {t("overdueOnly")}
        </label>
        <select aria-label={t("status")} className={sel} value={search.status ?? ""} onChange={(e) => setFilter({ status: e.target.value || undefined })}>
          <option value="">{t("status")}: {t("everyone")}</option>
          {PLAN_STATUSES.map((s) => <option key={s} value={s}>{t(planStatusKey(s))}</option>)}
        </select>
        <select aria-label={t("area")} className={sel} value={search.area ?? ""} onChange={(e) => setFilter({ area: e.target.value || undefined })}>
          <option value="">{t("area")}: {t("all")}</option>
          {ref.areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <select aria-label={t("responsible")} className={sel} value={search.responsible ?? ""} onChange={(e) => setFilter({ responsible: e.target.value || undefined })}>
          <option value="">{t("responsible")}: {t("everyone")}</option>
          {people.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
        {search.risk && <Button size="sm" variant="ghost" onClick={() => setFilter({ risk: undefined })}>{t("showAllPlans")}</Button>}
      </div>
      <div className="overflow-x-auto rounded border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-muted-foreground">
            <tr>
              {[t("risk"), t("area"), t("planDesc"), t("responsible"), t("dueDate"), t("status")].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">{t("none")}</td></tr>}
            {rows.map((p) => (
              <Fragment key={p.id}>
                <tr data-testid="plan-row" className="border-t align-top hover:bg-muted/50">
                  <td className="whitespace-nowrap px-3 py-2">
                    {p.risks ? <Link to="/riesgos/$riskId" params={{ riskId: p.risks.id }} title={p.risks.risk} className="font-medium text-primary underline-offset-4 hover:underline">R{p.risks.code}</Link> : "—"}
                  </td>
                  <td className="px-3 py-2">{areaName(p.risks?.area_id)}</td>
                  <td className="max-w-sm px-3 py-2">{p.description}<span className="mt-1 block text-xs text-muted-foreground">{t("planControl")}: {p.control_text ?? t("newControl")}</span></td>
                  <td className="px-3 py-2">{p.responsible_name ?? "—"}</td>
                  <td className="whitespace-nowrap px-3 py-2">{p.due_date}</td>
                  <td className="px-3 py-2"><PlanBadges plan={p} /></td>
                  <td className="px-3 py-2 text-right">
                    <Button size="sm" variant="outline" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>{canUpdatePlan(p, me) ? t("update") : t("planLog")}</Button>
                  </td>
                </tr>
                {open === p.id && <tr className="border-t bg-muted/40"><td colSpan={7} className="px-3 py-3"><PlanDetail plan={p} me={me} /></td></tr>}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
