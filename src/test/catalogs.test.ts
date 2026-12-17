import { describe, expect, it } from "vitest";
import { buildRows, IMPORTS, parseCsv } from "@/lib/catalogs";

describe("catalog CSV import", () => {
  it("reads semicolon files with a BOM, quotes and accented headers", () => {
    const table = parseCsv('\ufeffCódigo;Nombre;Gerencia\r\n"INST 3307.0022";"Apertura; cuentas ""PyME""";Gerencia de Negocios\r\n\r\n');
    expect(table).toEqual([["Código", "Nombre", "Gerencia"], ["INST 3307.0022", 'Apertura; cuentas "PyME"', "Gerencia de Negocios"]]);
    const built = buildRows(table, IMPORTS.procedures);
    expect(built.missing).toEqual([]);
    expect(built.rows).toEqual([{ code: "INST 3307.0022", name: 'Apertura; cuentas "PyME"', management_unit: "Gerencia de Negocios" }]);
    expect(built.lines).toEqual([2]);
  });

  it("reads comma files and reports a missing required column", () => {
    const table = parseCsv("departamento,otra\nCaja,x\n");
    const built = buildRows(table, IMPORTS.units);
    expect(built.missing).toEqual(["gerencia"]);
    expect(built.rows).toEqual([{ department: "Caja" }]);
  });
});
