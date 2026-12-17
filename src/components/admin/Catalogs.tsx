import { createContext, useContext, useState, type ReactNode } from "react";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Eye, EyeOff, Pencil, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { useI18n, type TKey } from "@/lib/i18n";
import { refQuery } from "@/lib/queries";
import { codeName, IMPORTS, normName, procUnit } from "@/lib/catalogs";
import { CsvImport } from "./CsvImport";

const sel = "h-9 rounded border bg-card px-2 text-sm";
type Res = PromiseLike<{ error: { message: string; code?: string } | null }>;

/** Runs a catalog write; an entry that risks still use cannot be deleted, so the user is told to deactivate it. */
/** Risk analysts read the catalogs; only administrators change them (the database enforces it). */
const ReadOnly = createContext(false);
export const CatalogsReadOnly = ReadOnly.Provider;
function Import({ spec }: { spec: Parameters<typeof CsvImport>[0]["spec"] }) {
  return useContext(ReadOnly) ? null : <CsvImport spec={spec} />;
}

function useRun() {
  const qc = useQueryClient();
  const { t } = useI18n();
  return async (p: Res) => {
    const { error } = await p;
    if (error) toast.error(error.code === "23503" ? t("inUse") : error.message);
    await qc.invalidateQueries();
  };
}

function Actions({ label, active, onRename, onToggle, onDelete }: { label: string; active: boolean; onRename: (v: string) => void; onToggle: () => void; onDelete: () => void }) {
  const { t } = useI18n();
  const ro = useContext(ReadOnly);
  if (ro) return active ? null : <span className="text-xs text-muted-foreground">{t("inactive")}</span>;
  return (
    <span className="flex shrink-0 items-center">
      {!active && <span className="mr-1 rounded border border-dashed px-1.5 text-xs text-muted-foreground">{t("inactive")}</span>}
      <Button size="icon" variant="ghost" aria-label={`${t("rename")} ${label}`} title={t("rename")} onClick={() => { const v = prompt(t("newName"), label)?.trim(); if (v && v !== label) onRename(v.slice(0, 300)); }}><Pencil /></Button>
      <Button size="icon" variant="ghost" aria-label={`${active ? t("deactivate") : t("activate")} ${label}`} title={active ? t("deactivate") : t("activate")} onClick={onToggle}>{active ? <EyeOff /> : <Eye />}</Button>
      <Button size="icon" variant="ghost" aria-label={`${t("delete")} ${label}`} title={t("delete")} onClick={() => confirm(t("delete_confirm")) && onDelete()}><Trash2 /></Button>
    </span>
  );
}

function AddForm({ fields, onAdd, children }: { fields: Array<{ key: string; label: string; className?: string }>; onAdd: (v: Record<string, string>) => void; children?: ReactNode }) {
  const { t } = useI18n();
  const ro = useContext(ReadOnly);
  const [v, setV] = useState<Record<string, string>>({});
  if (ro) return null;
  return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if ((v["name"] ?? "").trim()) { onAdd(Object.fromEntries(fields.map((f) => [f.key, (v[f.key] ?? "").trim()]))); setV({}); } }}>
      {fields.map((f) => <Input key={f.key} className={f.className ?? "max-w-xs"} aria-label={f.label} placeholder={f.label} value={v[f.key] ?? ""} onChange={(e) => setV({ ...v, [f.key]: e.target.value })} />)}
      {children}
      <Button type="submit" variant="outline">{t("add")}</Button>
    </form>
  );
}

function Search({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useI18n();
  return <Input className="max-w-xs" type="search" aria-label={t("search")} placeholder={t("search")} value={value} onChange={(e) => onChange(e.target.value)} />;
}
const hit = (q: string, ...texts: Array<string | null | undefined>) => !q.trim() || texts.some((x) => x && normName(x).includes(normName(q)));

/** Management units with their departments. Departments without a unit are listed under "Sin gerencia". */
export function UnitsDepartments() {
  const { t } = useI18n();
  const ro = useContext(ReadOnly);
  const run = useRun();
  const { data: ref } = useSuspenseQuery(refQuery);
  const [q, setQ] = useState("");
  const groups = [...ref.units.map((u) => ({ unit: u as (typeof ref.units)[number] | null, id: u.id, name: u.name })), { unit: null, id: "", name: t("noUnit") }];
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <AddForm fields={[{ key: "name", label: t("newUnit") }]} onAdd={(v) => run(supabase.from("management_units").insert({ name: (v["name"] ?? "").slice(0, 200) }))} />
        <Search value={q} onChange={setQ} />
      </div>
      <Import spec={IMPORTS.units} />
      <div className="grid gap-4 md:grid-cols-2">
        {groups.map((g) => {
          const depts = ref.areas.filter((a) => (a.management_unit_id ?? "") === g.id);
          const shown = depts.filter((a) => hit(q, a.name, g.name));
          if (q.trim() && shown.length === 0 && !hit(q, g.name)) return null;
          return (
            <Card key={g.id || "none"} data-testid="unit-card" data-unit={g.name}>
              <CardHeader className="flex-row items-center justify-between space-y-0">
                <CardTitle className="min-w-0 text-lg">{g.name}</CardTitle>
                {g.unit && <span className="flex shrink-0 items-center gap-1">
                <select aria-label={`${t("company")} ${g.name}`} className={`${sel} max-w-40`} disabled={ro} value={g.unit.company_id ?? ""}
                  onChange={(e) => run(supabase.from("management_units").update({ company_id: e.target.value || null }).eq("id", g.id))}>
                  <option value="">{t("company")}: {ref.companies.find((c) => c.is_default)?.name ?? "—"}</option>
                  {ref.companies.filter((c) => !c.is_default && (c.active || c.id === g.unit?.company_id)).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <Actions label={g.unit.name} active={g.unit.active}
                  onRename={(v) => run(supabase.from("management_units").update({ name: v }).eq("id", g.id))}
                  onToggle={() => run(supabase.from("management_units").update({ active: !g.unit?.active }).eq("id", g.id))}
                  onDelete={() => run(supabase.from("management_units").delete().eq("id", g.id))} /></span>}
              </CardHeader>
              <CardContent className="space-y-2">
                {shown.map((a) => (
                  <div key={a.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-t pt-2 text-sm">
                    <span className="min-w-0 break-words">{a.name}</span>
                    <span className="flex items-center gap-1">
                      <select aria-label={`${t("unit")} ${a.name}`} className={`${sel} max-w-40`} disabled={ro} value={a.management_unit_id ?? ""}
                        onChange={(e) => { if (e.target.value) run(supabase.from("areas").update({ management_unit_id: e.target.value }).eq("id", a.id)); }}>
                        <option value="">{t("noUnit")}</option>
                        {ref.units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                      </select>
                      <Actions label={a.name} active={a.active}
                        onRename={(v) => run(supabase.from("areas").update({ name: v.slice(0, 200) }).eq("id", a.id))}
                        onToggle={() => run(supabase.from("areas").update({ active: !a.active }).eq("id", a.id))}
                        onDelete={() => run(supabase.from("areas").delete().eq("id", a.id))} />
                    </span>
                  </div>
                ))}
                <div className="pt-2">
                  <AddForm fields={[{ key: "name", label: `${t("newArea")} · ${g.name}` }]}
                    onAdd={(v) => run(supabase.from("areas").insert({ name: (v["name"] ?? "").slice(0, 200), management_unit_id: g.id || null }))} />
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </div>
  );
}

function Procedures() {
  const { t } = useI18n();
  const run = useRun();
  const { data: ref } = useSuspenseQuery(refQuery);
  const [q, setQ] = useState("");
  const [unit, setUnit] = useState("");
  const [area, setArea] = useState("");
  const unitName = (id: string | null) => ref.units.find((u) => u.id === id)?.name ?? "—";
  const areaName = (id: string | null) => ref.areas.find((a) => a.id === id)?.name ?? "—";
  const rows = ref.processes.filter((p) => hit(q, p.code, p.name, p.old_code, unitName(procUnit(ref, p)), areaName(p.area_id)));
  return (
    <div className="space-y-4">
      <AddForm fields={[{ key: "code", label: t("code"), className: "max-w-40" }, { key: "name", label: t("newProcess") }]}
        onAdd={(v) => {
          if (!unit && !area) { toast.error(`${t("unit")}?`); return; }
          run(supabase.from("processes").insert({ name: (v["name"] ?? "").slice(0, 300), code: v["code"] || null, management_unit_id: unit || null, area_id: area || null }));
        }}>
        <select aria-label={t("unit")} className={sel} value={unit} onChange={(e) => { setUnit(e.target.value); setArea(""); }}>
          <option value="">{t("unit")}…</option>
          {ref.units.filter((u) => u.active).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
        <select aria-label={t("area")} className={sel} value={area} onChange={(e) => setArea(e.target.value)}>
          <option value="">{t("area")}…</option>
          {ref.areas.filter((a) => a.active && (!unit || a.management_unit_id === unit)).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </AddForm>
      <Import spec={IMPORTS.procedures} />
      <div className="flex flex-wrap items-center gap-3">
        <Search value={q} onChange={setQ} />
        <span className="text-sm text-muted-foreground">{t("showing")} {Math.min(rows.length, 200)} / {ref.processes.length}</span>
      </div>
      <div className="overflow-x-auto rounded border bg-card">
        <table className="w-full text-sm" data-testid="procedures-table">
          <thead className="bg-muted text-left text-muted-foreground"><tr>{[t("code"), t("name"), t("unit"), t("area")].map((h) => <th key={h} className="px-3 py-2 font-medium">{h}</th>)}<th /></tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">{t("none")}</td></tr>}
            {rows.slice(0, 200).map((p) => (
              <tr key={p.id} className="border-t">
                <td className="whitespace-nowrap px-3 py-1.5">{p.code ?? "—"}</td>
                <td className="px-3 py-1.5">{p.name}</td>
                <td className="px-3 py-1.5">{unitName(procUnit(ref, p))}</td>
                <td className="px-3 py-1.5">{areaName(p.area_id)}</td>
                <td className="px-3 py-1.5"><span className="flex justify-end"><Actions label={p.name} active={p.active}
                  onRename={(v) => run(supabase.from("processes").update({ name: v }).eq("id", p.id))}
                  onToggle={() => run(supabase.from("processes").update({ active: !p.active }).eq("id", p.id))}
                  onDelete={() => run(supabase.from("processes").delete().eq("id", p.id))} /></span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RiskTypes() {
  const { t, loc, lang } = useI18n();
  const ro = useContext(ReadOnly);
  const run = useRun();
  const { data: ref } = useSuspenseQuery(refQuery);
  return (
    <div className="max-w-2xl space-y-3">
      <AddForm fields={[{ key: "prefix", label: t("prefix"), className: "max-w-24" }, { key: "name", label: t("riskType") }]}
        onAdd={(v) => run(supabase.from("risk_types").insert({ name: { es: v["name"] ?? "", en: v["name"] ?? "" }, code_prefix: v["prefix"] || null, sort_order: ref.riskTypes.length + 1 }))} />
      <div className="rounded border bg-card">
        {ref.riskTypes.map((x) => (
          <div key={x.id} className="grid grid-cols-[4rem_minmax(0,1fr)_auto] items-center gap-2 border-t px-3 py-1.5 text-sm first:border-0">
            <button type="button" disabled={ro} className="text-left font-mono text-muted-foreground underline-offset-4 hover:underline" aria-label={`${t("prefix")} ${loc(x.name)}`}
              onClick={() => { const v = prompt(t("prefix"), x.code_prefix ?? ""); if (v !== null) run(supabase.from("risk_types").update({ code_prefix: v.trim().slice(0, 10) || null }).eq("id", x.id)); }}>{x.code_prefix ?? "—"}</button>
            <span>{loc(x.name)}</span>
            <Actions label={loc(x.name)} active={x.active}
              onRename={(v) => run(supabase.from("risk_types").update({ name: { ...(x.name && typeof x.name === "object" && !Array.isArray(x.name) ? x.name : {}), [lang]: v } }).eq("id", x.id))}
              onToggle={() => run(supabase.from("risk_types").update({ active: !x.active }).eq("id", x.id))}
              onDelete={() => run(supabase.from("risk_types").delete().eq("id", x.id))} />
          </div>
        ))}
      </div>
    </div>
  );
}

function EventTypes() {
  const { t, loc } = useI18n();
  const run = useRun();
  const { data: ref } = useSuspenseQuery(refQuery);
  const [q, setQ] = useState("");
  const l2s = ref.eventTypes.filter((e) => e.level === 2);
  const l3s = ref.eventTypes.filter((e) => e.level === 3);
  const actions = (e: (typeof ref.eventTypes)[number]) => (
    <Actions label={e.name} active={e.active}
      onRename={(v) => run(supabase.from("event_types").update({ name: v }).eq("id", e.id))}
      onToggle={() => run(supabase.from("event_types").update({ active: !e.active }).eq("id", e.id))}
      onDelete={() => run(supabase.from("event_types").delete().eq("id", e.id))} />
  );
  const fields = (label: string) => [{ key: "code", label: `${t("code")} · ${label}`, className: "max-w-40" }, { key: "name", label: `${t("name")} · ${label}` }];
  return (
    <div className="space-y-4">
      <Import spec={IMPORTS.eventTypes} />
      <Search value={q} onChange={setQ} />
      <div className="space-y-2" data-testid="event-tree">
        {ref.riskCategories.map((c) => {
          const mine = l2s.filter((e) => e.parent_category_id === c.id);
          const visible = mine.filter((e2) => hit(q, loc(c.name), codeName(e2)) || l3s.some((e3) => e3.parent_id === e2.id && hit(q, codeName(e3))));
          if (q.trim() && visible.length === 0 && !hit(q, loc(c.name))) return null;
          return (
            <details key={c.id} open className="rounded border bg-card p-3 text-sm">
              <summary className="cursor-pointer font-medium">{loc(c.name)} <span className="font-normal text-muted-foreground">({mine.length})</span></summary>
              <div className="mt-2 space-y-2 pl-4">
                {visible.map((e2) => (
                  <div key={e2.id} className="border-t pt-2">
                    <div className="flex items-center justify-between gap-2"><span className="min-w-0"><span className="font-mono text-muted-foreground">{e2.code}</span> {e2.name}</span>{actions(e2)}</div>
                    <div className="space-y-1 pl-6">
                      {l3s.filter((e3) => e3.parent_id === e2.id && (hit(q, codeName(e3)) || hit(q, loc(c.name), codeName(e2)))).map((e3) => (
                        <div key={e3.id} className="flex items-center justify-between gap-2"><span className="min-w-0"><span className="font-mono text-muted-foreground">{e3.code}</span> {e3.name}</span>{actions(e3)}</div>
                      ))}
                      <AddForm fields={fields(`${t("eventL3")} (${e2.code})`)} onAdd={(v) => run(supabase.from("event_types").insert({ level: 3, code: (v["code"] ?? "").slice(0, 30), name: (v["name"] ?? "").slice(0, 300), parent_id: e2.id }))} />
                    </div>
                  </div>
                ))}
                <div className="border-t pt-2">
                  <AddForm fields={fields(`${t("eventL2")} (${loc(c.name)})`)} onAdd={(v) => run(supabase.from("event_types").insert({ level: 2, code: (v["code"] ?? "").slice(0, 30), name: (v["name"] ?? "").slice(0, 300), parent_category_id: c.id }))} />
                </div>
              </div>
            </details>
          );
        })}
      </div>
    </div>
  );
}

function Factors() {
  const { t } = useI18n();
  const run = useRun();
  const { data: ref } = useSuspenseQuery(refQuery);
  return (
    <div className="max-w-2xl space-y-3">
      <AddForm fields={[{ key: "name", label: t("factor") }]} onAdd={(v) => run(supabase.from("risk_factors").insert({ name: (v["name"] ?? "").slice(0, 200), sort_order: ref.factors.length + 1 }))} />
      <div className="rounded border bg-card">
        {ref.factors.map((x) => (
          <div key={x.id} className="flex items-center justify-between gap-2 border-t px-3 py-1.5 text-sm first:border-0">
            <span>{x.name}</span>
            <Actions label={x.name} active={x.active}
              onRename={(v) => run(supabase.from("risk_factors").update({ name: v }).eq("id", x.id))}
              onToggle={() => run(supabase.from("risk_factors").update({ active: !x.active }).eq("id", x.id))}
              onDelete={() => run(supabase.from("risk_factors").delete().eq("id", x.id))} />
          </div>
        ))}
      </div>
    </div>
  );
}

function BusinessLines() {
  const { t } = useI18n();
  const run = useRun();
  const { data: ref } = useSuspenseQuery(refQuery);
  const [q, setQ] = useState("");
  return (
    <div className="max-w-3xl space-y-3">
      <AddForm fields={[{ key: "name", label: t("businessLine") }, { key: "description", label: t("description") }]}
        onAdd={(v) => run(supabase.from("business_lines").insert({ name: (v["name"] ?? "").slice(0, 200), description: v["description"] || null }))} />
      <Import spec={IMPORTS.businessLines} />
      <Search value={q} onChange={setQ} />
      <div className="rounded border bg-card">
        {ref.businessLines.length === 0 && <p className="px-3 py-4 text-center text-sm text-muted-foreground">{t("none")}</p>}
        {ref.businessLines.filter((x) => hit(q, x.name, x.description)).map((x) => (
          <div key={x.id} className="flex items-center justify-between gap-2 border-t px-3 py-1.5 text-sm first:border-0">
            <span className="min-w-0">{x.name}{x.description && <span className="block text-xs text-muted-foreground">{x.description}</span>}</span>
            <Actions label={x.name} active={x.active}
              onRename={(v) => run(supabase.from("business_lines").update({ name: v }).eq("id", x.id))}
              onToggle={() => run(supabase.from("business_lines").update({ active: !x.active }).eq("id", x.id))}
              onDelete={() => run(supabase.from("business_lines").delete().eq("id", x.id))} />
          </div>
        ))}
      </div>
    </div>
  );
}

/** Companies of the group. A new one starts with a copy of another company's scale set (create_company). */
function Companies() {
  const { t } = useI18n();
  const ro = useContext(ReadOnly);
  const run = useRun();
  const { data: ref } = useSuspenseQuery(refQuery);
  const [name, setName] = useState("");
  const [copy, setCopy] = useState("");
  return (
    <div className="max-w-2xl space-y-3">
      {!ro && (
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; void run(supabase.rpc("create_company", { p_name: name.trim().slice(0, 200), ...(copy ? { p_copy_from: copy } : {}) })); setName(""); }}>
          <Input className="max-w-xs" aria-label={t("newCompany")} placeholder={t("newCompany")} value={name} onChange={(e) => setName(e.target.value)} />
          <select aria-label={t("copyScaleFrom")} className={sel} value={copy} onChange={(e) => setCopy(e.target.value)}>
            {ref.companies.map((c) => <option key={c.id} value={c.is_default ? "" : c.id}>{t("copyScaleFrom")}: {c.name}</option>)}
          </select>
          <Button type="submit" variant="outline">{t("add")}</Button>
        </form>
      )}
      <p className="text-sm text-muted-foreground">{t("companiesHint")}</p>
      <div className="rounded border bg-card" data-testid="companies">
        {ref.companies.map((c) => (
          <div key={c.id} className="flex items-center justify-between gap-2 border-t px-3 py-1.5 text-sm first:border-0">
            <span>{c.name}{c.is_default && <span className="ml-2 rounded border px-1.5 text-xs text-muted-foreground">{t("defaultCompany")}</span>}{!c.active && <span className="ml-2 rounded border border-dashed px-1.5 text-xs text-muted-foreground">{t("inactive")}</span>}</span>
            {!ro && (
              <span className="flex shrink-0 items-center">
                <Button size="icon" variant="ghost" aria-label={`${t("rename")} ${c.name}`} title={t("rename")} onClick={() => { const v = prompt(t("newName"), c.name)?.trim(); if (v && v !== c.name) void run(supabase.from("companies").update({ name: v.slice(0, 200) }).eq("id", c.id)); }}><Pencil /></Button>
                {!c.is_default && <Button size="icon" variant="ghost" aria-label={`${c.active ? t("deactivate") : t("activate")} ${c.name}`} title={c.active ? t("deactivate") : t("activate")} onClick={() => run(supabase.from("companies").update({ active: !c.active }).eq("id", c.id))}>{c.active ? <EyeOff /> : <Eye />}</Button>}
              </span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

const SECTIONS: Array<{ key: string; label: TKey }> = [
  { key: "companies", label: "companies" }, { key: "units", label: "areasProcesses" }, { key: "procedures", label: "procedures" }, { key: "riskTypes", label: "riskTypes" },
  { key: "eventTypes", label: "eventTypes" }, { key: "factors", label: "factors" }, { key: "businessLines", label: "businessLines" },
];

/** The "Catálogos" admin tab: one catalog at a time, each with search, add, rename, deactivate and (where it has one) CSV import. */
export function Catalogs() {
  const { t } = useI18n();
  const [section, setSection] = useState("procedures");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1">
        {SECTIONS.map((s) => <Button key={s.key} size="sm" variant={section === s.key ? "default" : "outline"} onClick={() => setSection(s.key)}>{t(s.label)}</Button>)}
      </div>
      {section === "companies" && <Companies />}
      {section === "units" && <UnitsDepartments />}
      {section === "procedures" && <Procedures />}
      {section === "riskTypes" && <RiskTypes />}
      {section === "eventTypes" && <EventTypes />}
      {section === "factors" && <Factors />}
      {section === "businessLines" && <BusinessLines />}
    </div>
  );
}
