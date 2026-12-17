import { describe, expect, it } from "vitest";
import { hasCoveringPlan, isOverdue, sortPlans } from "@/lib/plans";
import { needsActionPlan } from "@/lib/scoring";
import { DEFAULT_SCALE } from "@/lib/scale-default";

describe("action plans", () => {
  it("residual Alto and Crítico require a plan, Bajo and Inferior do not", () => {
    const need = (l: "critico" | "alto" | "bajo" | "inferior") => needsActionPlan(DEFAULT_SCALE, l);
    expect([need("critico"), need("alto"), need("bajo"), need("inferior")]).toEqual([true, true, false, false]);
  });
  it("the levels that require a plan belong to the company's scale set", () => {
    expect(needsActionPlan({ ...DEFAULT_SCALE, actionPlanLevels: ["bajo", "alto", "critico"] }, "bajo")).toBe(true);
  });
  it("a plan is late once its due date has passed, unless completed or cancelled", () => {
    const today = "2026-12-16";
    expect(isOverdue({ status: "pendiente", due_date: "2026-12-15" }, today)).toBe(true);
    expect(isOverdue({ status: "en_curso", due_date: "2026-12-15" }, today)).toBe(true);
    expect(isOverdue({ status: "pendiente", due_date: "2026-12-16" }, today)).toBe(false);
    expect(isOverdue({ status: "completado", due_date: "2026-12-01" }, today)).toBe(false);
    expect(isOverdue({ status: "cancelado", due_date: "2026-12-01" }, today)).toBe(false);
  });
  it("pending, in-progress and completed plans cover a risk; cancelled ones do not", () => {
    expect(hasCoveringPlan([])).toBe(false);
    expect(hasCoveringPlan([{ status: "cancelado" }])).toBe(false);
    expect(["pendiente", "en_curso", "completado"].map((status) => hasCoveringPlan([{ status: "cancelado" }, { status }]))).toEqual([true, true, true]);
  });
  it("lists overdue plans first", () => {
    const sorted = sortPlans([
      { status: "completado", due_date: "2026-11-01" },
      { status: "pendiente", due_date: "2026-12-20" },
      { status: "en_curso", due_date: "2026-12-10" },
    ], "2026-12-16");
    expect(sorted.map((p) => p.due_date)).toEqual(["2026-12-10", "2026-12-20", "2026-11-01"]);
  });
});
