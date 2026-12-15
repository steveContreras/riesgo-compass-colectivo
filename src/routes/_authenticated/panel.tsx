import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { HeatMap, type HeatView } from "@/components/risk/HeatMap";
import { LevelBadge } from "@/components/risk/LevelBadge";
import { useI18n } from "@/lib/i18n";
import { asImpacts, meQuery, refQuery, risksQuery } from "@/lib/queries";
import { clampCell, scoreRisk, type Level } from "@/lib/scoring";

export const Route = createFileRoute("/_authenticated/panel")({
  head: () => ({ meta: [{ title: "Panel — Riesgo Operacional" }, { name: "description", content: "Resumen de riesgos y mapa de calor." }, { property: "og:title", content: "Panel — Riesgo Operacional" }, { property: "og:description", content: "Resumen de riesgos y mapa de calor." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  loader: ({ context }) => Promise.all([context.queryClient.ensureQueryData(risksQuery), context.queryClient.ensureQueryData(refQuery)]),
  component: Panel,
});

const LEVELS: Level[] = ["critico", "alto", "medio", "bajo"];

function Panel() {
  const { t } = useI18n();
  const { data: risks } = useSuspenseQuery(risksQuery);
  const { data: ref } = useSuspenseQuery(refQuery);
  const { data: me } = useSuspenseQuery(meQuery);
  const [mode, setMode] = useState<"inherent" | "residual">("inherent");
  const [view, setView] = useState<HeatView>("count");
  const [areaId, setAreaId] = useState<string>("");

  const visible = risks.filter((r) => !areaId || r.area_id === areaId);
  const scored = visible.map((r) => ({ r, s: scoreRisk({ probability: r.probability, impacts: asImpacts(r.impacts), controls: r.controls }, ref.impacts) }));
  const count = (k: "inherentLevel" | "residualLevel", l: Level) => scored.filter((x) => x.s[k] === l).length;
  const items = scored.map(({ r, s }) => ({
    id: r.id, code: r.code, title: r.risk, controls: r.controls,
    prob: clampCell(mode === "inherent" ? r.probability : s.residualProbability), imp: clampCell(s.impact),
  }));

  if (!me.isAdmin && !me.profile?.area_id) return <p className="rounded border bg-card p-6">{t("noArea")}</p>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl">{t("navPanel")}</h1>
        {me.isAdmin && (
          <select aria-label={t("area")} className="h-9 rounded border bg-card px-2 text-sm" value={areaId} onChange={(e) => setAreaId(e.target.value)}>
            <option value="">{t("all")}</option>
            {ref.areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label={t("totalRisks")} value={visible.length} />
        <Stat label={t("submitted")} value={visible.filter((r) => r.status === "enviado").length} />
        <Stat label={t("status_validado")} value={visible.filter((r) => r.status === "validado").length} />
        <Stat label={t("needsReview")} value={visible.filter((r) => r.needs_review).length} />
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <Card>
          <CardHeader><CardTitle className="text-lg">{t("inherent")} → {t("residual")}</CardTitle></CardHeader>
          <CardContent>
            <table className="w-full text-sm">
              <thead><tr className="text-left text-muted-foreground"><th className="py-1 font-normal" /><th className="font-normal">{t("inherent")}</th><th className="font-normal">{t("residual")}</th></tr></thead>
              <tbody>{LEVELS.map((l) => <tr key={l} className="border-t"><td className="py-2"><LevelBadge level={l} /></td><td className="text-lg font-semibold">{count("inherentLevel", l)}</td><td className="text-lg font-semibold">{count("residualLevel", l)}</td></tr>)}</tbody>
            </table>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle className="text-lg">{t("heatMap")}</CardTitle>
            <div className="flex flex-wrap justify-end gap-2">
            <div className="flex gap-1">
              <Button size="sm" variant={view === "count" ? "default" : "outline"} onClick={() => setView("count")}>{t("viewCount")}</Button>
              <Button size="sm" variant={view === "codes" ? "default" : "outline"} onClick={() => setView("codes")}>{t("viewCodes")}</Button>
            </div>
            <div className="flex gap-1">
              <Button size="sm" variant={mode === "inherent" ? "default" : "outline"} onClick={() => setMode("inherent")}>{t("inherent")}</Button>
              <Button size="sm" variant={mode === "residual" ? "default" : "outline"} onClick={() => setMode("residual")}>{t("residual")}</Button>
            </div>
            </div>
          </CardHeader>
          <CardContent><HeatMap items={items} view={view} /></CardContent>
        </Card>
      </div>
      {me.isAdmin && (
        <Card>
          <CardHeader><CardTitle className="text-lg">{t("byArea")}</CardTitle></CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-muted-foreground"><th className="py-2 font-normal">{t("area")}</th><th className="font-normal">{t("totalRisks")}</th><th className="font-normal">{t("status_borrador")}</th><th className="font-normal">{t("submitted")}</th><th className="font-normal">{t("status_validado")}</th><th className="font-normal">{t("level_critico")} ({t("residual")})</th></tr></thead>
              <tbody>
                {ref.areas.map((a) => {
                  const rs = scored.filter((x) => x.r.area_id === a.id);
                  return (
                    <tr key={a.id} className="border-t">
                      <td className="py-2 font-medium">{a.name}</td><td>{rs.length}</td>
                      <td>{rs.filter((x) => x.r.status === "borrador").length}</td><td>{rs.filter((x) => x.r.status === "enviado").length}</td>
                      <td>{rs.filter((x) => x.r.status === "validado").length}</td><td>{rs.filter((x) => x.s.residualLevel === "critico").length}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </CardContent>
        </Card>
      )}
      <p className="text-xs text-muted-foreground">{t("methodologyNote")}</p>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return <Card><CardContent className="pt-6"><p className="text-sm text-muted-foreground">{label}</p><p className="font-display text-4xl">{value}</p></CardContent></Card>;
}
