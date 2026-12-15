import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { LevelBadge } from "@/components/risk/LevelBadge";
import { useI18n } from "@/lib/i18n";
import { archivedRisksQuery, asImpacts, meQuery, refQuery, risksQuery } from "@/lib/queries";
import { scoreRisk } from "@/lib/scoring";

export const Route = createFileRoute("/_authenticated/riesgos/")({
  head: () => ({ meta: [{ title: "Matriz de riesgos — Riesgo Operacional" }, { name: "description", content: "Matriz de riesgos por área y proceso." }, { property: "og:title", content: "Matriz de riesgos" }, { property: "og:description", content: "Matriz de riesgos por área y proceso." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  loader: ({ context }) => Promise.all([context.queryClient.ensureQueryData(risksQuery), context.queryClient.ensureQueryData(refQuery)]),
  component: Matrix,
});

function Matrix() {
  const { t, loc } = useI18n();
  const { data: risks } = useSuspenseQuery(risksQuery);
  const { data: ref } = useSuspenseQuery(refQuery);
  const { data: me } = useSuspenseQuery(meQuery);
  const [areaId, setAreaId] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const { data: archived } = useQuery({ ...archivedRisksQuery, enabled: showArchived });
  const name = (list: Array<{ id: string; name: string }>, id: string | null) => list.find((x) => x.id === id)?.name ?? "—";
  const rows = [...risks, ...(showArchived ? (archived ?? []) : [])].filter((r) => !areaId || r.area_id === areaId).map((r) => ({
    r, s: scoreRisk({ probability: r.probability, impacts: asImpacts(r.impacts), controls: r.controls }, ref.impacts),
  }));

  function exportCsv() {
    const head = [t("area"), t("process"), t("category"), t("activity"), t("risk"), t("cause"), t("consequence"), t("probability"), t("impact"), t("inherent"), t("controls"), t("residual"), t("status")];
    const lines = rows.map(({ r, s }) => [
      name(ref.areas, r.area_id), name(ref.processes, r.process_id), loc(ref.riskCategories.find((c) => c.id === r.category_id)?.name),
      r.activity, r.risk, r.cause, r.consequence, r.probability, s.impact.toFixed(2), `${s.inherent.toFixed(1)} ${t(`level_${s.inherentLevel}`)}`,
      r.controls.length, `${s.residual.toFixed(1)} ${t(`level_${s.residualLevel}`)}`, t(`status_${r.status}`),
    ]);
    const csv = [head, ...lines].map((l) => l.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = "matriz-riesgos.csv";
    a.click();
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-3xl">{t("navRisks")}</h1>
        <div className="flex flex-wrap items-center gap-2">
          {me.isAdmin && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
              {t("showArchived")}
            </label>
          )}
          {me.isAdmin && (
            <select aria-label={t("area")} className="h-9 rounded border bg-card px-2 text-sm" value={areaId} onChange={(e) => setAreaId(e.target.value)}>
              <option value="">{t("all")}</option>
              {ref.areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          )}
          <Button variant="outline" onClick={exportCsv}>{t("exportCsv")}</Button>
          <Button asChild><Link to="/riesgos/nuevo">{t("navNew")}</Link></Button>
        </div>
      </div>
      <div className="overflow-x-auto rounded border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-muted-foreground">
            <tr>{[t("area"), t("process"), t("risk"), t("cause"), t("inherent"), t("controls"), t("residual"), t("status")].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}</tr>
          </thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={8} className="px-3 py-6 text-center text-muted-foreground">{t("none")}</td></tr>}
            {rows.map(({ r, s }) => (
              <tr key={r.id} className="border-t align-top hover:bg-muted/50">
                <td className="px-3 py-2">{name(ref.areas, r.area_id)}</td>
                <td className="px-3 py-2">{name(ref.processes, r.process_id)}</td>
                <td className="max-w-xs px-3 py-2">
                  <Link to="/riesgos/$riskId" params={{ riskId: r.id }} className="font-medium text-primary underline-offset-4 hover:underline">{r.risk || "—"}</Link>
                  {r.needs_review && <span className="mt-1 block text-xs text-destructive">⚠ {t("needsReview")}</span>}
                </td>
                <td className="max-w-xs px-3 py-2 text-muted-foreground">{r.cause}</td>
                <td className="px-3 py-2"><LevelBadge level={s.inherentLevel} score={s.inherent} /></td>
                <td className="px-3 py-2">{r.controls.length}</td>
                <td className="px-3 py-2"><LevelBadge level={s.residualLevel} score={s.residual} /></td>
                <td className="px-3 py-2">{t(`status_${r.status}`)}{r.archived_at && <span className="mt-1 block text-xs text-muted-foreground">{t("archived")}</span>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
