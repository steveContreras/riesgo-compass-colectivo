// Which company and scale set a risk uses, and what a change to a scale set does to the risks.
import { DEFAULT_SCALE } from "./scale-default";
import { scoreRisk, type ControlRating, type ScaleSet } from "./scoring";

type Ref = {
  companies: Array<{ id: string; name: string; is_default: boolean }>;
  units: Array<{ id: string; company_id: string | null }>;
  scales: Record<string, ScaleSet>;
};
type RiskLike = { probability: number; impacts: unknown; management_unit_id: string | null; controls: ControlRating[] };

export const defaultCompany = (ref: Ref) => ref.companies.find((c) => c.is_default) ?? ref.companies[0] ?? null;

/** A management unit's company; units without one (and risks without a unit) use the default company. */
export function unitCompany(ref: Ref, unitId: string | null | undefined) {
  const companyId = ref.units.find((u) => u.id === unitId)?.company_id;
  return ref.companies.find((c) => c.id === companyId) ?? defaultCompany(ref);
}
export const companyScale = (ref: Ref, companyId: string | null | undefined): ScaleSet =>
  ref.scales[companyId ?? ""] ?? ref.scales[defaultCompany(ref)?.id ?? ""] ?? DEFAULT_SCALE;
/** A risk uses the scale set of its management unit's company. */
export const unitScale = (ref: Ref, unitId: string | null | undefined) => companyScale(ref, unitCompany(ref, unitId)?.id);

export const asImpacts = (v: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (v && typeof v === "object") for (const [k, n] of Object.entries(v as Record<string, unknown>)) if (typeof n === "number") out[k] = n;
  return out;
};

/** Scores a stored risk with its company's scale set. */
export function scoreOf(ref: Ref, r: RiskLike) {
  const scale = unitScale(ref, r.management_unit_id);
  return { scale, s: scoreRisk({ probability: r.probability, impacts: asImpacts(r.impacts), controls: r.controls }, scale) };
}

/** How many of these risks get another inherent or residual level when the scale set changes from `before` to `after`. */
export function countLevelChanges(risks: Array<Omit<RiskLike, "management_unit_id">>, before: ScaleSet, after: ScaleSet): number {
  return risks.filter((r) => {
    const input = { probability: r.probability, impacts: asImpacts(r.impacts), controls: r.controls };
    const a = scoreRisk(input, before);
    const b = scoreRisk(input, after);
    return a.inherentLevel !== b.inherentLevel || a.residualLevel !== b.residualLevel;
  }).length;
}

export type ScaleDiff = { path: Array<string | number>; old: unknown; new: unknown };

/** What differs between two scale sets, value by value (path = keys and list positions). */
export function diffScale(before: unknown, after: unknown, path: Array<string | number> = []): ScaleDiff[] {
  const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object";
  if (isObj(before) && isObj(after) && Array.isArray(before) === Array.isArray(after)) {
    const keys = Array.isArray(before) && Array.isArray(after)
      ? Array.from({ length: Math.max(before.length, after.length) }, (_, i) => i)
      : [...new Set([...Object.keys(before), ...Object.keys(after)])];
    return keys.flatMap((k) => diffScale((before as Record<string | number, unknown>)[k], (after as Record<string | number, unknown>)[k], [...path, k]));
  }
  return JSON.stringify(before) === JSON.stringify(after) ? [] : [{ path, old: before, new: after }];
}
