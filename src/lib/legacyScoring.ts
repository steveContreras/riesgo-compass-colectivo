// The placeholder method used before the bank's own. Kept only to show the score of risks validated with it ("Método anterior").
export type LegacyLevel = "bajo" | "medio" | "alto" | "critico";
type Weight = { id: string; weight: number };
type Control = { design: number; effectiveness: number };
export type LegacySnapshot = { probability: number; impacts: Record<string, number>; controls: Control[]; impact_weights: Weight[] };

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const rec = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

export function legacyLevelOf(score: number): LegacyLevel {
  if (score >= 15) return "critico";
  if (score >= 10) return "alto";
  if (score >= 5) return "medio";
  return "bajo";
}

/** Reads a snapshot stored by the previous method; null when the value is not one. */
export function parseLegacySnapshot(v: unknown): LegacySnapshot | null {
  const o = rec(v);
  const probability = num(o?.["probability"]);
  const weights = o?.["impact_weights"];
  if (!o || probability === null || !Array.isArray(weights)) return null;
  const impacts: Record<string, number> = {};
  for (const [k, n] of Object.entries(rec(o["impacts"]) ?? {})) if (typeof n === "number") impacts[k] = n;
  const controls = (Array.isArray(o["controls"]) ? o["controls"] : []).flatMap((c) => {
    const design = num(rec(c)?.["design"]);
    const effectiveness = num(rec(c)?.["effectiveness"]);
    return design === null || effectiveness === null ? [] : [{ design, effectiveness }];
  });
  const impact_weights = weights.flatMap((w) => {
    const id = rec(w)?.["id"];
    const weight = num(rec(w)?.["weight"]);
    return typeof id === "string" && weight !== null ? [{ id, weight }] : [];
  });
  return { probability, impacts, controls, impact_weights };
}

/** Probability × weighted 1-5 impact; each control removed up to 75% of the probability. */
export function legacyScore(s: LegacySnapshot) {
  const total = s.impact_weights.reduce((t, c) => t + Math.max(0, c.weight), 0);
  const impact = total === 0 ? 1 : s.impact_weights.reduce((t, c) => t + Math.max(0, c.weight) * (s.impacts[c.id] ?? 1), 0) / total;
  const factor = s.controls.reduce((f, c) => f * (1 - (((c.design + c.effectiveness) / 2 - 1) / 2) * 0.75), 1);
  const inherent = s.probability * impact;
  const residual = Math.max(1, s.probability * factor) * impact;
  return { inherent, inherentLevel: legacyLevelOf(inherent), residual, residualLevel: legacyLevelOf(residual) };
}
