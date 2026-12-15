import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { AlertTriangle, Shield, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { levelOf } from "@/lib/scoring";
import { levelBg } from "./LevelBadge";

export type HeatItem = {
  id: string;
  code: number | null;
  title: string;
  prob: number;
  imp: number;
  controls: Array<{ description: string; design: number; effectiveness: number }>;
};
export type HeatView = "count" | "codes";

const codeOf = (i: HeatItem) => (i.code ? `R${i.code}` : "R?");

export function HeatMap({ items, view = "count" }: { items: HeatItem[]; view?: HeatView }) {
  const { t } = useI18n();
  const [sel, setSel] = useState<string | null>(null);
  const byCell = new Map<string, HeatItem[]>();
  for (const it of items) {
    const k = `${it.prob}-${it.imp}`;
    byCell.set(k, [...(byCell.get(k) ?? []), it]);
  }
  for (const list of byCell.values()) list.sort((a, b) => (a.code ?? 0) - (b.code ?? 0));
  const selected = sel ? byCell.get(sel) ?? [] : [];

  return (
    <div className="space-y-3">
      <div className="flex gap-2">
        <div className="flex items-center">
          <span className="-rotate-90 text-xs font-medium text-muted-foreground whitespace-nowrap">{t("impact")}</span>
        </div>
        <div className="flex-1">
          <div className="grid grid-cols-[1.5rem_repeat(5,minmax(0,1fr))] gap-1">
            {[5, 4, 3, 2, 1].map((imp) => (
              <div key={imp} className="contents">
                <div className="flex items-center justify-center text-xs text-muted-foreground">{imp}</div>
                {[1, 2, 3, 4, 5].map((prob) => {
                  const k = `${prob}-${imp}`;
                  const list = byCell.get(k) ?? [];
                  const n = list.length;
                  const ctl = list.reduce((s, i) => s + i.controls.length, 0);
                  const bare = list.filter((i) => i.controls.length === 0).length;
                  return (
                    <button
                      type="button"
                      key={prob}
                      data-testid={`cell-${prob}-${imp}`}
                      disabled={n === 0}
                      onClick={() => setSel(sel === k ? null : k)}
                      className={cn(
                        "flex min-h-16 flex-col items-center justify-center gap-1 rounded p-1 text-left transition-shadow",
                        levelBg[levelOf(prob * imp)],
                        n === 0 ? "opacity-35" : "cursor-pointer hover:ring-2 hover:ring-foreground/40",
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
                              title={`${codeOf(i)} · ${i.title}\n${t("controls")}: ${i.controls.length}${i.controls.map((c) => `\n• ${c.description}`).join("")}`}
                              className={cn(
                                "inline-flex items-center gap-0.5 rounded bg-background/85 px-1 py-px text-[10px] font-semibold text-foreground",
                                i.controls.length === 0 && "outline-1 outline-dashed outline-level-critico",
                              )}
                            >
                              {codeOf(i)}
                              {i.controls.length === 0 ? <AlertTriangle className="size-2.5 text-level-critico" /> : <span className="font-normal opacity-70">·{i.controls.length}</span>}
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
            {[1, 2, 3, 4, 5].map((p) => (
              <div key={p} className="text-center text-xs text-muted-foreground">{p}</div>
            ))}
          </div>
          <p className="mt-1 text-center text-xs font-medium text-muted-foreground">{t("probability")}</p>
        </div>
      </div>

      {sel && selected.length > 0 ? (
        <div className="rounded border bg-card p-3" data-testid="cell-inspector">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm font-semibold">{t("cellRisks")} ({t("probability")} {sel.split("-")[0]} × {t("impact")} {sel.split("-")[1]})</p>
            <button type="button" aria-label={t("close")} onClick={() => setSel(null)} className="rounded p-1 hover:bg-muted"><X className="size-4" /></button>
          </div>
          <ul className="divide-y text-sm">
            {selected.map((i) => (
              <li key={i.id} className="py-2">
                <Link to="/riesgos/$riskId" params={{ riskId: i.id }} className="font-medium hover:underline">
                  <span className="mr-2 rounded bg-muted px-1.5 py-0.5 text-xs">{codeOf(i)}</span>{i.title}
                </Link>
                {i.controls.length === 0 ? (
                  <p className="mt-1 flex items-center gap-1 text-xs text-level-critico"><AlertTriangle className="size-3" />{t("noControls")}</p>
                ) : (
                  <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                    {i.controls.map((c, idx) => (
                      <li key={idx} className="flex items-start gap-1">
                        <Shield className="mt-0.5 size-3 shrink-0" />
                        <span className="min-w-0">{c.description} — {t("design")}: {t(`q_${c.design}` as "q_1")}, {t("effectiveness")}: {t(`q_${c.effectiveness}` as "q_1")}</span>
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
