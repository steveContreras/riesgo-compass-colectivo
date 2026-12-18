import { useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Upload } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { useI18n, type TKey } from "@/lib/i18n";
import { controlsQuery, importMappingsQuery, matrixImportsQuery, refQuery, risksQuery } from "@/lib/queries";
import { scoreOf } from "@/lib/method";
import { levelDef } from "@/lib/scoring";
import { buildImport, EXPECTED_COLUMNS, MAPPING_KINDS, mappingKey, mappingOptions, matchLevel, readSheet, type MappingKind, type Sheet, type SheetKind, type Skip } from "@/lib/matrixImport";

type Counts = { inserted: number; updated: number; unchanged: number };
type Result = { controls: Counts; risks: Counts; links: Counts; skipped: Skip[] };
const SHEETS: SheetKind[] = ["risks", "controls", "links"];
const KIND_LABEL: Record<MappingKind, TKey> = { unit: "unit", department: "area", procedure: "process", event1: "category", event3: "eventL3", factor: "factor", risk_type: "riskType" };
const SKIP_REASONS = ["no_code", "duplicate", "invalid_rating", "inactive_link", "risk_not_found", "control_not_found", "invalid"];
const sel = "h-9 w-full max-w-md rounded border bg-card px-2 text-sm";
const th = "px-2 py-1 font-medium";
const td = "px-2 py-1 align-top";

const rec = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const num = (v: unknown) => (typeof v === "number" ? v : 0);
const counts = (v: unknown): Counts => ({ inserted: num(rec(v)["inserted"]), updated: num(rec(v)["updated"]), unchanged: num(rec(v)["unchanged"]) });
function asResult(v: unknown): Result {
  const o = rec(v);
  const skipped = (Array.isArray(o["skipped"]) ? o["skipped"] : []).flatMap((raw): Skip[] => {
    const s = rec(raw);
    const sheet = SHEETS.find((k) => k === s["sheet"]);
    if (!sheet || typeof s["reason"] !== "string") return [];
    return [{ sheet, file: "", row: num(s["row"]), code: typeof s["code"] === "string" ? s["code"] : "", reason: s["reason"], ...(typeof s["value"] === "string" ? { value: s["value"] } : {}) }];
  });
  return { controls: counts(o["controls"]), risks: counts(o["risks"]), links: counts(o["links"]), skipped };
}

/** Reads a CSV saved as "CSV UTF-8"; a file saved in the older Windows encoding is read as that instead of showing broken accents. */
async function readText(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  try { return new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { return new TextDecoder("windows-1252").decode(buf); }
}
function download(name: string, rows: Array<Array<string | number>>) {
  const csv = rows.map((l) => l.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(",")).join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
  a.download = name;
  a.click();
}

/**
 * Admin → "Importar matriz": upload the sheets of the bank's matrix as CSV, map the names that are not in the catalogs,
 * see what the import will do (the database runs it and rolls it back), then confirm. Nothing is written before that.
 */
export function MatrixImport() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { data: ref } = useSuspenseQuery(refQuery);
  const { data: known } = useQuery(controlsQuery);
  const { data: stored } = useQuery(importMappingsQuery);
  const input = useRef<HTMLInputElement>(null);
  const [sheets, setSheets] = useState<Sheet[]>([]);
  const [unknown, setUnknown] = useState<string[]>([]);
  /** The admin's choices in this session, by mapping key; "" is "leave empty". They win over the remembered ones. */
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<{ result: Result; mapping: string } | null>(null);
  const [done, setDone] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);

  const choices = useMemo(() => ({
    ...Object.fromEntries((stored ?? []).flatMap((m) => {
      const kind = MAPPING_KINDS.find((k) => k === m.kind);
      return kind && m.target_id ? [[mappingKey(kind, m.source), m.target_id] as const] : [];
    })),
    ...edits,
  }), [stored, edits]);
  const options = useMemo(() => mappingOptions(ref), [ref]);
  const plan = useMemo(() => (sheets.length > 0 && known && stored ? buildImport(sheets, ref, known, choices) : null), [sheets, ref, known, stored, choices]);
  const mapping = plan ? JSON.stringify(plan.payload.mappings) : "";
  const stale = !!preview && preview.mapping !== mapping;

  async function run(dry: boolean): Promise<Result | null> {
    if (!plan) return null;
    setBusy(true);
    const { data, error } = await supabase.rpc("import_matrix", { p_data: plan.payload as unknown as Json, p_dry_run: dry });
    setBusy(false);
    if (error) { toast.error(error.message); return null; }
    return asResult(data);
  }

  async function onFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    const read: Sheet[] = [];
    const bad: string[] = [];
    for (const f of Array.from(files)) {
      const sheet = readSheet(f.name, await readText(f));
      if (sheet) read.push(sheet); else bad.push(f.name);
    }
    setSheets(read); setUnknown(bad); setPreview(null); setDone(null); setEdits({});
  }

  async function showPreview() {
    const result = await run(true);
    if (result) setPreview({ result, mapping });
  }
  async function confirmImport() {
    const result = await run(false);
    if (!result) return;
    setDone(result); setSheets([]); setUnknown([]); setPreview(null); setEdits({});
    toast.success(t("importDone"));
    await qc.invalidateQueries();
  }

  const skipText = (s: Skip) => (SKIP_REASONS.includes(s.reason) ? t(`miSkip_${s.reason}` as TKey) : s.reason);
  const countRow = (label: string, c: Counts) => (
    <tr className="border-t"><td className={`${td} font-medium`}>{label}</td><td className={td}>{c.inserted}</td><td className={td}>{c.updated}</td><td className={td}>{c.unchanged}</td></tr>
  );
  const summary = (r: Result) => (
    <table className="text-sm" data-testid="matrix-counts">
      <thead className="text-left text-muted-foreground"><tr><th className={th} /><th className={th}>{t("willInsert")}</th><th className={th}>{t("willUpdate")}</th><th className={th}>{t("unchanged")}</th></tr></thead>
      <tbody>{countRow(t("miSheet_risks"), r.risks)}{countRow(t("miSheet_controls"), r.controls)}{countRow(t("miSheet_links"), r.links)}</tbody>
    </table>
  );
  const allSkipped = plan ? [...plan.skipped, ...(preview?.result.skipped ?? [])] : [];

  return (
    <div className="space-y-6" data-testid="matrix-import">
      <div className="space-y-3 rounded border bg-card p-4 text-sm">
        <p className="text-muted-foreground">{t("miIntro")}</p>
        <input ref={input} type="file" accept=".csv,text/csv" multiple className="hidden" aria-label={t("miChoose")}
          onChange={(e) => { void onFiles(e.target.files); e.target.value = ""; }} />
        <Button type="button" variant="outline" disabled={busy} onClick={() => input.current?.click()}><Upload />{t("miChoose")}</Button>
        {unknown.map((f) => <p key={f} className="text-destructive" data-testid="matrix-unknown">{f}: {t("miNotRecognised")}</p>)}
        {done && <div className="space-y-2 rounded bg-muted p-3" data-testid="matrix-done"><p className="font-medium">{t("importDone")}</p>{summary(done)}{done.skipped.length > 0 && <p>{t("skipped")}: {done.skipped.length}</p>}</div>}
      </div>

      {plan && (
        <>
          <section className="space-y-3 rounded border bg-card p-4 text-sm" data-testid="matrix-files">
            <h2 className="text-lg">{t("preview")}</h2>
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground"><tr><th className={th}>{t("miFile")}</th><th className={th}>{t("miSheet")}</th><th className={th}>{t("miHeaderRow")}</th><th className={th}>{t("miRows")}</th><th className={th}>{t("skipped")}</th></tr></thead>
              <tbody>
                {sheets.map((s) => (
                  <tr key={s.file} className="border-t">
                    <td className={td}>
                      <details>
                        <summary className="cursor-pointer">{s.file}</summary>
                        <ul className="mt-1 grid gap-x-6 text-xs text-muted-foreground sm:grid-cols-2">
                          {EXPECTED_COLUMNS[s.kind].map(([field, header]) => {
                            const i = s.cols[field] ?? -1;
                            return <li key={field}>{header}: {i >= 0 ? <span className="text-foreground">{s.headers[i] || `#${i + 1}`}</span> : <span className="text-destructive">{t("colMissing")}</span>}</li>;
                          })}
                        </ul>
                      </details>
                    </td>
                    <td className={td}>{t(`miSheet_${s.kind}`)}</td><td className={td}>{s.headerRow}</td><td className={td}>{s.rows.length}</td>
                    <td className={td}>{allSkipped.filter((k) => k.sheet === s.kind && (k.file === s.file || (k.file === "" && sheets.filter((x) => x.kind === s.kind)[0] === s))).length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground" data-testid="matrix-totals">
              <span>{t("miActive")}: <b className="text-foreground">{plan.counts.active}</b></span>
              <span>{t("miArchived")}: <b className="text-foreground">{plan.counts.archived}</b></span>
              <span>{t("miControlsDiffer")}: <b className="text-foreground">{plan.counts.controlsSavedDiffer}</b></span>
              <span>{t("miLinksDiffer")}: <b className="text-foreground">{plan.counts.linksSavedDiffer}</b></span>
            </p>
            {plan.repeated.length > 0 && (
              <details data-testid="matrix-repeated">
                <summary className="cursor-pointer">{t("miRepeated")}: <b>{plan.repeated.length}</b></summary>
                <p className="mt-1 text-xs text-muted-foreground">{plan.repeated.map((r) => `${t("row")} ${r.row}: ${r.code} → ${r.as}`).join(" · ")}</p>
              </details>
            )}
          </section>

          {plan.unmatched.length > 0 && (
            <section className="space-y-3 rounded border bg-card p-4 text-sm">
              <h2 className="text-lg">{t("miMapTitle")} ({plan.unmatched.length})</h2>
              <p className="text-muted-foreground">{t("miMapHint")}</p>
              <div className="max-h-[32rem] overflow-auto rounded border">
                <table className="w-full text-sm" data-testid="matrix-mapping">
                  <thead className="sticky top-0 bg-muted text-left text-muted-foreground"><tr><th className={th}>{t("eventType")}</th><th className={th}>{t("miSource")}</th><th className={th}>{t("navRisks")}</th><th className={th}>{t("closest")}</th><th className={th}>{t("miMapTo")}</th></tr></thead>
                  <tbody>
                    {plan.unmatched.map((u) => (
                      <tr key={u.key} className="border-t" data-testid="mapping-row">
                        <td className={td}>{t(KIND_LABEL[u.kind])}</td>
                        <td className={`${td} max-w-xs break-words`}>{u.source}</td>
                        <td className={td}>{u.count}</td>
                        <td className={`${td} max-w-xs`}>
                          {u.closest ? <button type="button" className="text-left text-primary underline-offset-4 hover:underline" title={t("miUseClosest")} onClick={() => setEdits({ ...edits, [u.key]: u.closest?.id ?? "" })}>{u.closest.label}</button> : "—"}
                        </td>
                        <td className={td}>
                          <select className={sel} aria-label={`${t("miMapTo")}: ${u.source}`} value={u.target ?? ""} onChange={(e) => setEdits({ ...edits, [u.key]: e.target.value })}>
                            <option value="">{t("miLeaveEmpty")}</option>
                            {options[u.kind].map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section className="space-y-3 rounded border bg-card p-4 text-sm">
            {preview && summary(preview.result)}
            {allSkipped.length > 0 && (
              <div>
                <p className="mb-1 font-medium">{t("skipRowsTitle")} ({allSkipped.length})</p>
                <div className="max-h-64 overflow-auto rounded border">
                  <table className="w-full text-sm" data-testid="matrix-skipped">
                    <thead className="sticky top-0 bg-muted text-left text-muted-foreground"><tr><th className={th}>{t("miSheet")}</th><th className={th}>{t("row")}</th><th className={th}>{t("code")}</th><th className={th}>{t("reason")}</th><th className={th}>{t("value")}</th></tr></thead>
                    <tbody>
                      {allSkipped.map((s, k) => <tr key={k} className="border-t"><td className={td}>{t(`miSheet_${s.sheet}`)}</td><td className={td}>{s.row}</td><td className={td}>{s.code}</td><td className={td}>{skipText(s)}</td><td className={`${td} break-words`}>{s.value ?? ""}</td></tr>)}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            {stale && <p className="text-destructive">{t("miStale")}</p>}
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant={preview && !stale ? "outline" : "default"} disabled={busy} onClick={showPreview}>{t("miPreview")}</Button>
              {preview && !stale && <Button type="button" disabled={busy} onClick={confirmImport}>{t("confirmImport")}</Button>}
              <Button type="button" variant="ghost" disabled={busy} onClick={() => { setSheets([]); setUnknown([]); setPreview(null); }}>{t("cancel")}</Button>
            </div>
          </section>
        </>
      )}
      <Comparison />
      <Imports />
    </div>
  );
}

/** For each active risk that came from the matrix: the bank's inherent and residual result next to the app's. */
function Comparison() {
  const { t, loc } = useI18n();
  const { data: ref } = useSuspenseQuery(refQuery);
  const { data: risks } = useQuery(risksQuery);
  const [onlyDiff, setOnlyDiff] = useState(false);
  const rows = (risks ?? []).flatMap((r) => {
    const src = rec(r.import_source);
    if (!r.import_source || !r.external_code) return [];
    const { s, scale } = scoreOf(ref, r);
    const their = (k: string) => (typeof src[k] === "string" ? String(src[k]) : "");
    const name = (k: Parameters<typeof levelDef>[1]) => loc(levelDef(scale, k).name);
    return [{
      id: r.id, code: r.external_code, type: loc(ref.riskTypes.find((x) => x.id === r.risk_type_id)?.name) || "—", risk: r.risk,
      theirInherent: their("inherent"), inherent: name(s.inherentLevel), inherentOk: matchLevel(their("inherent"), scale) === s.inherentLevel,
      theirResidual: their("residual"), residual: name(s.residualLevel), residualOk: matchLevel(their("residual"), scale) === s.residualLevel,
    }];
  }).sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }));
  if (rows.length === 0) return null;
  const types = [...new Set(rows.map((r) => r.type))];
  const shown = rows.filter((r) => !onlyDiff || !r.inherentOk || !r.residualOk);
  const mark = (ok: boolean) => (ok ? "✓" : "✗");
  const exportCsv = () => download("comparacion-matriz.csv", [
    [t("bankCode"), t("riskType"), t("risk"), `${t("inherent")} (${t("miTheirs")})`, `${t("inherent")} (${t("miOurs")})`, `${t("inherent")}: ${t("miMatch")}`, `${t("residual")} (${t("miTheirs")})`, `${t("residual")} (${t("miOurs")})`, `${t("residual")}: ${t("miMatch")}`],
    ...rows.map((r) => [r.code, r.type, r.risk, r.theirInherent, r.inherent, r.inherentOk ? t("yesWord") : t("noWord"), r.theirResidual, r.residual, r.residualOk ? t("yesWord") : t("noWord")]),
  ]);
  return (
    <section className="space-y-3 rounded border bg-card p-4 text-sm" data-testid="matrix-report">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg">{t("miReport")}</h2>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2"><input type="checkbox" checked={onlyDiff} onChange={(e) => setOnlyDiff(e.target.checked)} />{t("miOnlyDiff")}</label>
          <Button type="button" variant="outline" size="sm" onClick={exportCsv}>{t("exportCsv")}</Button>
        </div>
      </div>
      <p className="text-muted-foreground">{t("miReportHint")}</p>
      <ul className="space-y-0.5 font-medium" data-testid="matrix-report-totals">
        {types.map((type) => {
          const of = rows.filter((r) => r.type === type);
          return <li key={type}>{type} — {t("inherent")}: {of.filter((r) => r.inherentOk).length}/{of.length} · {t("residual")}: {of.filter((r) => r.residualOk).length}/{of.length}</li>;
        })}
      </ul>
      <div className="max-h-[28rem] overflow-auto rounded border">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-muted text-left text-muted-foreground">
            <tr><th className={th}>{t("bankCode")}</th><th className={th}>{t("risk")}</th><th className={th}>{t("inherent")} ({t("miTheirs")})</th><th className={th}>{t("inherent")} ({t("miOurs")})</th><th className={th}>{t("residual")} ({t("miTheirs")})</th><th className={th}>{t("residual")} ({t("miOurs")})</th></tr>
          </thead>
          <tbody>
            {shown.length === 0 && <tr><td colSpan={6} className="px-2 py-4 text-center text-muted-foreground">{t("none")}</td></tr>}
            {shown.slice(0, 300).map((r) => (
              <tr key={r.id} className="border-t" data-testid="report-row">
                <td className={`${td} whitespace-nowrap`}><Link to="/riesgos/$riskId" params={{ riskId: r.id }} className="text-primary underline-offset-4 hover:underline">{r.code}</Link></td>
                <td className={`${td} max-w-sm truncate`}>{r.risk}</td>
                <td className={td}>{r.theirInherent || t("miNoData")}</td><td className={`${td} ${r.inherentOk ? "" : "font-semibold text-destructive"}`}>{mark(r.inherentOk)} {r.inherent}</td>
                <td className={td}>{r.theirResidual || t("miNoData")}</td><td className={`${td} ${r.residualOk ? "" : "font-semibold text-destructive"}`}>{mark(r.residualOk)} {r.residual}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {shown.length > 300 && <p className="text-xs text-muted-foreground">{t("showing")} 300 / {shown.length}</p>}
    </section>
  );
}

/** The latest imports, each undoable for 24 hours while nothing it touched has changed. */
function Imports() {
  const { t } = useI18n();
  const qc = useQueryClient();
  const { data: imports } = useQuery(matrixImportsQuery);
  const [busy, setBusy] = useState(false);
  if (!imports || imports.length === 0) return null;

  async function undo(id: string) {
    if (!confirm(t("miUndoConfirm"))) return;
    setBusy(true);
    const { error } = await supabase.rpc("undo_matrix_import", { p_import: id });
    setBusy(false);
    if (error) {
      toast.error(error.message === "changed since the import" ? t("miUndoChanged") : error.message === "undo period is over" ? t("miUndoLate") : error.message);
      return;
    }
    toast.success(t("miUndoDone"));
    await qc.invalidateQueries();
  }
  const line = (label: string, v: unknown) => { const c = counts(v); return `${label}: +${c.inserted} / ~${c.updated} / =${c.unchanged}`; };
  return (
    <section className="space-y-3 rounded border bg-card p-4 text-sm" data-testid="matrix-imports">
      <h2 className="text-lg">{t("miImports")}</h2>
      <ul className="divide-y">
        {imports.map((m) => {
          const s = rec(m.summary);
          const fresh = Date.now() - new Date(m.created_at).getTime() < 24 * 3600 * 1000;
          return (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-2" data-testid="matrix-import-row">
              <div className="min-w-0">
                <p className="font-medium break-words">{m.file_name}</p>
                <p className="text-xs text-muted-foreground">{new Date(m.created_at).toLocaleString()}{m.created_by_name ? ` · ${m.created_by_name}` : ""}</p>
                <p className="text-xs text-muted-foreground">{line(t("miSheet_risks"), s["risks"])} · {line(t("miSheet_controls"), s["controls"])} · {line(t("miSheet_links"), s["links"])}</p>
              </div>
              {m.undone_at ? <span className="rounded border border-dashed px-2 py-0.5 text-xs text-muted-foreground">{t("miUndone")}{m.undone_by_name ? ` · ${m.undone_by_name}` : ""}</span>
                : fresh ? <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => undo(m.id)}>{t("miUndo")}</Button> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
