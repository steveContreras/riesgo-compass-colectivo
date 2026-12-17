import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, Shield, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { cellLevel, type ScaleSet } from "@/lib/scoring";
import { levelStyle } from "./LevelBadge";

export type HeatItem = {
  id: string;
  code: number | null;
  title: string;
  /** Probability and severity levels, 1-5. */
  prob: number;
  sev: number;
  controls: Array<{ code: string | null; name: string; strength: number }>;
};
export type HeatView = "count" | "codes";

const codeOf = (i: HeatItem) => (i.code ? `R${i.code}` : "R?");
const LEVELS = [1, 2, 3, 4, 5];

/** The company's 5×5 grid with its own colours: probability on the vertical axis, severity on the horizontal one. */
export function HeatMap({ items, scale, view = "count" }: { items: HeatItem[]; scale: ScaleSet; view?: HeatView }) {
  const { t, loc } = useI18n();
  const [sel, setSel] = useState<string | null>(null);
  const byCell = new Map<string, HeatItem[]>();
  for (const it of items) {
    const k = `${it.prob}-${it.sev}`;
    byCell.set(k, [...(byCell.get(k) ?? []), it]);
  }
  for (const list of byCell.values()) list.sort((a, b) => (a.code ?? 0) - (b.code ?? 0));
  const selected = sel ? byCell.get(sel) ?? [] : [];

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <div className="flex items-center">
          <span className="-rotate-90 text-xs font-medium text-muted-foreground whitespace-nowrap">{t("probability")}</span>
        </div>
        <div className="flex-1">
          <div className="grid grid-cols-[1.5rem_repeat(5,minmax(0,1fr))] gap-1">
            {[...LEVELS].reverse().map((prob) => (
              <div key={prob} className="contents">
                <div className="flex items-center justify-center text-xs text-muted-foreground" title={loc(scale.probability[prob - 1]?.name)}>{prob}</div>
                {LEVELS.map((sev) => {
                  const k = `${prob}-${sev}`;
                  const list = byCell.get(k) ?? [];
                  const n = list.length;
                  const ctl = list.reduce((s, i) => s + i.controls.length, 0);
                  const bare = list.filter((i) => i.controls.length === 0).length;
                  const level = cellLevel(scale, prob, sev);
                  return (
                    <button
                      type="button"
                      key={sev}
                      data-testid={`cell-${prob}-${sev}`}
                      data-level={level}
                      disabled={n === 0}
                      onClick={() => setSel(sel === k ? null : k)}
                      style={levelStyle(scale, level)}
                      className={cn(
                        "flex min-h-16 flex-col items-center justify-center gap-1 rounded p-1 text-left transition-shadow",
                        n > 0 && "cursor-pointer hover:ring-2 hover:ring-foreground/40",
                        sel === k && "ring-3 ring-foreground",
                      )}
                    >
                      {n > 0 && view === "count" && (
                        <>
                          <span className="text-lg font-semibold leading-none">{n}</span>
                          <span className="flex items-center gap-1 text-[10px] font-medium opacity-90">
                            <Shield className="size-3" />{ctl}
                            {bare > 0 && <><AlertTriangle className="ml-1 size-3" />{bare}</>}
                          </span>
                        </>
                      )}
                      {n > 0 && view === "codes" && (
                        <span className="flex flex-wrap justify-center gap-0.5">
                          {list.map((i) => (
                            <span
                              key={i.id}
                              title={`${codeOf(i)} · ${i.title}\n${t("controls")}: ${i.controls.length}${i.controls.map((c) => `\n• ${c.name}`).join("")}`}
                              className={cn(
                                "inline-flex items-center gap-0.5 rounded bg-background/85 px-1 py-px text-[10px] font-semibold text-foreground",
                                i.controls.length === 0 && "outline-1 outline-dashed outline-destructive",
                              )}
                            >
                              {codeOf(i)}
                              {i.controls.length === 0 ? <AlertTriangle className="size-2.5 text-destructive" /> : <span className="font-normal opacity-70">·{i.controls.length}</span>}
                            </span>
                          ))}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
            <div />
            {LEVELS.map((s) => (
              <div key={s} className="text-center text-xs text-muted-foreground" title={loc(scale.severityNames[s - 1])}>{s}</div>
            ))}
          </div>
          <p className="mt-1 text-center text-xs font-medium text-muted-foreground">{t("severity")}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2 text-xs" data-testid="heat-legend">
        {scale.levels.map((l) => <span key={l.key} className="rounded px-2 py-0.5 font-medium" style={levelStyle(scale, l.key)}>{loc(l.name)}</span>)}
      </div>

      {sel && selected.length > 0 ? (
        <div className="rounded border bg-card p-3" data-testid="cell-inspector">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-semibold">{t("cellRisks")} ({t("probability")} {sel.split("-")[0]} × {t("severity")} {sel.split("-")[1]})</p>
            <button type="button" aria-label={t("close")} onClick={() => setSel(null)} className="rounded p-1 hover:bg-muted"><X className="size-4" /></button>
          </div>
          <ul className="divide-y text-sm">
            {selected.map((i) => (
              <li key={i.id} className="py-2">
                <Link to="/riesgos/$riskId" params={{ riskId: i.id }} className="font-medium hover:underline">
                  <span className="mr-2 rounded bg-muted px-1.5 py-0.5 text-xs">{codeOf(i)}</span>{i.title}
                </Link>
                {i.controls.length === 0 ? (
                  <p className="mt-1 flex items-center gap-1 text-xs text-destructive"><AlertTriangle className="size-3" />{t("noControls")}</p>
                ) : (
                  <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                    {i.controls.map((c, idx) => (
                      <li key={idx} className="flex items-start gap-1">
                        <Shield className="mt-0.5 size-3 shrink-0" />
                        <span className="min-w-0">{c.code ? `${c.code} · ` : ""}{c.name} — {t("strength")}: {Math.round(c.strength * 100)}%</span>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">{t("cellHint")}</p>
      )}
    </div>
  );
}
