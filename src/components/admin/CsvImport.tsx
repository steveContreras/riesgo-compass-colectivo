import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Upload } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useI18n, type TKey } from "@/lib/i18n";
import { buildRows, parseCsv, type ImportSpec } from "@/lib/catalogs";

type Skip = { row: number; reason: string; value?: string; closest?: string };
type Result = { inserted: number; updated: number; unchanged: number; skipped: Skip[] };
type Parsed = ReturnType<typeof buildRows> & { headers: string[]; fileName: string };

const num = (v: unknown) => (typeof v === "number" ? v : 0);
function asResult(v: unknown): Result {
  const o = v && typeof v === "object" ? (v as Record<string, unknown>) : {};
  const skipped = Array.isArray(o["skipped"]) ? o["skipped"] : [];
  return {
    inserted: num(o["inserted"]), updated: num(o["updated"]), unchanged: num(o["unchanged"]),
    skipped: skipped.flatMap((s) => {
      const r = s && typeof s === "object" ? (s as Record<string, unknown>) : null;
      if (!r || typeof r["reason"] !== "string") return [];
      return [{
        row: num(r["row"]), reason: r["reason"],
        ...(typeof r["value"] === "string" ? { value: r["value"] } : {}), ...(typeof r["closest"] === "string" ? { closest: r["closest"] } : {}),
      }];
    }),
  };
}

/**
 * "Importar CSV" for one catalog: pick a file, see how its columns were matched and what the import will do
 * (the database runs it as a dry run), then confirm. Nothing is written before the confirmation.
 */
export function CsvImport({ spec }: { spec: ImportSpec }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [preview, setPreview] = useState<Result | null>(null);
  const [done, setDone] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const name = t(spec.title);

  const run = async (rows: Record<string, string>[], dry: boolean) => {
    const { data, error } = await supabase.rpc(spec.rpc, { p_rows: rows, p_dry_run: dry });
    if (error) { toast.error(error.message); return null; }
    return asResult(data);
  };

  async function onFile(file: File | undefined) {
    if (!file) return;
    setDone(null); setPreview(null); setParsed(null);
    const table = parseCsv(await file.text());
    if (table.length < 2) { toast.error(t("importEmpty")); return; }
    const built = { ...buildRows(table, spec), headers: table[0] ?? [], fileName: file.name };
    setParsed(built);
    if (built.missing.length > 0) return;
    setBusy(true);
    setPreview(await run(built.rows, true));
    setBusy(false);
  }

  async function confirm() {
    if (!parsed) return;
    setBusy(true);
    const res = await run(parsed.rows, false);
    setBusy(false);
    if (!res) return;
    setDone(res); setParsed(null); setPreview(null);
    toast.success(t("importDone"));
    await qc.invalidateQueries();
  }

  const reasonText = (s: Skip) => {
    const key = `skip_${s.reason}`;
    return key in ({ skip_unit_required: 1, skip_name_required: 1, skip_unit_not_found: 1, skip_department_not_found: 1, skip_department_not_in_unit: 1, skip_level1_required: 1, skip_level1_not_found: 1, skip_level2_required: 1, skip_level2_name_required: 1, skip_level3_name_required: 1 })
      ? t(key as TKey) : s.reason;
  };
  const counts = (r: Result) => (
    <p className="flex flex-wrap gap-x-4 gap-y-1" data-testid="import-counts">
      <span>{t("willInsert")}: <b>{r.inserted}</b></span><span>{t("willUpdate")}: <b>{r.updated}</b></span>
      <span>{t("unchanged")}: <b>{r.unchanged}</b></span><span>{t("skipped")}: <b>{r.skipped.length}</b></span>
    </p>
  );

  return (
    <div className="space-y-3 rounded border bg-card p-3 text-sm" data-testid={`import-${spec.rpc}`}>
      <div className="flex flex-wrap items-center gap-3">
        <input ref={input} type="file" accept=".csv,text/csv" className="hidden" aria-label={`${t("importCsv")}: ${name}`}
          onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
        <Button type="button" variant="outline" disabled={busy} onClick={() => input.current?.click()}><Upload />{t("importCsv")}</Button>
        <p className="min-w-0 text-muted-foreground">
          {t("expectedCols")}: {spec.columns.map((c) => <code key={c.field} className="mr-2">{c.header}{c.required ? "*" : ""}</code>)}
        </p>
      </div>
      <p className="text-xs text-muted-foreground">{t("csvHint")}</p>
      {done && <div className="rounded bg-muted p-2"><p className="font-medium">{t("importDone")}</p>{counts(done)}</div>}
      {parsed && (
        <div className="space-y-3 border-t pt-3" data-testid="import-preview">
          <p className="font-medium">{t("preview")}: {parsed.fileName} ({parsed.rows.length})</p>
          <table className="text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="pr-6 font-normal">{t("expectedCols")}</th><th className="font-normal">{t("fileColumn")}</th></tr></thead>
            <tbody>
              {spec.columns.map((c) => {
                const i = parsed.mapping[c.field] ?? -1;
                return <tr key={c.field}><td className="pr-6"><code>{c.header}{c.required ? "*" : ""}</code></td><td className={i < 0 && c.required ? "text-destructive" : ""}>{i >= 0 ? parsed.headers[i] : t("colMissing")}</td></tr>;
              })}
            </tbody>
          </table>
          {parsed.missing.length > 0 && <p className="text-destructive">{t("missingCols")} ({parsed.missing.join(", ")})</p>}
          {preview && (
            <>
              {counts(preview)}
              {preview.skipped.length > 0 && (
                <div className="max-h-64 overflow-auto rounded border">
                  <table className="w-full text-sm" data-testid="import-skipped">
                    <thead className="bg-muted text-left text-muted-foreground"><tr><th className="px-2 py-1 font-medium">{t("row")}</th><th className="px-2 py-1 font-medium">{t("reason")}</th><th className="px-2 py-1 font-medium">{t("value")}</th><th className="px-2 py-1 font-medium">{t("closest")}</th></tr></thead>
                    <tbody>
                      {preview.skipped.map((s) => (
                        <tr key={s.row} className="border-t"><td className="px-2 py-1">{parsed.lines[s.row - 1] ?? s.row}</td><td className="px-2 py-1">{reasonText(s)}</td><td className="px-2 py-1">{s.value ?? ""}</td><td className="px-2 py-1">{s.closest ?? ""}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              <div className="overflow-x-auto">
                <p className="mb-1 text-xs text-muted-foreground">{t("firstRows")}</p>
                <table className="text-xs">
                  <tbody>
                    {parsed.rows.slice(0, 5).map((r, k) => <tr key={k} className="border-t">{spec.columns.map((c) => <td key={c.field} className="px-2 py-1">{r[c.field] ?? ""}</td>)}</tr>)}
                  </tbody>
                </table>
              </div>
            </>
          )}
          <div className="flex gap-2">
            {preview && <Button type="button" disabled={busy} onClick={confirm}>{t("confirmImport")}</Button>}
            <Button type="button" variant="ghost" onClick={() => { setParsed(null); setPreview(null); }}>{t("cancel")}</Button>
          </div>
        </div>
      )}
    </div>
  );
}
