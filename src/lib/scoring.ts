// The bank's operational risk method. Every number it uses (levels, weights, points, bands, grid, colours,
// control criteria) is data in a company's scale set; scores are computed here from stored inputs, never stored.
import { z } from "zod";
import { parseLegacySnapshot, type LegacySnapshot } from "./legacyScoring";

export const LEVEL_KEYS = ["inferior", "bajo", "alto", "critico"] as const;
export type LevelKey = (typeof LEVEL_KEYS)[number];
export const DESIGN_KEYS = ["d_responsable", "d_mejora", "d_finalidad", "d_ejecucion", "d_frecuencia", "d_evidencia"] as const;
export const EXECUTION_KEYS = ["e_eventos", "e_diseno", "e_evidencia"] as const;
export type DesignKey = (typeof DESIGN_KEYS)[number];
export type ExecutionKey = (typeof EXECUTION_KEYS)[number];

const text = z.object({ es: z.string(), en: z.string().optional() });
const levelKey = z.enum(LEVEL_KEYS);
const scaleSchema = z.object({
  /** Levels 1-5 in order; value is the probability in percent. */
  probability: z.array(z.object({ name: text, description: text, value: z.number() })).length(5),
  /** Impact dimensions; a level turned off is not offered for new ratings. */
  dimensions: z.array(z.object({ id: z.string().min(1), name: text, weight: z.number(), active: z.boolean(), levels: z.array(z.object({ description: text, active: z.boolean() })).length(5) })).min(1),
  severityNames: z.array(text).length(5),
  /** Points of impact levels 1-5. */
  points: z.array(z.number()).length(5),
  /** Upper limits (percent, exclusive) of severity levels 1-4 and of residual probability levels 1-4. */
  severityBands: z.array(z.number()).length(4),
  probabilityBands: z.array(z.number()).length(4),
  /** The 25 cells, keyed "probability-severity". */
  grid: z.record(z.string(), levelKey),
  levels: z.array(z.object({ key: levelKey, name: text, color: z.string() })).length(4),
  /** Residual levels that require an action plan. */
  actionPlanLevels: z.array(levelKey),
  control: z.object({
    design: z.array(z.object({ key: z.enum(DESIGN_KEYS), weight: z.number(), max: z.number().min(1) })),
    execution: z.array(z.object({ key: z.enum(EXECUTION_KEYS), weight: z.number() })),
    /** Mitigation factor of mitigation levels 0-3. */
    factors: z.array(z.number()).length(4),
  }),
});
export type ScaleSet = z.infer<typeof scaleSchema>;
export type LocText = z.infer<typeof text>;

/** Reads a scale set stored in the database; null when the value is not one. */
export function parseScale(v: unknown): ScaleSet | null {
  const r = scaleSchema.safeParse(v);
  return r.success ? r.data : null;
}

/** A control's rating on the bank's criteria. */
export type ControlRating = Record<DesignKey, number> & Record<ExecutionKey, boolean> & {
  mit_probability: number; mit_impact: number; active: boolean;
  /** Coverage saved on a risk's link to the control (from the bank's matrix); when set it replaces the calculated one. */
  cdc_f_saved?: number | null; cdc_i_saved?: number | null;
};
export const EMPTY_RATING: ControlRating = {
  d_responsable: 0, d_mejora: 0, d_finalidad: 0, d_ejecucion: 0, d_frecuencia: 0, d_evidencia: 0,
  e_eventos: false, e_diseno: false, e_evidencia: false, mit_probability: 0, mit_impact: 0, active: true,
};

const clampLevel = (n: number) => Math.min(5, Math.max(1, Math.round(n)));
// Sums of weights and points are exact in percent; the rounding only removes floating-point noise at a band's edge.
const tidy = (n: number) => Math.round(n * 1e9) / 1e9;

/** Level 1-5 of a percentage: the first band it is below, otherwise 5. */
export function bandLevel(pct: number, bands: number[]): number {
  const k = bands.findIndex((b) => tidy(pct) < b);
  return k === -1 ? 5 : k + 1;
}

/** Severity in percent: weighted points of the dimensions rated above 0 ("No aplica" dimensions are left out). */
export function severityPct(impacts: Record<string, number>, scale: ScaleSet): number {
  let sum = 0;
  let weights = 0;
  for (const d of scale.dimensions) {
    const level = Math.round(impacts[d.id] ?? 0);
    if (!d.active || level < 1) continue;
    sum += d.weight * (scale.points[Math.min(5, level) - 1] ?? 0);
    weights += d.weight;
  }
  return weights > 0 ? tidy(sum / weights) : 0;
}

/** Design sum, execution sum and strength (0-1) of a control. */
export function controlStrength(c: ControlRating, scale: ScaleSet) {
  const design = scale.control.design.reduce((s, k) => s + (k.weight / 100) * (Math.min(k.max, Math.max(0, c[k.key])) / k.max), 0);
  const execution = scale.control.execution.reduce((s, k) => s + (c[k.key] ? k.weight / 100 : 0), 0);
  return { design, execution, strength: 0.5 * design + 0.5 * execution };
}

/**
 * Coverage of a control: CDC(f) on probability and CDC(i) on impact. calcF and calcI are strength × mitigation factor;
 * cdcF and cdcI are the ones scoring uses: the value saved on the risk's link when there is one, otherwise the calculated one.
 */
export function controlCoverage(c: ControlRating, scale: ScaleSet) {
  const { strength } = controlStrength(c, scale);
  const factor = (level: number) => scale.control.factors[Math.min(3, Math.max(0, Math.round(level)))] ?? 0;
  const calcF = strength * factor(c.mit_probability);
  const calcI = strength * factor(c.mit_impact);
  return { strength, calcF, calcI, cdcF: c.cdc_f_saved ?? calcF, cdcI: c.cdc_i_saved ?? calcI };
}
export const hasSavedCoverage = (c: { cdc_f_saved?: number | null; cdc_i_saved?: number | null }) => c.cdc_f_saved != null || c.cdc_i_saved != null;

/** Average of the coverages that have an effect; controls without effect don't dilute it. */
const avgEffect = (values: number[]) => {
  const hit = values.filter((v) => v > 0);
  return hit.length ? hit.reduce((s, v) => s + v, 0) / hit.length : 0;
};

export const cellLevel = (scale: ScaleSet, probability: number, severity: number): LevelKey => scale.grid[`${clampLevel(probability)}-${clampLevel(severity)}`] ?? "inferior";
export const levelDef = (scale: ScaleSet, key: LevelKey) => scale.levels.find((l) => l.key === key) ?? { key, name: { es: key }, color: "#888888" };
export const needsActionPlan = (scale: ScaleSet, residual: LevelKey) => scale.actionPlanLevels.includes(residual);

export function scoreRisk(r: { probability: number; impacts: Record<string, number>; controls: ControlRating[] }, scale: ScaleSet) {
  const probabilityLevel = clampLevel(r.probability);
  const probabilityPct = scale.probability[probabilityLevel - 1]?.value ?? 0;
  const severity = severityPct(r.impacts, scale);
  const severityLevel = bandLevel(severity, scale.severityBands);
  const active = r.controls.filter((c) => c.active).map((c) => controlCoverage(c, scale));
  const residualProbabilityPct = tidy(probabilityPct * (1 - avgEffect(active.map((c) => c.cdcF))));
  const residualSeverityPct = tidy(severity * (1 - avgEffect(active.map((c) => c.cdcI))));
  const residualProbabilityLevel = bandLevel(residualProbabilityPct, scale.probabilityBands);
  const residualSeverityLevel = bandLevel(residualSeverityPct, scale.severityBands);
  return {
    /** The inherent probability level is the one the owner picked. */
    probabilityLevel, probabilityPct, severityPct: severity, severityLevel,
    inherentLevel: cellLevel(scale, probabilityLevel, severityLevel),
    residualProbabilityPct, residualProbabilityLevel, residualSeverityPct, residualSeverityLevel,
    residualLevel: cellLevel(scale, residualProbabilityLevel, residualSeverityLevel),
  };
}
export type RiskScore = ReturnType<typeof scoreRisk>;

/** Black or white, whichever reads better on a level colour (yellow and light blue need dark text). */
export function textOn(hex: string): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  if (!m) return "#000000";
  const [r, g, b] = [m[1], m[2], m[3]].map((h) => {
    const c = parseInt(h ?? "0", 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
  return lum > 0.3 ? "#000000" : "#FFFFFF";
}

export const pct = (n: number) => `${Number(n.toFixed(2))}%`;

/** The valuation frozen in the history when a risk was validated: the scale set and ratings it used. */
export type ValidationSnapshot = { scale: ScaleSet; probability: number; impacts: Record<string, number>; controls: Array<ControlRating & { code: string | null; name: string }> };
export type AnySnapshot = { kind: "bank"; snap: ValidationSnapshot } | { kind: "legacy"; snap: LegacySnapshot };

const obj = (v: unknown): Record<string, unknown> | null => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** Normalises a control row (or snapshot entry) to a rating; missing criteria count as 0 / no. */
export function asRating(v: unknown): ControlRating {
  const o = obj(v) ?? {};
  const n = (k: string) => (typeof o[k] === "number" ? (o[k] as number) : 0);
  return {
    d_responsable: n("d_responsable"), d_mejora: n("d_mejora"), d_finalidad: n("d_finalidad"), d_ejecucion: n("d_ejecucion"), d_frecuencia: n("d_frecuencia"), d_evidencia: n("d_evidencia"),
    e_eventos: o["e_eventos"] === true, e_diseno: o["e_diseno"] === true, e_evidencia: o["e_evidencia"] === true,
    mit_probability: n("mit_probability"), mit_impact: n("mit_impact"), active: o["active"] !== false,
  };
}

/** Reads a stored snapshot: the bank's method, or the previous one for risks validated before it; null when it is neither. */
export function parseSnapshot(v: unknown): AnySnapshot | null {
  const o = obj(v);
  if (!o) return null;
  const scale = parseScale(o["scale"]);
  if (!scale) {
    const legacy = parseLegacySnapshot(v);
    return legacy ? { kind: "legacy", snap: legacy } : null;
  }
  const impacts: Record<string, number> = {};
  for (const [k, n] of Object.entries(obj(o["impacts"]) ?? {})) if (typeof n === "number") impacts[k] = n;
  const controls = (Array.isArray(o["controls"]) ? o["controls"] : []).map((c) => {
    const row = obj(c) ?? {};
    // The coverage actually used at validation: a saved value on the link is frozen with the snapshot.
    const saved = { ...(typeof row["cdc_f_saved"] === "number" ? { cdc_f_saved: row["cdc_f_saved"] } : {}), ...(typeof row["cdc_i_saved"] === "number" ? { cdc_i_saved: row["cdc_i_saved"] } : {}) };
    return { ...asRating(c), ...saved, code: typeof row["code"] === "string" ? row["code"] : null, name: typeof row["name"] === "string" ? row["name"] : "" };
  });
  return { kind: "bank", snap: { scale, probability: typeof o["probability"] === "number" ? o["probability"] : 1, impacts, controls } };
}

/** Scores a validated risk with the scale set and ratings it was validated with, never the current ones. */
export const scoreSnapshot = (s: ValidationSnapshot) => scoreRisk(s, s.scale);
