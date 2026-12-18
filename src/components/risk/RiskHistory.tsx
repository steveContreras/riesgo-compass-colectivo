import { useState } from "react";
import type { Tables } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useI18n, type TKey } from "@/lib/i18n";
import { levelDef, parseSnapshot, pct, scoreSnapshot } from "@/lib/scoring";
import { legacyScore } from "@/lib/legacyScoring";

const SIMPLE = ["area", "process", "category", "activity", "risk", "cause", "consequence", "probability"] as const;
const STATUSES = ["borrador", "enviado", "validado"];
/** Catalog fields the database logs by name: history field → label. */
const NAMED: Record<string, TKey> = { management_unit: "unit", risk_type: "riskType", event_type: "eventTypeWord", factor: "factor", business_line: "businessLine", external_code: "bankCode" };
const TREATMENTS = ["evitar", "mitigar", "compartir", "aceptar"];
const rec = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** Change history of a risk, newest first: who, why and what changed field by field. `changes` must already be sorted. */
export function RiskHistory({ changes }: { changes: Tables<"risk_changes">[] }) {
  const { t, loc, money } = useI18n();
  const [all, setAll] = useState(false);
  const shown = all ? changes : changes.slice(0, 5);

  const val = (v: unknown) => (v == null || v === "" ? "—" : typeof v === "object" ? loc(v) || "—" : String(v));
  const low = (k: TKey) => t(k).toLowerCase();

  /** A change to a shared control, logged on every risk that uses it. */
  function controlEdit(d: Record<string, unknown>): string {
    const TEXT: Record<string, TKey> = { code: "code", name: "name", description: "description", supervisor: "supervisor", management_unit: "unit" };
    const yn = (v: unknown) => (v ? t("yesWord") : t("noWord"));
    const parts = (Array.isArray(d["changes"]) ? d["changes"] : []).flatMap((raw) => {
      const c = rec(raw);
      const key = c?.["key"];
      if (!c || typeof key !== "string") return [];
      const text = TEXT[key];
      if (text) return [`${t(text)}: ${val(c["old"])} → ${val(c["new"])}`];
      if (key === "active") return [`${t("activeWord")}: ${yn(c["old"])} → ${yn(c["new"])}`];
      if (key.startsWith("e_")) return [`${t(`c_${key}` as TKey)} ${yn(c["old"])} → ${yn(c["new"])}`];
      const opt = (v: unknown) => `${val(v)} ${t(`c_${key}_${String(v)}` as TKey) ?? ""}`.trim();
      return [key.startsWith("mit_") ? `${t(`c_${key}` as TKey)}: ${val(c["old"])} → ${val(c["new"])}` : `${t(`c_${key}` as TKey)}: ${opt(c["old"])} → ${opt(c["new"])}`];
    });
    return `${t("ctlChanged")}: ${val(d["code"] ?? d["name"])} (${parts.join(", ")})`;
  }

  function controlLine(o: Record<string, unknown> | null, n: Record<string, unknown> | null): string {
    // Since the control catalog, a risk's history records links: the control's code and name.
    const linkName = (c: Record<string, unknown>) => [c["code"], c["name"]].filter((x) => typeof x === "string" && x).join(" · ");
    if ((n ?? o) && typeof (n ?? o)?.["name"] === "string") return n ? `${t("ctlLinked")}: ${linkName(n)}` : o ? `${t("ctlUnlinked")}: ${linkName(o)}` : "";
    const cost = (c: Record<string, unknown>) => (typeof c["annual_cost"] === "number" ? money(c["annual_cost"]) : "—");
    if (n && !o) {
      const extra = typeof n["annual_cost"] === "number" ? `, ${t("cost")} ${cost(n)}` : "";
      return `${t("ctlAdded")}: ${val(n["description"])} (${low("design")} ${val(n["design"])}, ${low("effectiveness")} ${val(n["effectiveness"])}${extra})`;
    }
    if (o && !n) return `${t("ctlRemoved")}: ${val(o["description"])}`;
    if (!o || !n) return "";
    const diffs: string[] = [];
    if (o["description"] !== n["description"]) diffs.push(`${t("descriptionWord")}: ${val(o["description"])} → ${val(n["description"])}`);
    if (o["design"] !== n["design"]) diffs.push(`${low("design")} ${val(o["design"])} → ${val(n["design"])}`);
    if (o["effectiveness"] !== n["effectiveness"]) diffs.push(`${low("effectiveness")} ${val(o["effectiveness"])} → ${val(n["effectiveness"])}`);
    if (o["annual_cost"] !== n["annual_cost"]) diffs.push(`${t("cost")} ${cost(o)} → ${cost(n)}`);
    return `${t("ctlChanged")}: ${val(n["description"])} (${diffs.join(", ")})`;
  }

  function lines(details: unknown): string[] {
    if (!Array.isArray(details)) return [];
    return details.flatMap((raw) => {
      const d = rec(raw);
      const field = d?.["field"];
      if (!d || typeof field !== "string") return [];
      const simple = SIMPLE.find((f) => f === field);
      if (simple) return [`${t(simple)}: ${val(d["old"])} → ${val(d["new"])}`];
      if (field === "impact") return [`${t("impact")} ${loc(d["label"]).toLowerCase()}: ${val(d["old"])} → ${val(d["new"])}`];
      if (field === "status") {
        const st = (v: unknown) => (typeof v === "string" && STATUSES.includes(v) ? t(`status_${v}` as TKey) : val(v));
        return [`${t("status")}: ${st(d["old"])} → ${st(d["new"])}`];
      }
      const named = NAMED[field];
      if (named) return [`${t(named)}: ${val(d["old"])} → ${val(d["new"])}`];
      if (field === "treatment") {
        const tr = (v: unknown) => (typeof v === "string" && TREATMENTS.includes(v) ? t(`treatment_${v}` as TKey) : val(v));
        return [`${t("treatment")}: ${tr(d["old"])} → ${tr(d["new"])}`];
      }
      if (field === "archive_reason") {
        if (d["new"] === "unificado") return [`${t("archiveReason")}: ${t("mergedInto")} ${val(d["merged_new"])}`];
        return d["new"] === "eliminado" ? [`${t("archiveReason")}: ${t("reason_eliminado")}`] : [];
      }
      if (field === "assigned") {
        if (d["new"] == null) return [`${t("assignRemoved")}: ${val(d["old"])}`];
        if (d["old"] == null) return [d["new"] === d["by"] ? `${t("takenBy")} ${val(d["new"])}` : `${t("assignedTo")} ${val(d["new"])}`];
        return [`${t("reassignedWord")}: ${val(d["old"])} → ${val(d["new"])}`];
      }
      if (field === "archived") return [d["new"] ? t("archived") : t("restored")];
      if (field === "control_edit") return [controlEdit(d)];
      if (field === "control_migrated") return [t("ctlMigrated")];
      if (field === "import_source") return [t("origData")];
      if (field === "coverage") {
        // The coverage saved from the bank's matrix on one link: set or changed by an import, or replaced by the calculation.
        const cov = (f: unknown, i: unknown) => [typeof f === "number" ? `${t("cdcF")} ${pct(f * 100)}` : "", typeof i === "number" ? `${t("cdcI")} ${pct(i * 100)}` : ""].filter(Boolean).join(" · ") || t("calculatedWord");
        return [`${t("savedCoverage")} · ${val(d["code"] ?? d["name"])}: ${cov(d["old_f"], d["old_i"])} → ${cov(d["new_f"], d["new_i"])}`];
      }
      if (field === "control") {
        const line = controlLine(rec(d["old"]), rec(d["new"]));
        return line ? [line] : [];
      }
      return [];
    });
  }

  return (
    <Card>
      <CardHeader><CardTitle className="text-lg">{t("history")}</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm" data-testid="risk-history">
        {changes.length === 0 && <p className="text-muted-foreground">{t("none")}</p>}
        {shown.map((c) => {
          const detail = lines(c.details);
          const snap = parseSnapshot(c.snapshot);
          const score = snap?.kind === "bank" ? scoreSnapshot(snap.snap) : null;
          const old = snap?.kind === "legacy" ? legacyScore(snap.snap) : null;
          const lvl = (k: Parameters<typeof levelDef>[1]) => (snap?.kind === "bank" ? loc(levelDef(snap.snap.scale, k).name) : "");
          return (
            <div key={c.id} data-testid="history-entry" className="border-t pt-3 first:border-0 first:pt-0">
              <p className="text-xs text-muted-foreground">{new Date(c.created_at).toLocaleString()}{c.changed_by_name ? ` · ${c.changed_by_name}` : ""}</p>
              <p className="font-medium">{c.reason}</p>
              {detail.length > 0 ? (
                <ul className="mt-1 space-y-0.5 text-muted-foreground">{detail.map((l, k) => <li key={k} className="break-words">{l}</li>)}</ul>
              ) : c.summary ? <p className="mt-1 text-muted-foreground">{c.summary}</p> : null}
              {score && (
                <p className="mt-1 rounded bg-muted px-2 py-1 text-xs" data-testid="validated-score">
                  {t("validatedScore")}: {low("inherent")} {lvl(score.inherentLevel)} (P {pct(score.probabilityPct)} · S {pct(score.severityPct)}) · {low("residual")} {lvl(score.residualLevel)} (P {pct(score.residualProbabilityPct)} · S {pct(score.residualSeverityPct)})
                </p>
              )}
              {old && (
                <p className="mt-1 rounded bg-muted px-2 py-1 text-xs" data-testid="validated-score-old">
                  <span className="mr-1 rounded border border-dashed px-1">{t("oldMethod")}</span>
                  {t("validatedScore")}: {low("inherent")} {old.inherent.toFixed(1)} ({t(`level_${old.inherentLevel}`)}) · {low("residual")} {old.residual.toFixed(1)} ({t(`level_${old.residualLevel}`)})
                </p>
              )}
            </div>
          );
        })}
        {changes.length > 5 && <Button variant="outline" size="sm" onClick={() => setAll(!all)}>{all ? t("histShowLess") : t("histShowAll")}</Button>}
      </CardContent>
    </Card>
  );
}
