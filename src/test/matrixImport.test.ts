import { describe, expect, it } from "vitest";
import { buildImport, excelDate, leadingDigit, mappingKey, matchLevel, parseCoverage, parseStatus, readSheet } from "@/lib/matrixImport";
import { DEFAULT_SCALE as S } from "@/lib/scale-default";
import { controlCoverage, scoreRisk, EMPTY_RATING } from "@/lib/scoring";
import type { RefData } from "@/lib/queries";

const ref = {
  areas: [{ id: "a1", name: "Riesgos Operacionales", management_unit_id: "u1" }],
  processes: [{ id: "p1", code: "INST 3101.0011", old_code: "PRO-GG-001-2018", name: "Planeación" }],
  companies: [{ id: "main", name: "Principal", is_default: true }], scales: { main: S },
  riskCategories: [{ id: "c1", name: { es: "Fraude interno", en: "Internal fraud" } }],
  units: [{ id: "u1", name: "Gerencia de Administración de Riesgos", company_id: null }, { id: "u2", name: "Gerencia de Operaciones", company_id: null }],
  riskTypes: [{ id: "t1", code_prefix: "RO", name: { es: "Operacional", en: "Operational" } }, { id: "t2", code_prefix: "RS", name: { es: "Soborno", en: "Bribery" } }],
  eventTypes: [{ id: "e2", level: 2, code: "11", name: "Actividades no autorizadas" }, { id: "e3", level: 3, code: "111", name: "Operaciones no registradas" }],
  factors: [{ id: "f1", name: "Procesos internos" }], businessLines: [],
} as unknown as RefData;

const risksCsv = [
  "MATRIZ DE RIESGOS;;;", ";;;",
  "Código de Riesgo;Tipo de Riesgo;Gerencia;Departamento;Procesos asociados al Riesgo;Descripción de actividades;Descripción del Riesgo;Descripción de la Causa;Descripción de la consecuencia;Tipo de Evento;Tipo de Evento nivel 3;Factor de Riesgo;Impacto Económico;Impacto Legal;Impacto Reputacional;Impacto Tecnológico;Probabilidad;Riesgo Inherente;Riesgo Residual;Fecha de Registro;Usuario;Estatus;ID_PLANES;Nombre;Avance del plan",
  "RO16001;Operacional;GERENCIA DE ADMINISTRACION DE RIESGOS;riesgos operacionales;PRO-XX-9 / PRO-GG-001-2018;Act;Riesgo uno;Causa;Cons;Fraude Interno;111;Procesos Internos;3. Medio;0. Sin Definir;2. Bajo;;4. Probable;Alto;Bajo;45000;jperez;Activo;PL-1;Plan uno;50%",
  "RO16002;Operacional;Gerencia de Operaciones- Jefatura de Depósitos;Todas las áreas de la Gerencia de Riesgos;;A;Riesgo dos;C;K;;;;1;1;1;1;1;Inferior;Inferior;;;Unificado con RO16001;;;",
  "RO16003;Operacional;Gerencia de Operaciones- Jefatura de Depósitos;;;A;Riesgo tres;C;K;;;;1;1;1;1;1;Inferior;Inferior;;;Eliminado GOP;;;",
  ";;;;;;;;;;;;;;;;;;;;;;;;", "RO16001;Operacional;;;;;Repetido;;;;;;;;;;;;;;;Activo;;;",
].join("\n");
const controlsCsv = [
  "Controles", "Codigo de Control,Nombre del Control,Descripcion del Control,Encargado de Supervisar el Control,Asignado,MejoraContinua,Objetivo,Forma Ejecucion,Frecuencia,Evidencia,Peso Diseño de Control,Se han reportado eventos asociados al control?,El diseño del Control es efectivo?,La evidencia es Efectiva?,Solidez,Nivel de Mitigación por Probabilidad,Nivel de Mitigacion por Impacto,Cobertura del Diseño del Control (CDC(f)),Cobertura del Diseño del Control (CDC(i)),Estatus",
  "C-001,Conciliación diaria,Se concilia,Jefe,2. Asignado,3,3,3,4,4,1,1. Sí,1. Sí,1. Sí,1,3,2,0.95,0.6,Activo",
  "C-002,Arqueo,,Jefe,2,0,2,1,1,2,0.5,0. No,1,0,0.3,1,0,0.5,0,Activo",
  "C-003,Malo,,,9,0,0,0,0,0,0,0,0,0,0,0,0,0,0,Activo",
].join("\n");
const linksCsv = ["ID_Riesgo,ID_Control,CDC(f),CDC(i),estatus", "RO16001,C-001,0.95,0.6,Activo", "RO16001,C-002,0.5,0,Activo", "RO16003,C-001,0.95,0.6,Inactivo"].join("\n");

describe("the bank's matrix import", () => {
  it("recognises each sheet by its header row, wherever it is", () => {
    expect(readSheet("ro.csv", risksCsv)).toMatchObject({ kind: "risks", headerRow: 3 });
    expect(readSheet("c.csv", controlsCsv)).toMatchObject({ kind: "controls", headerRow: 2 });
    expect(readSheet("l.csv", linksCsv)).toMatchObject({ kind: "links", headerRow: 1 });
    expect(readSheet("x.csv", "a,b\n1,2")).toBeNull();
  });
  it("reads levels, coverages, dates and statuses the way the workbook writes them", () => {
    expect(leadingDigit("0. Sin Definir")).toBe(0);
    expect(leadingDigit("4. Probable")).toBe(4);
    expect(leadingDigit("Alto")).toBeNull();
    expect(parseCoverage("0,5")).toBe(0.5);
    expect(parseCoverage("50%")).toBe(0.5);
    expect(parseCoverage("")).toBeNull();
    expect(excelDate("45000")).toBe("2023-03-15T00:00:00.000Z");
    expect(excelDate("14/08/2025 10:06")).toBe("2025-08-14T00:00:00.000Z");
    expect(excelDate("08-14-25")).toBe("2025-08-14T00:00:00.000Z");
    expect(excelDate("Sin fecha")).toBeNull();
    expect(parseStatus("Activo")).toEqual({ state: "active", merged: null });
    expect(parseStatus("Unificado con RO16001")).toEqual({ state: "unificado", merged: "RO16001" });
    expect(parseStatus("Eliminado GOP")).toEqual({ state: "eliminado", merged: null });
    expect(parseStatus("Migrado a otra matriz")).toEqual({ state: "eliminado", merged: null });
  });
  it("matches names to the catalogs ignoring case and accents, and lists the rest once with their count", () => {
    const sheets = [readSheet("ro.csv", risksCsv), readSheet("c.csv", controlsCsv), readSheet("l.csv", linksCsv)].flatMap((s) => (s ? [s] : []));
    const plan = buildImport(sheets, ref, [], {});
    const [r1, r2, r3] = plan.payload.risks;
    expect(plan.payload.risks).toHaveLength(4);
    // A code used by a second row is imported with a suffix, not dropped.
    expect(plan.payload.risks[3]).toMatchObject({ code: "RO16001-2", risk: "Repetido" });
    expect(plan.repeated).toEqual([{ row: 8, code: "RO16001", as: "RO16001-2" }]);
    expect(r1).toMatchObject({
      code: "RO16001", risk_type_id: "t1", management_unit_id: "u1", area_id: "a1", process_id: null, process_ids: ["p1"], category_id: "c1", event_type_id: "e3", factor_id: "f1",
      probability: 4, impacts: { eco: 3, legal: 0, rep: 2, tec: 0 }, state: "active", created_at: "2023-03-15T00:00:00.000Z",
    });
    expect(r1?.source).toMatchObject({ user: "jperez", plan_id: "PL-1", plan_name: "Plan uno", plan_progress: "50%", inherent: "Alto", residual: "Bajo", procedure: "PRO-XX-9 / PRO-GG-001-2018" });
    expect(r2).toMatchObject({ state: "unificado", merged: "RO16001", management_unit_id: null, area_id: null });
    expect(r2?.source).toMatchObject({ unit: "Gerencia de Operaciones- Jefatura de Depósitos", department: "Todas las áreas de la Gerencia de Riesgos" });
    expect(r3).toMatchObject({ state: "eliminado", status_text: "Eliminado GOP" });
    expect(plan.unmatched).toEqual([
      expect.objectContaining({ kind: "unit", source: "Gerencia de Operaciones- Jefatura de Depósitos", count: 2, closest: expect.objectContaining({ id: "u2" }), target: null }),
      expect.objectContaining({ kind: "department", source: "Todas las áreas de la Gerencia de Riesgos", count: 1 }),
      expect.objectContaining({ kind: "procedure", source: "PRO-XX-9", count: 1 }),
    ]);
    expect(plan.skipped).toEqual(expect.arrayContaining([
      expect.objectContaining({ sheet: "controls", code: "C-003", reason: "invalid_rating" }),
      expect.objectContaining({ sheet: "links", row: 4, reason: "inactive_link" }),
    ]));
    expect(plan.counts).toMatchObject({ active: 2, archived: 2 });
    // A link names the matrix code, so it applies to every row of that code.
    expect(plan.payload.links.filter((l) => l.control === "C-001").map((l) => l.risk)).toEqual(["RO16001", "RO16001-2"]);
  });
  it("uses the admin's mapping for a name that is not in the catalog", () => {
    const sheet = readSheet("ro.csv", risksCsv);
    const plan = buildImport(sheet ? [sheet] : [], ref, [], { [mappingKey("unit", "gerencia de operaciones- jefatura de depositos")]: "u2" });
    expect(plan.payload.risks[1]?.management_unit_id).toBe("u2");
    expect(plan.payload.mappings).toContainEqual({ kind: "unit", source: "Gerencia de Operaciones- Jefatura de Depósitos", target: "u2" });
  });
  it("keeps a link's saved coverage only where it differs from the calculation", () => {
    const sheets = [readSheet("c.csv", controlsCsv), readSheet("l.csv", linksCsv)].flatMap((s) => (s ? [s] : []));
    const plan = buildImport(sheets, ref, [], {});
    expect(plan.payload.controls[0]).toMatchObject({ code: "C-001", d_responsable: 2, d_frecuencia: 4, e_eventos: true, e_diseno: true, e_evidencia: true, mit_probability: 3, mit_impact: 2, active: true });
    expect(plan.payload.controls[1]).toMatchObject({ e_eventos: false, e_diseno: true, e_evidencia: false });
    // C-001 is at full strength: 0.95 and 0.6 are exactly strength × factor. C-002's saved 0.5 is not.
    expect(plan.payload.links).toEqual([
      { row: 2, risk: "RO16001", control: "C-001", cdc_f: null, cdc_i: null },
      { row: 3, risk: "RO16001", control: "C-002", cdc_f: 0.5, cdc_i: null },
    ]);
    expect(plan.counts.linksSavedDiffer).toBe(1);
  });
});

describe("saved coverage", () => {
  const weak = { ...EMPTY_RATING, d_responsable: 2, mit_probability: 1 };
  it("replaces the calculated coverage of that link only", () => {
    expect(controlCoverage(weak, S).cdcF).toBeCloseTo(0.015);
    expect(controlCoverage({ ...weak, cdc_f_saved: 0.5 }, S)).toMatchObject({ cdcF: 0.5, cdcI: 0 });
    expect(controlCoverage({ ...weak, cdc_f_saved: 0.5 }, S).calcF).toBeCloseTo(0.015);
    expect(controlCoverage({ ...weak, cdc_f_saved: null }, S).cdcF).toBeCloseTo(0.015);
  });
  it("changes the residual, and \"usar el cálculo\" changes it back", () => {
    const risk = { probability: 4, impacts: { eco: 3 } };
    const saved = scoreRisk({ ...risk, controls: [{ ...weak, cdc_f_saved: 0.5 }] }, S);
    const calculated = scoreRisk({ ...risk, controls: [weak] }, S);
    expect(saved.residualProbabilityPct).toBe(25);
    expect(calculated.residualProbabilityPct).toBeCloseTo(49.25);
    expect(saved.residualProbabilityLevel).toBeLessThan(calculated.residualProbabilityLevel);
  });
  it("reads the bank's result as one of the app's levels", () => {
    expect(matchLevel("4. Crítico", S)).toBe("critico");
    expect(matchLevel("ALTO", S)).toBe("alto");
    expect(matchLevel("", S)).toBeNull();
    expect(matchLevel("Moderado", S)).toBeNull();
  });
});

describe("equal procedure links", () => {
  it("imports every matched procedure, including another unit, without moving the originating department", () => {
    const other = { id: "p2", code: "PRO-OTHER", old_code: null, name: "Other unit procedure", management_unit_id: "u2", area_id: "a2", active: true };
    const references = { ...ref, processes: [...ref.processes, other] } as RefData;
    const csv = "Código de Riesgo;Gerencia;Departamento;Procesos asociados al Riesgo\nRO1;Gerencia de Administración de Riesgos;Riesgos Operacionales;PRO-GG-001-2018, PRO-OTHER / PRO-OTHER_x000D_• PRO-MISSING";
    const sheet = readSheet("risk.csv", csv);
    const r = buildImport(sheet ? [sheet] : [], references, [], {}).payload.risks[0];
    expect(r).toMatchObject({ area_id: "a1", management_unit_id: "u1", process_id: null, process_ids: ["p1", "p2"], procedures_unresolved: 1 });
  });
  it("a reviewed mapping resolves each procedure independently, not just the first match", () => {
    const references = { ...ref, processes: [...ref.processes, { id: "p2", code: "NEW", name: "Reviewed", old_code: null }] } as RefData;
    const sheet = readSheet("risk.csv", "Código de Riesgo;Procesos asociados al Riesgo\nRO1;PRO-GG-001-2018 / Unlisted alias");
    const r = buildImport(sheet ? [sheet] : [], references, [], { [mappingKey("procedure", "Unlisted alias")]: "p2" }).payload.risks[0];
    expect(r?.process_ids).toEqual(["p1", "p2"]);
    expect(r?.procedures_unresolved).toBe(0);
  });
});
