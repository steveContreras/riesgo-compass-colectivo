// Operational risk scoring. Methodology placeholder until Risk Management confirms theirs.
export type Level = "bajo" | "medio" | "alto" | "critico";
export type ImpactWeight = { id: string; weight: number };
export type ControlInput = { design: number; effectiveness: number };

/** Weighted average of the 1-5 impact scores, using the admin-set weights. Missing scores count as 1. */
export function weightedImpact(impacts: Record<string, number>, cats: ImpactWeight[]): number {
  const total = cats.reduce((s, c) => s + Math.max(0, c.weight), 0);
  if (total === 0) return 1;
  const sum = cats.reduce((s, c) => s + Math.max(0, c.weight) * (impacts[c.id] ?? 1), 0);
  return sum / total;
}

/** A control's mitigation share: design and effectiveness are 1-3; both at 3 removes 75%, both at 1 removes nothing. */
export function controlMitigation(c: ControlInput): number {
  const strength = (c.design + c.effectiveness) / 2;
  return ((strength - 1) / 2) * 0.75;
}

/** Controls reduce probability; several controls combine multiplicatively. Never below 1. */
export function residualProbability(probability: number, controls: ControlInput[]): number {
  const factor = controls.reduce((f, c) => f * (1 - controlMitigation(c)), 1);
  return Math.max(1, probability * factor);
}

export function levelOf(score: number): Level {
  if (score >= 15) return "critico";
  if (score >= 10) return "alto";
  if (score >= 5) return "medio";
  return "bajo";
}

export function scoreRisk(
  r: { probability: number; impacts: Record<string, number>; controls: ControlInput[] },
  cats: ImpactWeight[],
) {
  const impact = weightedImpact(r.impacts, cats);
  const inherent = r.probability * impact;
  const resProb = residualProbability(r.probability, r.controls);
  const residual = resProb * impact;
  return {
    impact,
    inherent,
    inherentLevel: levelOf(inherent),
    residualProbability: resProb,
    residual,
    residualLevel: levelOf(residual),
  };
}

export const clampCell = (n: number) => Math.min(5, Math.max(1, Math.round(n)));
