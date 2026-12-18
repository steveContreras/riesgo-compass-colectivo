// CSV reading and column matching for the admin catalog imports. The database does the importing (import_* RPCs).
import type { RefData } from "./queries";
import type { TKey } from "./i18n";

/** Comparison form of a name or header: no accents, lower case, single spaces, underscores as spaces. */
export const normName = (s: string) =>
  s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[_\s]+/g, " ").trim().toLowerCase();

/**
 * Parses UTF-8 CSV text separated by commas or semicolons (whichever the first lines use more), with quoted fields.
 * Empty rows are dropped unless keepEmpty is set, which keeps row k at index k - 1 as in the spreadsheet.
 */
export function parseCsv(text: string, opts: { keepEmpty?: boolean } = {}): string[][] {
  const src = text.replace(/^\ufeff/, "");
  // A sheet can start with title rows, so the separator is counted over the first lines, not only the first.
  const firstLines = src.split(/\r?\n/, 30).join("\n");
  const count = (ch: string) => firstLines.replace(/"[^"]*"/g, "").split(ch).length - 1;
  const sep = count(";") > count(",") ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === sep) { row.push(cell.trim()); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(cell.trim()); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length > 0) { row.push(cell.trim()); rows.push(row); }
  return opts.keepEmpty ? rows : rows.filter((r) => r.some((c) => c !== ""));
}

export type ImportColumn = { field: string; header: string; aliases: string[]; required?: boolean };
export type ImportSpec = {
  rpc: "import_management_units" | "import_procedures" | "import_event_types" | "import_business_lines";
  title: TKey;
  columns: ImportColumn[];
};

const unitCol: ImportColumn = { field: "management_unit", header: "gerencia", aliases: ["management unit", "unidad"] };
const deptCol: ImportColumn = { field: "department", header: "departamento", aliases: ["department", "area"] };

export const IMPORTS = {
  units: { rpc: "import_management_units", title: "areasProcesses", columns: [{ ...unitCol, required: true }, deptCol] },
  procedures: {
    rpc: "import_procedures", title: "procedures",
    columns: [
      { field: "code", header: "codigo", aliases: ["code"] },
      { field: "name", header: "nombre", aliases: ["name", "procedimiento", "procedure"], required: true },
      { field: "old_code", header: "codigo_anterior", aliases: ["old code", "codigo viejo"] },
      unitCol, deptCol,
    ],
  },
  eventTypes: {
    rpc: "import_event_types", title: "eventTypes",
    columns: [
      { field: "level1", header: "nivel1", aliases: ["nivel 1", "level1", "level 1", "tipo de evento nivel 1"], required: true },
      { field: "level2_code", header: "nivel2_codigo", aliases: ["codigo nivel 2", "level2 code"], required: true },
      { field: "level2_name", header: "nivel2_nombre", aliases: ["nombre nivel 2", "level2 name", "tipo de evento nivel 2"] },
      { field: "level3_code", header: "nivel3_codigo", aliases: ["codigo nivel 3", "level3 code"] },
      { field: "level3_name", header: "nivel3_nombre", aliases: ["nombre nivel 3", "level3 name", "tipo de evento nivel 3"] },
    ],
  },
  businessLines: {
    rpc: "import_business_lines", title: "businessLines",
    columns: [
      { field: "name", header: "nombre", aliases: ["name", "linea de negocio", "business line"], required: true },
      { field: "description", header: "descripcion", aliases: ["description"] },
    ],
  },
} satisfies Record<string, ImportSpec>;

/** For each expected column, the index of the file column that holds it, or -1. Headers match by name, ignoring case, accents and underscores. */
export function mapColumns(headers: string[], spec: ImportSpec): Record<string, number> {
  const norm = headers.map(normName);
  return Object.fromEntries(spec.columns.map((c) => [c.field, norm.findIndex((h) => [c.header, c.field, ...c.aliases].some((a) => normName(a) === h))]));
}

/** The file's data rows as objects keyed by field, ready for the import RPC, with the file line each one came from. */
export function buildRows(table: string[][], spec: ImportSpec): { mapping: Record<string, number>; missing: string[]; rows: Record<string, string>[]; lines: number[] } {
  const mapping = mapColumns(table[0] ?? [], spec);
  const missing = spec.columns.filter((c) => c.required && (mapping[c.field] ?? -1) < 0).map((c) => c.header);
  const rows = table.slice(1).map((r) =>
    Object.fromEntries(spec.columns.flatMap((c) => { const i = mapping[c.field] ?? -1; return i >= 0 ? [[c.field, r[i] ?? ""]] : []; })));
  return { mapping, missing, rows, lines: rows.map((_, k) => k + 2) };
}

// ---- lookups shared by the risk form, the matrix and the events register ----
export const areaUnit = (ref: RefData, areaId: string | null | undefined) => ref.areas.find((a) => a.id === areaId)?.management_unit_id ?? null;
/** A procedure's management unit: its own, or its department's. */
export const procUnit = (ref: RefData, p: RefData["processes"][number]) => p.management_unit_id ?? areaUnit(ref, p.area_id);
/** The level-2 parent and level-1 category of a level-3 event type. */
export function eventTypePath(ref: RefData, id: string | null | undefined) {
  const l3 = ref.eventTypes.find((e) => e.id === id) ?? null;
  const l2 = l3 ? ref.eventTypes.find((e) => e.id === l3.parent_id) ?? null : null;
  return { l3, l2, categoryId: l2?.parent_category_id ?? null };
}
export const codeName = (e: { code: string | null; name: string } | null | undefined) => (e ? [e.code, e.name].filter(Boolean).join(" ") : "");
