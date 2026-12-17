import { useState } from "react";
import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { levelStyle } from "@/components/risk/LevelBadge";
import { useI18n, type TKey } from "@/lib/i18n";
import { refQuery, risksQuery, scaleChangesQuery } from "@/lib/queries";
import { companyScale, countLevelChanges, defaultCompany, diffScale, unitCompany, type ScaleDiff } from "@/lib/method";
import { LEVEL_KEYS, levelDef, parseScale, type LevelKey, type LocText, type ScaleSet } from "@/lib/scoring";

const sel = "h-9 rounded border bg-card px-2 text-sm disabled:opacity-60";
const LEVELS = [1, 2, 3, 4, 5];
const numeric = (v: string) => { const n = Number(v); return v.trim() !== "" && Number.isFinite(n) ? n : 0; };

/** A number field that keeps what is typed (e.g. "5.") and reports the number. */
function Num({ value, onChange, label, disabled, className = "w-24" }: { value: number; onChange: (n: number) => void; label: string; disabled: boolean; className?: string }) {
  const [text, setText] = useState(String(value));
  const shown = numeric(text) === value ? text : String(value);
  return <Input className={className} inputMode="decimal" aria-label={label} disabled={disabled} value={shown} onChange={(e) => { const v = e.target.value.replace(/[^\d.]/g, ""); setText(v); onChange(numeric(v)); }} />;
}

/** Texts are edited in the language on screen; the other language keeps its value. */
function Text({ value, onChange, label, disabled, className = "" }: { value: LocText; onChange: (v: LocText) => void; label: string; disabled: boolean; className?: string }) {
  const { loc, lang } = useI18n();
  return <Input className={className} aria-label={label} disabled={disabled} value={loc(value)} onChange={(e) => onChange({ ...value, [lang]: e.target.value.slice(0, 400) })} />;
}

/** The "Metodología" admin tab: a company's scale set. Administrators edit it (save_scale_set records every change); analysts read it. */
export function Methodology({ readOnly }: { readOnly: boolean }) {
  const { t } = useI18n();
  const { data: ref } = useSuspenseQuery(refQuery);
  const [companyId, setCompanyId] = useState(defaultCompany(ref)?.id ?? "");
  const company = ref.companies.find((c) => c.id === companyId) ?? defaultCompany(ref);
  if (!company) return <p className="text-sm text-muted-foreground">{t("none")}</p>;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm">{t("company")}
          <select aria-label={t("company")} className={sel} value={company.id} onChange={(e) => setCompanyId(e.target.value)}>
            {ref.companies.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        {readOnly && <span className="text-sm text-muted-foreground">{t("readOnlyMethod")}</span>}
      </div>
      <Editor key={company.id} companyId={company.id} readOnly={readOnly} />
    </div>
  );
}

function Editor({ companyId, readOnly }: { companyId: string; readOnly: boolean }) {
  const { t, loc } = useI18n();
  const qc = useQueryClient();
  const { data: ref } = useSuspenseQuery(refQuery);
  const saved = companyScale(ref, companyId);
  const [cfg, setCfg] = useState<ScaleSet>(saved);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const { data: changes } = useQuery(scaleChangesQuery(companyId));
  const ro = readOnly || busy;
  const dirty = JSON.stringify(cfg) !== JSON.stringify(saved);

  const setAt = <T,>(list: T[], i: number, v: T) => list.map((x, k) => (k === i ? v : x));
  const levelName = (k: LevelKey) => loc(levelDef(cfg, k).name);

  async function save() {
    if (!dirty) { toast(t("scaleNoChanges")); return; }
    // Counted on freshly loaded risks, so the number shown is never from a list that is still loading.
    const mine = (await qc.fetchQuery(risksQuery)).filter((r) => unitCompany(ref, r.management_unit_id)?.id === companyId);
    if (!confirm(`${countLevelChanges(mine, saved, cfg)} ${t("scaleConfirm")}`)) return;
    setBusy(true);
    const { error } = await supabase.rpc("save_scale_set", { p_company: companyId, p_config: cfg, ...(note.trim() ? { p_note: note.trim().slice(0, 1000) } : {}) });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    await qc.invalidateQueries();
    toast.success(t("saved"));
    setNote("");
  }

  function addDimension() {
    const levels = LEVELS.map(() => ({ description: { es: "" }, active: true }));
    setCfg({ ...cfg, dimensions: [...cfg.dimensions, { id: crypto.randomUUID(), name: { es: t("dimension") }, weight: 0, active: true, levels }] });
  }

  /** One line of the change log, in words. */
  function describe(d: ScaleDiff, scale: ScaleSet | null): string {
    const [a, b, c, e] = d.path;
    const show = (v: unknown) => (v == null ? "—" : typeof v === "object" ? loc(v) || JSON.stringify(v) : typeof v === "boolean" ? (v ? t("yesWord") : t("noWord")) : String(v));
    const n = (i: unknown) => (typeof i === "number" ? i + 1 : String(i));
    const LABEL: Record<string, TKey> = { name: "name", description: "description", value: "valuePct", weight: "weight", active: "activeWord", color: "color" };
    const leaf = (k: unknown) => (typeof k === "string" && LABEL[k] ? t(LABEL[k]) : "");
    let where = d.path.join(".");
    if (a === "probability") where = `${t("probability")} ${n(b)} · ${leaf(c)}`;
    else if (a === "dimensions") {
      const dim = typeof b === "number" ? scale?.dimensions[b] : undefined;
      where = `${dim ? loc(dim.name) : `${t("dimension")} ${n(b)}`}${c === "levels" ? ` · ${t("level")} ${n(e)} · ${leaf(d.path[4])}` : c === undefined ? "" : ` · ${leaf(c)}`}`;
    } else if (a === "severityNames") where = `${t("severity")} ${n(b)} · ${t("name")}`;
    else if (a === "points") where = `${t("points")} · ${t("level")} ${n(b)}`;
    else if (a === "severityBands") where = `${t("severity")} ${n(b)} · ${t("belowPct")}`;
    else if (a === "probabilityBands") where = `${t("probability")} ${n(b)} · ${t("residualBand")}`;
    else if (a === "grid") where = `${t("cell")} ${String(b)}`;
    else if (a === "levels") where = `${t("riskLevels")} ${n(b)} · ${leaf(c)}`;
    else if (a === "actionPlanLevels") where = t("needsPlan");
    const lv = (v: unknown) => (a === "grid" && scale && LEVEL_KEYS.some((k) => k === v) ? loc(levelDef(scale, v as LevelKey).name) : show(v));
    return `${where}: ${lv(d.old)} → ${lv(d.new)}`;
  }

  return (
    <div className="space-y-4" data-testid="methodology">
      <Card>
        <CardHeader><CardTitle className="text-lg">{t("probLevels")}</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-muted-foreground"><th className="py-1 pr-2 font-normal">{t("level")}</th><th className="pr-2 font-normal">{t("name")}</th><th className="pr-2 font-normal">{t("description")}</th><th className="pr-2 font-normal">{t("valuePct")}</th><th className="font-normal">{t("residualBand")}</th></tr></thead>
            <tbody>
              {cfg.probability.map((p, i) => (
                <tr key={i} className="border-t">
                  <td className="py-1.5 pr-2">{i + 1}</td>
                  <td className="pr-2"><Text disabled={ro} label={`${t("probability")} ${i + 1} ${t("name")}`} className="min-w-52" value={p.name} onChange={(v) => setCfg({ ...cfg, probability: setAt(cfg.probability, i, { ...p, name: v }) })} /></td>
                  <td className="pr-2"><Text disabled={ro} label={`${t("probability")} ${i + 1} ${t("description")}`} className="min-w-64" value={p.description} onChange={(v) => setCfg({ ...cfg, probability: setAt(cfg.probability, i, { ...p, description: v }) })} /></td>
                  <td className="pr-2"><Num label={`${t("probability")} ${i + 1} ${t("valuePct")}`} disabled={ro} value={p.value} onChange={(v) => setCfg({ ...cfg, probability: setAt(cfg.probability, i, { ...p, value: v }) })} /></td>
                  <td>{i < 4 ? <Num label={`${t("residualBand")} ${i + 1}`} disabled={ro} value={cfg.probabilityBands[i] ?? 0} onChange={(v) => setCfg({ ...cfg, probabilityBands: setAt(cfg.probabilityBands, i, v) })} /> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-lg">{t("severityLevels")}</CardTitle></CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full max-w-2xl text-sm">
            <thead><tr className="text-left text-muted-foreground"><th className="py-1 pr-2 font-normal">{t("level")}</th><th className="pr-2 font-normal">{t("name")}</th><th className="pr-2 font-normal">{t("points")}</th><th className="font-normal">{t("belowPct")}</th></tr></thead>
            <tbody>
              {LEVELS.map((l, i) => (
                <tr key={l} className="border-t">
                  <td className="py-1.5 pr-2">{l}</td>
                  <td className="pr-2"><Text disabled={ro} label={`${t("severity")} ${l} ${t("name")}`} value={cfg.severityNames[i] ?? { es: "" }} onChange={(v) => setCfg({ ...cfg, severityNames: setAt(cfg.severityNames, i, v) })} /></td>
                  <td className="pr-2"><Num label={`${t("points")} ${l}`} disabled={ro} value={cfg.points[i] ?? 0} onChange={(v) => setCfg({ ...cfg, points: setAt(cfg.points, i, v) })} /></td>
                  <td>{i < 4 ? <Num label={`${t("severity")} ${l} ${t("belowPct")}`} disabled={ro} value={cfg.severityBands[i] ?? 0} onChange={(v) => setCfg({ ...cfg, severityBands: setAt(cfg.severityBands, i, v) })} /> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-lg">{t("impactDims")}</CardTitle>
          {!readOnly && <Button size="sm" variant="outline" disabled={ro || cfg.dimensions.length >= 12} onClick={addDimension}><Plus />{t("addDimension")}</Button>}
        </CardHeader>
        <CardContent className="grid gap-4 lg:grid-cols-2">
          {cfg.dimensions.map((d, i) => {
            const setDim = (patch: Partial<typeof d>) => setCfg({ ...cfg, dimensions: setAt(cfg.dimensions, i, { ...d, ...patch }) });
            const name = loc(d.name);
            return (
              <div key={d.id} className="space-y-2 rounded border p-3" data-testid="dimension" data-dimension={name}>
                <div className="flex flex-wrap items-center gap-2">
                  <Text disabled={ro} label={`${t("dimension")} ${i + 1} ${t("name")}`} className="max-w-52" value={d.name} onChange={(v) => setDim({ name: v })} />
                  <label className="flex items-center gap-1 text-sm">{t("weight")}<Num className="w-20" label={`${t("weight")} ${name}`} disabled={ro} value={d.weight} onChange={(v) => setDim({ weight: v })} /></label>
                  <label className="flex items-center gap-1 text-sm"><input type="checkbox" aria-label={`${t("activeWord")} ${name}`} disabled={ro} checked={d.active} onChange={(e) => setDim({ active: e.target.checked })} />{t("activeWord")}</label>
                </div>
                {d.levels.map((l, k) => (
                  <div key={k} className="grid grid-cols-[1.5rem_minmax(0,1fr)_auto] items-center gap-2 text-sm">
                    <span className="text-muted-foreground">{k + 1}</span>
                    <Text disabled={ro} label={`${name} ${t("level")} ${k + 1} ${t("description")}`} value={l.description} onChange={(v) => setDim({ levels: setAt(d.levels, k, { ...l, description: v }) })} />
                    <label className="flex items-center gap-1 text-xs"><input type="checkbox" aria-label={`${name} ${t("level")} ${k + 1} ${t("levelOffered")}`} disabled={ro} checked={l.active} onChange={(e) => setDim({ levels: setAt(d.levels, k, { ...l, active: e.target.checked }) })} />{t("levelOffered")}</label>
                  </div>
                ))}
              </div>
            );
          })}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <Card>
          <CardHeader><CardTitle className="text-lg">{t("grid5")}</CardTitle></CardHeader>
          <CardContent>
            <div className="grid grid-cols-[1.5rem_repeat(5,minmax(0,1fr))] gap-1" data-testid="grid-editor">
              {[...LEVELS].reverse().map((p) => (
                <div key={p} className="contents">
                  <div className="flex items-center justify-center text-xs text-muted-foreground">{p}</div>
                  {LEVELS.map((s) => {
                    const key = `${p}-${s}`;
                    const level = cfg.grid[key] ?? "inferior";
                    return (
                      <select key={s} aria-label={`${t("cell")} ${key}`} disabled={ro} className="h-10 min-w-0 rounded border-0 px-1 text-xs font-medium" style={levelStyle(cfg, level)} value={level}
                        onChange={(e) => { const v = LEVEL_KEYS.find((k) => k === e.target.value); if (v) setCfg({ ...cfg, grid: { ...cfg.grid, [key]: v } }); }}>
                        {LEVEL_KEYS.map((k) => <option key={k} value={k}>{levelName(k)}</option>)}
                      </select>
                    );
                  })}
                </div>
              ))}
              <div />
              {LEVELS.map((s) => <div key={s} className="text-center text-xs text-muted-foreground">{s}</div>)}
            </div>
            <p className="mt-1 text-center text-xs text-muted-foreground">{t("probability")} ↑ · {t("severity")} →</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle className="text-lg">{t("riskLevels")}</CardTitle></CardHeader>
          <CardContent className="space-y-2">
            {cfg.levels.map((l, i) => (
              <div key={l.key} className="grid grid-cols-[minmax(0,1fr)_3rem_auto] items-center gap-2 text-sm">
                <Text disabled={ro} label={`${t("riskLevels")} ${i + 1} ${t("name")}`} value={l.name} onChange={(v) => setCfg({ ...cfg, levels: setAt(cfg.levels, i, { ...l, name: v }) })} />
                <input type="color" aria-label={`${t("color")} ${loc(l.name)}`} disabled={ro} className="h-9 w-12 rounded border bg-card" value={l.color} onChange={(e) => setCfg({ ...cfg, levels: setAt(cfg.levels, i, { ...l, color: e.target.value.toUpperCase() }) })} />
                <label className="flex items-center gap-1 text-xs"><input type="checkbox" aria-label={`${t("needsPlan")} ${loc(l.name)}`} disabled={ro} checked={cfg.actionPlanLevels.includes(l.key)}
                  onChange={(e) => setCfg({ ...cfg, actionPlanLevels: LEVEL_KEYS.filter((k) => (k === l.key ? e.target.checked : cfg.actionPlanLevels.includes(k))) })} />{t("needsPlan")}</label>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2">
          <Input className="max-w-md" aria-label={t("scaleNote")} placeholder={t("scaleNote")} value={note} onChange={(e) => setNote(e.target.value)} />
          <Button disabled={busy || !dirty} onClick={save}>{t("saveChanges")}</Button>
          {dirty && <Button variant="ghost" disabled={busy} onClick={() => setCfg(saved)}>{t("cancel")}</Button>}
        </div>
      )}

      <Card>
        <CardHeader><CardTitle className="text-lg">{t("scaleHistory")}</CardTitle></CardHeader>
        <CardContent className="space-y-3 text-sm" data-testid="scale-history">
          {(changes ?? []).length === 0 && <p className="text-muted-foreground">{t("none")}</p>}
          {(changes ?? []).map((c) => {
            const after = parseScale(c.after);
            const lines = c.before ? diffScale(c.before, c.after).slice(0, 40).map((d) => describe(d, after)) : [];
            return (
              <div key={c.id} className="border-t pt-3 first:border-0 first:pt-0" data-testid="scale-change">
                <p className="text-xs text-muted-foreground">{new Date(c.created_at).toLocaleString()}{c.changed_by_name ? ` · ${c.changed_by_name}` : ""}</p>
                <p className="font-medium">{c.note ?? (c.before ? t("methodology") : t("scaleCreated"))}</p>
                {lines.length > 0 && <ul className="mt-1 space-y-0.5 text-muted-foreground">{lines.map((l, k) => <li key={k} className="break-words">{l}</li>)}</ul>}
              </div>
            );
          })}
        </CardContent>
      </Card>
    </div>
  );
}
