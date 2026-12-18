import { createFileRoute, Link, redirect, type ErrorComponentProps } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { Fragment, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ControlDialog, emptyDraft, toDraft } from "@/components/controls/ControlEditor";
import { useI18n } from "@/lib/i18n";
import { controlsQuery, meQuery, refQuery, risksQuery, type CatalogControl } from "@/lib/queries";
import { normName } from "@/lib/catalogs";
import { unitCompany, unitScale } from "@/lib/method";
import { controlCoverage, hasSavedCoverage } from "@/lib/scoring";
import { scoreOf } from "@/lib/method";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

/** The catalog's filters, kept in the URL. Strength limits are percentages. */
type Search = { company?: string | undefined; unit?: string | undefined; active?: string | undefined; min?: number | undefined; max?: number | undefined; q?: string | undefined; saved?: boolean | undefined };
const str = (v: unknown) => (typeof v === "string" && v ? v : undefined);
const num = (v: unknown) => (v === "" || v == null || !Number.isFinite(Number(v)) ? undefined : Number(v));
const sel = "h-9 max-w-48 rounded border bg-card px-2 text-sm";

export const Route = createFileRoute("/_authenticated/controles")({
  head: () => ({ meta: [{ title: "Controles — Riesgo Operacional" }, { name: "description", content: "Catálogo de controles, su calificación y los riesgos que los usan." }, { property: "og:title", content: "Controles" }, { property: "og:description", content: "Catálogo de controles, su calificación y los riesgos que los usan." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  validateSearch: (s: Record<string, unknown>): Search => ({ company: str(s["company"]), unit: str(s["unit"]), active: str(s["active"]), min: num(s["min"]), max: num(s["max"]), q: str(s["q"]), saved: s["saved"] === true || s["saved"] === "true" ? true : undefined }),
  loader: async ({ context }) => {
    const me = await context.queryClient.ensureQueryData(meQuery);
    if (!me.isStaff) throw redirect({ to: "/panel" });
    await Promise.all([context.queryClient.ensureQueryData(controlsQuery), context.queryClient.ensureQueryData(refQuery), context.queryClient.ensureQueryData(risksQuery)]);
  },
  errorComponent: ({ error }: ErrorComponentProps) => <p className="text-destructive">{error instanceof Error ? error.message : "Error"}</p>,
  notFoundComponent: () => <p>404</p>,
  component: Controls,
});

function Controls() {
  const { t } = useI18n();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { data: controls } = useSuspenseQuery(controlsQuery);
  const { data: ref } = useSuspenseQuery(refQuery);
  const { data: risks } = useSuspenseQuery(risksQuery);
  const { data: me } = useSuspenseQuery(meQuery);
  const qc = useQueryClient();
  const [open, setOpen] = useState<string | null>(null);
  const [editing, setEditing] = useState<CatalogControl | "new" | null>(null);
  const setFilter = (patch: Search) => navigate({ to: ".", search: (prev) => ({ ...prev, ...patch }), replace: true });
  const unitName = (id: string | null) => ref.units.find((u) => u.id === id)?.name ?? "";

  // A control is rated with the scale set of its management unit's company.
  const rows = controls.map((c) => ({ c, company: unitCompany(ref, c.management_unit_id), cov: controlCoverage(c, unitScale(ref, c.management_unit_id)), linked: risks.filter((r) => r.controls.some((x) => x.id === c.id)) }))
    .filter(({ c, company, cov }) => (!search.company || company?.id === search.company) && (!search.unit || c.management_unit_id === search.unit)
      && (!search.active || (search.active === "yes") === c.active)
      && (search.min === undefined || cov.strength * 100 >= search.min) && (search.max === undefined || cov.strength * 100 <= search.max)
      && (!search.q || normName(`${c.code ?? ""} ${c.name}`).includes(normName(search.q))))
    .filter(({ c, linked }) => !search.saved || linked.some((r) => r.controls.some((x) => x.id === c.id && hasSavedCoverage(x))));

  // "Usar el cálculo en todos": how many risks get another residual level without the coverage saved from the bank's matrix.
  const withSaved = risks.filter((r) => r.controls.some(hasSavedCoverage));
  const levelChanges = withSaved.filter((r) =>
    scoreOf(ref, r).s.residualLevel !== scoreOf(ref, { ...r, controls: r.controls.map((c) => ({ ...c, cdc_f_saved: null, cdc_i_saved: null })) }).s.residualLevel).length;
  async function useCalculationEverywhere() {
    if (!confirm(`${levelChanges} ${t("useCalcAllConfirm")}`)) return;
    const why = window.prompt(t("useCalcReason"))?.trim();
    if (!why) return;
    const { error } = await supabase.rpc("use_calculated_coverage", { p_reason: why.slice(0, 1000) });
    if (error) { toast.error(error.message); return; }
    toast.success(t("saved"));
    await qc.invalidateQueries();
  }

  function exportCsv() {
    const head = [t("code"), t("name"), t("description"), t("company"), t("unit"), t("supervisor"), t("strength"), t("cdcF"), t("cdcI"), t("activeWord"), t("linkedRisks"), t("navRisks")];
    const lines = rows.map(({ c, company, cov, linked }) => [
      c.code ?? "", c.name, c.description, company?.name ?? "", unitName(c.management_unit_id), c.supervisor ?? "", `${(cov.strength * 100).toFixed(1)}%`, cov.cdcF.toFixed(3), cov.cdcI.toFixed(3),
      c.active ? t("yesWord") : t("noWord"), c.usage, linked.map((r) => `R${r.code}`).join(" "),
    ]);
    const csv = [head, ...lines].map((l) => l.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(",")).join("\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
    a.download = "controles.csv";
    a.click();
  }

  const heads = [t("code"), t("name"), t("company"), t("unit"), t("strength"), t("cdcF"), t("cdcI"), t("linkedRisks"), t("status")];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-3xl">{t("navControls")}</h1>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={exportCsv}>{t("exportCsv")}</Button>
          <Button onClick={() => setEditing("new")}>{t("newControl")}</Button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Input className="max-w-56" type="search" aria-label={t("searchControl")} placeholder={t("searchControl")} value={search.q ?? ""} onChange={(e) => setFilter({ q: e.target.value || undefined })} />
        <select aria-label={t("company")} className={sel} value={search.company ?? ""} onChange={(e) => setFilter({ company: e.target.value || undefined, unit: undefined })}>
          <option value="">{t("allCompanies")}</option>
          {ref.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select aria-label={t("unit")} className={sel} value={search.unit ?? ""} onChange={(e) => setFilter({ unit: e.target.value || undefined })}>
          <option value="">{t("unit")}: {t("all")}</option>
          {ref.units.filter((u) => !search.company || unitCompany(ref, u.id)?.id === search.company).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
        <select aria-label={t("status")} className={sel} value={search.active ?? ""} onChange={(e) => setFilter({ active: e.target.value || undefined })}>
          <option value="">{t("status")}: {t("allTypes")}</option>
          <option value="yes">{t("activeOnly")}</option>
          <option value="no">{t("inactiveOnly")}</option>
        </select>
        <Input className="w-40" inputMode="numeric" aria-label={t("strengthMin")} placeholder={t("strengthMin")} value={search.min ?? ""} onChange={(e) => setFilter({ min: num(e.target.value.replace(/[^\d.]/g, "")) })} />
        <Input className="w-40" inputMode="numeric" aria-label={t("strengthMax")} placeholder={t("strengthMax")} value={search.max ?? ""} onChange={(e) => setFilter({ max: num(e.target.value.replace(/[^\d.]/g, "")) })} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!search.saved} onChange={(e) => setFilter({ saved: e.target.checked || undefined })} />{t("withSavedCoverage")}</label>
        <span className="text-sm text-muted-foreground">{t("showing")} {rows.length} / {controls.length}</span>
      </div>
      {search.saved && withSaved.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded border border-warning bg-warning/15 p-3 text-sm" data-testid="saved-coverage-all">
          <p>{t("savedCoverageNote")} <b>{withSaved.length}</b> {t("risksWord")} · <b>{levelChanges}</b> {t("useCalcAllPreview")}</p>
          {me.isAdmin && <Button variant="outline" onClick={useCalculationEverywhere}>{t("useCalcAll")}</Button>}
        </div>
      )}
      <div className="overflow-x-auto rounded border bg-card">
        <table className="w-full text-sm" data-testid="controls-table">
          <thead className="bg-muted text-left text-muted-foreground"><tr>{heads.map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}<th /></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={heads.length + 1} className="px-3 py-6 text-center text-muted-foreground">{t("none")}</td></tr>}
            {rows.map(({ c, company, cov, linked }) => (
              <Fragment key={c.id}>
                <tr data-testid="catalog-row" className="border-t align-top hover:bg-muted/50">
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs">{c.code ?? "—"}</td>
                  <td className="max-w-sm px-3 py-2 font-medium">{c.name}</td>
                  <td className="px-3 py-2">{company?.name ?? "—"}</td>
                  <td className="px-3 py-2">{unitName(c.management_unit_id) || "—"}</td>
                  <td className="whitespace-nowrap px-3 py-2">{(cov.strength * 100).toFixed(1)}%</td>
                  <td className="px-3 py-2">{cov.cdcF.toFixed(3)}</td>
                  <td className="px-3 py-2">{cov.cdcI.toFixed(3)}</td>
                  <td className="px-3 py-2">
                    {c.usage === 0 ? "0" : <button type="button" className="text-primary underline-offset-4 hover:underline" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)}>{c.usage}</button>}
                  </td>
                  <td className="px-3 py-2">{c.active ? t("activeWord") : t("inactive")}</td>
                  <td className="px-3 py-2 text-right"><Button size="sm" variant="outline" aria-label={`${t("edit")} ${c.name}`} onClick={() => setEditing(c)}>{t("edit")}</Button></td>
                </tr>
                {open === c.id && (
                  <tr className="border-t bg-muted/40" data-testid="catalog-links">
                    <td colSpan={heads.length + 1} className="px-3 py-2">
                      <ul className="space-y-0.5">
                        {linked.map((r) => <li key={r.id}><Link to="/riesgos/$riskId" params={{ riskId: r.id }} className="text-primary underline-offset-4 hover:underline">R{r.code} · {r.risk}</Link> <span className="text-muted-foreground">({t(`status_${r.status}`)})</span></li>)}
                        {c.usage > linked.length && <li className="text-muted-foreground">+{c.usage - linked.length} ({t("archived")})</li>}
                      </ul>
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
      {editing && (
        <ControlDialog key={editing === "new" ? "new" : editing.id} control={editing === "new" ? null : editing} initial={editing === "new" ? emptyDraft(search.unit ?? "") : toDraft(editing)}
          onClose={() => setEditing(null)} scale={unitScale(ref, editing === "new" ? search.unit : editing.management_unit_id)} units={ref.units} me={me} />
      )}
    </div>
  );
}
