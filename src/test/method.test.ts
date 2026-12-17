import { describe, expect, it } from "vitest";
import { companyScale, countLevelChanges, diffScale, unitCompany, unitScale } from "@/lib/method";
import { DEFAULT_SCALE as S } from "@/lib/scale-default";
import { EMPTY_RATING } from "@/lib/scoring";

const monte = { ...S, dimensions: S.dimensions.map((d) => (d.id === "eco" ? { ...d, levels: d.levels.map((l, i) => (i === 4 ? { ...l, active: false } : l)) } : d)) };
const ref = {
  companies: [{ id: "main", name: "Principal", is_default: true }, { id: "monte", name: "Monte de Piedad", is_default: false }],
  units: [{ id: "u1", company_id: null }, { id: "u2", company_id: "monte" }],
  scales: { main: S, monte },
};

describe("companies and scale sets", () => {
  it("a risk uses the scale set of its management unit's company; units without a company use the default one", () => {
    expect(unitCompany(ref, "u2")?.name).toBe("Monte de Piedad");
    expect(unitCompany(ref, "u1")?.name).toBe("Principal");
    expect(unitCompany(ref, null)?.name).toBe("Principal");
    expect(unitScale(ref, "u2")).toBe(monte);
    expect(unitScale(ref, "u1")).toBe(S);
    expect(companyScale(ref, "unknown")).toBe(S);
  });
  it("editing a grid cell reports how many risks change level", () => {
    const risks = [
      { probability: 3, impacts: { eco: 3, rep: 2 }, controls: [] }, // cell (3,4)
      { probability: 3, impacts: { eco: 3, rep: 2 }, controls: [{ ...EMPTY_RATING, active: false }] }, // cell (3,4)
      { probability: 1, impacts: { eco: 1 }, controls: [] }, // cell (1,2)
    ];
    const after = { ...S, grid: { ...S.grid, "3-4": "critico" as const } };
    expect(countLevelChanges(risks, S, after)).toBe(2);
    expect(countLevelChanges(risks, S, S)).toBe(0);
  });
  it("lists what changed between two scale sets", () => {
    const after = { ...S, points: [20, 45, 65, 85, 95], grid: { ...S.grid, "3-4": "critico" as const } };
    expect(diffScale(S, after)).toEqual([{ path: ["points", 4], old: 100, new: 95 }, { path: ["grid", "3-4"], old: "alto", new: "critico" }]);
    expect(diffScale(S, S)).toEqual([]);
  });
});
