import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { HeatMap, type HeatView } from "@/components/risk/HeatMap";
import { LevelBadge } from "@/components/risk/LevelBadge";
import { useI18n } from "@/lib/i18n";
import { eventsQuery, meQuery, plansQuery, refQuery, risksQuery } from "@/lib/queries";
import { isOverdue } from "@/lib/plans";
import { areaUnit } from "@/lib/catalogs";
import { companyScale, scoreOf, unitCompany } from "@/lib/method";
import { controlStrength, levelDef, type LevelKey } from "@/lib/scoring";

export const Route = createFileRoute("/_authenticated/panel")({
  head: () => ({ meta: [{ title: "Panel — Riesgo Operacional" }, { name: "description", content: "Resumen de riesgos y mapa de calor." }, { property: "og:title", content: "Panel — Riesgo Operacional" }, { property: "og:description", content: "Resumen de riesgos y mapa de calor." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  loader: ({ context }) => Promise.all([context.queryClient.ensureQueryData(risksQuery), context.queryClient.ensureQueryData(refQuery), context.queryClient.ensureQueryData(plansQuery)]),
  component: Panel,
});

const LEVELS: LevelKey[] = ["critico", "alto", "bajo", "inferior"];

function Panel() {
  const { t, loc } = useI18n();
  const { data: risks } = useSuspenseQuery(risksQuery);
  const { data: ref } = useSuspenseQuery(refQuery);
  const { data: me } = useSuspenseQuery(meQuery);
  const { data: plans } = useSuspenseQuery(plansQuery);
  const [mode, setMode] = useState<"inherent" | "residual">("inherent");
  const [view, setView] = useState<HeatView>("count");
  const [areaId, setAreaId] = useState<string>("");
  const [unitId, setUnitId] = useState<string>("");
  const [companyId, setCompanyId] = useState<string>("");
  const [allAreas, setAllAreas] = useState(false);
  // Work waiting for Risk: submitted risks, risks to reassess, and reported events with no risk yet.
  const { data: events } = useQuery({ ...eventsQuery, enabled: me.isStaff });
  const pendingRisks = risks.filter((r) => r.status === "enviado" || r.needs_review);
  const pendingEvents = (events ?? []).filter((e) => !e.reviewed_at && !e.risk_id);
  const queue = (pick: (assignedTo: string | null) => boolean) => ({ risks: pendingRisks.filter((r) => pick(r.assigned_to)).length, events: pendingEvents.filter((e) => pick(e.assigned_to)).length });
  const unassigned = queue((a) => !a);
  const mine = queue((a) => a === me.id);

  const inCompany = (unit: string | null | undefined) => !companyId || unitCompany(ref, unit)?.id === companyId;
  const overduePlans = plans.filter((p) => isOverdue(p) && (!areaId || p.risks?.area_id === areaId) && (!unitId || areaUnit(ref, p.risks?.area_id) === unitId) && inCompany(areaUnit(ref, p.risks?.area_id))).length;
  const visible = risks.filter((r) => (!areaId || r.area_id === areaId) && (!unitId || r.management_unit_id === unitId) && inCompany(r.management_unit_id));
  // Each risk is scored with its own company's scale set. The grid shows the chosen company's colours;
  // with all companies it adds the counts by cell on the default company's grid.
  const scored = visible.map((r) => ({ r, ...scoreOf(ref, r) }));
  const gridScale = companyScale(ref, companyId || null);
  const count = (k: "inherentLevel" | "residualLevel", l: LevelKey) => scored.filter((x) => x.s[k] === l).length;
  const items = scored.map(({ r, s, scale }) => ({
    id: r.id, code: r.code, title: r.risk,
    controls: r.controls.filter((c) => c.active).map((c) => ({ code: c.code, name: c.name, strength: controlStrength(c, scale).strength })),
    prob: mode === "inherent" ? s.probabilityLevel : s.residualProbabilityLevel, sev: mode === "inherent" ? s.severityLevel : s.residualSeverityLevel,
  }));

  // "Avance por departamento": only departments with risks, most risks first, unless "Mostrar todos" is on. It follows the
  // company and management unit filters; risks imported without a department are counted in a row of their own.
  const noDept = scored.filter((x) => !x.r.area_id);
  const byArea = [
    ...ref.areas.filter((a) => (!unitId || a.management_unit_id === unitId) && inCompany(a.management_unit_id) && (!areaId || a.id === areaId))
      .map((a) => ({ id: a.id, name: a.name, rs: scored.filter((x) => x.r.area_id === a.id) })),
    ...(noDept.length > 0 ? [{ id: "none", name: t("noDepartment"), rs: noDept }] : []),
  ].filter((x) => allAreas || x.rs.length > 0).sort((a, b) => b.rs.length - a.rs.length || a.name.localeCompare(b.name));

  if (!me.isStaff && !me.profile?.area_id) return <p className="rounded border bg-card p-6">{t("noArea")}</p>;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="text-3xl">{t("navPanel")}</h1>
        {me.isStaff && (
          <div className="flex flex-wrap gap-2">
            <select aria-label={t("company")} className="h-9 max-w-56 rounded border bg-card px-2 text-sm" value={companyId} onChange={(e) => { setCompanyId(e.target.value); setUnitId(""); setAreaId(""); }}>
              <option value="">{t("allCompanies")}</option>
              {ref.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select aria-label={t("unit")} className="h-9 max-w-56 rounded border bg-card px-2 text-sm" value={unitId} onChange={(e) => { setUnitId(e.target.value); setAreaId(""); }}>
              <option value="">{t("unit")}: {t("all")}</option>
              {ref.units.filter((u) => inCompany(u.id)).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
            </select>
            <select aria-label={t("area")} className="h-9 max-w-56 rounded border bg-card px-2 text-sm" value={areaId} onChange={(e) => setAreaId(e.target.value)}>
              <option value="">{t("area")}: {t("allTypes")}</option>
              {ref.areas.filter((a) => (!unitId || a.management_unit_id === unitId) && inCompany(a.management_unit_id)).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </div>
        )}
      </div>
      <div className={me.isStaff ? "grid gap-4 sm:grid-cols-2 lg:grid-cols-5" : "grid gap-4 sm:grid-cols-2 lg:grid-cols-4"}>
        <Stat label={t("totalRisks")} value={visible.length} />
        <Stat label={t("submitted")} value={visible.filter((r) => r.status === "enviado").length} />
        <Stat label={t("status_validado")} value={visible.filter((r) => r.status === "validado").length} />
        <Stat label={t("needsReview")} value={visible.filter((r) => r.needs_review).length} />
        {me.isStaff && <Link to="/planes" search={{ overdue: true }} data-testid="overdue-plans" className="block rounded-xl hover:ring-2 hover:ring-ring"><Stat label={t("overduePlans")} value={overduePlans} /></Link>}
      </div>
      {me.isStaff && (
        <div className="grid gap-4 sm:grid-cols-2">
          {([["none", t("pendingUnassigned"), unassigned], ["mine", t("pendingMine"), mine]] as const).map(([key, label, q]) => (
            <Card key={key} data-testid={`queue-${key}`}>
              <CardContent className="flex flex-wrap items-end justify-between gap-3 pt-6">
                <div><p className="text-sm text-muted-foreground">{label}</p><p className="font-display text-4xl">{q.risks + q.events}</p></div>
                <div className="flex flex-wrap gap-2">
                  <Button asChild size="sm" variant="outline"><Link to="/riesgos" search={{ assigned: key, pending: true }}>{t("navRisks")}: {q.risks}</Link></Button>
                  <Button asChild size="sm" variant="outline"><Link to="/eventos" search={{ assigned: key, pending: true }}>{t("navEvents")}: {q.events}</Link></Button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <Card>
          <CardHeader><CardTitle className="text-lg">{t("inherent")} → {t("residual")}</CardTitle></CardHeader>
          <CardContent>
            <table className="w-full text-sm">
              <thead><tr className="text-left text-muted-foreground"><th className="py-1 font-normal" /><th className="font-normal">{t("inherent")}</th><th className="font-normal">{t("residual")}</th></tr></thead>
              <tbody>{LEVELS.map((l) => <tr key={l} className="border-t" data-testid={`level-row-${l}`}><td className="py-2"><LevelBadge scale={gridScale} level={l} /></td><td className="text-lg font-semibold">{count("inherentLevel", l)}</td><td className="text-lg font-semibold">{count("residualLevel", l)}</td></tr>)}</tbody>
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
          <CardContent><HeatMap items={items} scale={gridScale} view={view} /></CardContent>
        </Card>
      </div>
      {me.isStaff && (
        <Card>
          <CardHeader className="flex-row flex-wrap items-center justify-between gap-3 space-y-0">
            <CardTitle className="text-lg">{t("byArea")}</CardTitle>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={allAreas} onChange={(e) => setAllAreas(e.target.checked)} />{t("showAllDepts")}</label>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="by-area">
              <thead><tr className="text-left text-muted-foreground"><th className="py-2 font-normal">{t("area")}</th><th className="font-normal">{t("totalRisks")}</th><th className="font-normal">{t("status_borrador")}</th><th className="font-normal">{t("submitted")}</th><th className="font-normal">{t("status_validado")}</th><th className="font-normal">{loc(levelDef(gridScale, "critico").name)} ({t("residual")})</th></tr></thead>
              <tbody>
                {byArea.length === 0 && <tr><td colSpan={6} className="py-4 text-center text-muted-foreground">{t("none")}</td></tr>}
                {byArea.map(({ id, name, rs }) => {
                  return (
                    <tr key={id} className="border-t" data-testid="by-area-row">
                      <td className="py-2 font-medium">{name}</td><td>{rs.length}</td>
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
      <p className="text-xs text-muted-foreground">{t("methodNote")}</p>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return <Card><CardContent className="pt-6"><p className="text-sm text-muted-foreground">{label}</p><p className="font-display text-4xl">{value}</p></CardContent></Card>;
}
