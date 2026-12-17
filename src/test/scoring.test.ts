import { describe, expect, it } from "vitest";
import { controlCoverage, controlStrength, EMPTY_RATING, needsActionPlan, parseScale, parseSnapshot, scoreRisk, scoreSnapshot, severityPct, type ControlRating } from "@/lib/scoring";
import { legacyScore } from "@/lib/legacyScoring";
import { DEFAULT_SCALE as S } from "@/lib/scale-default";

const allYes = { e_eventos: true, e_diseno: true, e_evidencia: true };
const topDesign = { d_responsable: 2, d_mejora: 3, d_finalidad: 3, d_ejecucion: 3, d_frecuencia: 4, d_evidencia: 4 };
// The brief's worked example.
const impacts = { eco: 3, legal: 0, rep: 2, tec: 0 };
const controlA: ControlRating = { ...EMPTY_RATING, ...topDesign, ...allYes, mit_probability: 2, mit_impact: 0 };
const controlB: ControlRating = { ...EMPTY_RATING, ...allYes, mit_probability: 0, mit_impact: 3 };

describe("the bank's scoring method", () => {
  it("the default scale set is a valid scale set", () => {
    expect(parseScale(S)).not.toBeNull();
    expect(Object.keys(S.grid)).toHaveLength(25);
  });
  it("severity counts only the dimensions rated above 0", () => {
    expect(severityPct(impacts, S)).toBeCloseTo(55.909, 3);
    expect(severityPct({ eco: 0, legal: 0, rep: 0, tec: 0 }, S)).toBe(0);
  });
  it("inherent: probability 3 and severity 55.91% land on cell (3,4), Alto", () => {
    const s = scoreRisk({ probability: 3, impacts, controls: [] }, S);
    expect([s.probabilityPct, s.severityLevel, s.inherentLevel]).toEqual([25, 4, "alto"]);
    expect(needsActionPlan(S, s.inherentLevel)).toBe(true);
  });
  it("control A: strength 1.0, CDC(f) 0.6, CDC(i) 0", () => {
    const c = controlCoverage(controlA, S);
    expect([c.strength, c.cdcF, c.cdcI]).toEqual([1, 0.6, 0]);
  });
  it("control B: strength 0.5, CDC(f) 0, CDC(i) 0.475", () => {
    const c = controlCoverage(controlB, S);
    expect(c.strength).toBe(0.5);
    expect(c.cdcF).toBe(0);
    expect(c.cdcI).toBeCloseTo(0.475, 10);
  });
  it("residual averages only the controls that have an effect: 10% → 2, 29.35% → 3, cell (2,3), Bajo, no plan", () => {
    const s = scoreRisk({ probability: 3, impacts, controls: [controlA, controlB] }, S);
    expect(s.residualProbabilityPct).toBeCloseTo(10, 6);
    expect(s.residualProbabilityLevel).toBe(2);
    expect(s.residualSeverityPct).toBeCloseTo(29.352, 3);
    expect(s.residualSeverityLevel).toBe(3);
    expect(s.residualLevel).toBe("bajo");
    expect(needsActionPlan(S, s.residualLevel)).toBe(false);
  });
  it("inactive controls don't count", () => {
    const s = scoreRisk({ probability: 3, impacts, controls: [{ ...controlA, active: false }, { ...controlB, active: false }] }, S);
    expect([s.residualProbabilityLevel, s.residualSeverityLevel, s.residualLevel]).toEqual([3, 4, "alto"]);
  });
  it("the bank's control UCN00001: design 0.72083, strength 0.86042, CDC(f) 0.51625, CDC(i) 0", () => {
    const ucn: ControlRating = { ...EMPTY_RATING, d_responsable: 2, d_mejora: 2, d_finalidad: 3, d_ejecucion: 2, d_frecuencia: 2, d_evidencia: 3, ...allYes, mit_probability: 2, mit_impact: 0 };
    expect(controlStrength(ucn, S).design).toBeCloseTo(0.72083, 5);
    const c = controlCoverage(ucn, S);
    expect(c.strength).toBeCloseTo(0.86042, 5);
    expect(c.cdcF).toBeCloseTo(0.51625, 5);
    expect(c.cdcI).toBe(0);
  });
  it("percentages become levels with the bank's bands", () => {
    const levels = [1, 2, 3, 4, 5].map((p) => scoreRisk({ probability: p, impacts: { eco: p }, controls: [] }, S));
    expect(levels.map((s) => s.residualProbabilityLevel)).toEqual([1, 2, 3, 4, 5]);
    expect(levels.map((s) => s.severityLevel)).toEqual([2, 3, 4, 5, 5]);
  });
  it("a validated risk keeps its score when the company's scale set changes afterwards", () => {
    const snap = parseSnapshot({ method: "bank-1", scale: S, probability: 3, impacts, controls: [{ code: "C-1", name: "A", ...controlA }, { code: null, name: "B", ...controlB }] });
    expect(snap?.kind).toBe("bank");
    if (snap?.kind !== "bank") return;
    expect(scoreSnapshot(snap.snap).residualLevel).toBe("bajo");
    const changed = { ...S, grid: { ...S.grid, "2-3": "critico" as const } };
    expect(scoreRisk(snap.snap, changed).residualLevel).toBe("critico");
    expect(scoreSnapshot(snap.snap).residualLevel).toBe("bajo");
  });
  it("a risk validated with the previous method still shows that method's score", () => {
    const old = parseSnapshot({
      probability: 4, impacts: { fin: 5, leg: 1 }, controls: [{ description: "x", design: 2, effectiveness: 2, annual_cost: null }],
      impact_weights: [{ id: "fin", name: { es: "Financiero" }, weight: 30 }, { id: "leg", name: { es: "Legal" }, weight: 70 }],
    });
    expect(old?.kind).toBe("legacy");
    if (old?.kind !== "legacy") return;
    const s = legacyScore(old.snap);
    expect(s.inherent).toBeCloseTo(8.8);
    expect(s.residual).toBeCloseTo(8.8 * (1 - 0.375));
    expect(s.inherentLevel).toBe("medio");
    expect(parseSnapshot(null)).toBeNull();
  });
});
