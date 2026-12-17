import { describe, expect, it } from "vitest";
import { matchesAssigned, takenByOther } from "@/lib/assignment";

const analyst = { id: "ana", isAdmin: false, isStaff: true };
const admin = { id: "adm", isAdmin: true, isStaff: true };
const owner = { id: "own", isAdmin: false, isStaff: false };

describe("taking items", () => {
  it("locks an item for an analyst only when another person has it", () => {
    expect(takenByOther({ assigned_to: "luis" }, analyst)).toBe(true);
    expect(takenByOther({ assigned_to: "ana" }, analyst)).toBe(false);
    expect(takenByOther({ assigned_to: null }, analyst)).toBe(false);
  });
  it("never locks administrators, and owners keep their own rules", () => {
    expect(takenByOther({ assigned_to: "luis" }, admin)).toBe(false);
    expect(takenByOther({ assigned_to: "luis" }, owner)).toBe(false);
  });
  it("filters Todos, Sin asignar, Míos and one staff member", () => {
    expect(matchesAssigned(undefined, "luis", "ana")).toBe(true);
    expect(matchesAssigned("none", null, "ana")).toBe(true);
    expect(matchesAssigned("none", "luis", "ana")).toBe(false);
    expect(matchesAssigned("mine", "ana", "ana")).toBe(true);
    expect(matchesAssigned("mine", "luis", "ana")).toBe(false);
    expect(matchesAssigned("luis", "luis", "ana")).toBe(true);
  });
});
