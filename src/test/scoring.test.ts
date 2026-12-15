import { describe, expect, it } from "vitest";
import { controlMitigation, levelOf, residualProbability, scoreRisk, weightedImpact } from "@/lib/scoring";

const cats = [
  { id: "fin", weight: 30 },
  { id: "leg", weight: 70 },
];

describe("scoring", () => {
  it("weights impacts by the admin weights", () => {
    expect(weightedImpact({ fin: 5, leg: 1 }, cats)).toBeCloseTo(2.2);
  });
  it("inherent risk is probability times weighted impact", () => {
    expect(scoreRisk({ probability: 4, impacts: { fin: 5, leg: 5 }, controls: [] }, cats).inherent).toBe(20);
  });
  it("classifies levels as low, medium, high, critical", () => {
    expect([levelOf(4), levelOf(5), levelOf(10), levelOf(15)]).toEqual(["bajo", "medio", "alto", "critico"]);
  });
  it("strong controls lower residual risk, weak ones do not", () => {
    expect(controlMitigation({ design: 1, effectiveness: 1 })).toBe(0);
    expect(residualProbability(4, [{ design: 3, effectiveness: 3 }])).toBe(1);
    const s = scoreRisk({ probability: 4, impacts: { fin: 5, leg: 5 }, controls: [{ design: 2, effectiveness: 2 }] }, cats);
    expect(s.residual).toBeLessThan(s.inherent);
  });
});
