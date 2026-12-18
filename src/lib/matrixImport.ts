// Reads the sheets of the bank's risk matrix (saved as CSV) and matches their names to the organization's catalogs.
// The database does the importing (import_matrix); this file only turns the files into the rows it takes.
import { codeName, normName, parseCsv } from "./catalogs";
import { unitScale } from "./method";
import type { RefData } from "./queries";
import { asRating, controlCoverage, type ControlRating, type LevelKey, type ScaleSet } from "./scoring";

/** Split actual procedure cells, including Excel's escaped carriage returns, without choosing a primary. */
export function splitProcedures(text: string): string[] {
  return [...new Set(text.replaceAll("_x000D_", "\n").split(/[,/\n;•]+/).map((x) => x.trim()).filter(Boolean))];
}

export type SheetKind = "risks" | "controls" | "links";
/** Comparison form of a column name: no case, accents, spaces or punctuation. */
export const headerKey = (s: string) => normName(s).replace(/[^a-z0-9]/g, "");

const RISK_COLS = {
  code: ["Código de Riesgo"], type: ["Tipo de Riesgo"], unit: ["Gerencia"], department: ["Departamento"], procedure: ["Procesos asociados al Riesgo"],
  activity: ["Descripción de actividades"], risk: ["Descripción del Riesgo"], cause: ["Descripción de la Causa"], consequence: ["Descripción de la consecuencia"],
  event1: ["Tipo de Evento"], event3: ["Tipo de Evento nivel 3", "Tipo de Evento Nievl 3"], factor: ["Factor de Riesgo"], probability: ["Probabilidad"],
  inherent: ["Riesgo Inherente"], residual: ["Riesgo Residual"], registered: ["Fecha de Registro"], user: ["Usuario"], status: ["Estatus"],
  planId: ["ID_PLANES"], planName: ["Nombre"], planProgress: ["Avance del plan"],
};
const CONTROL_COLS = {
  code: ["Codigo de Control"], name: ["Nombre del Control"], description: ["Descripcion del Control"], supervisor: ["Encargado de Supervisar el Control"],
  d_responsable: ["Asignado"], d_mejora: ["MejoraContinua"], d_finalidad: ["Objetivo"], d_ejecucion: ["Forma Ejecucion", "Forma de Ejecucion"],
  d_frecuencia: ["Frecuencia"], d_evidencia: ["Evidencia"], mit_probability: ["Nivel de Mitigación por Probabilidad"], mit_impact: ["Nivel de Mitigacion por Impacto"],
  status: ["Estatus"],
};
const LINK_COLS = { risk: ["ID_Riesgo"], control: ["ID_Control"], status: ["Estatus"] };
/** The highest level of each control criterion (the same limits save_control checks). */
const CONTROL_MAX = { d_responsable: 2, d_mejora: 3, d_finalidad: 3, d_ejecucion: 3, d_frecuencia: 4, d_evidencia: 4, mit_probability: 3, mit_impact: 3 } as const;
const EXECUTION = ["e_eventos", "e_diseno", "e_evidencia"] as const;

export type Sheet = {
  kind: SheetKind; file: string;
  /** Spreadsheet row of the header (1-based). */
  headerRow: number; headers: string[];
  /** Field → column index, -1 when the file has no such column. */
  cols: Record<string, number>;
  /** Column index of each "Impacto …" column, by header key. */
  impactCols: Record<string, number>;
  rows: Array<{ line: number; cells: string[] }>;
};

function findCols(keys: string[], spec: Record<string, string[]>): Record<string, number> {
  return Object.fromEntries(Object.entries(spec).map(([field, names]) => {
    const wanted = names.map(headerKey);
    const exact = keys.findIndex((k) => wanted.includes(k));
    return [field, exact >= 0 ? exact : keys.findIndex((k) => k !== "" && wanted.some((w) => k.startsWith(w)))];
  }));
}

/**
 * Recognises a sheet by its header row, which is not the first row: the one with "Código de Riesgo" (risks),
 * "Codigo de Control" (controls) or "ID_Riesgo" and "ID_Control" (links). Rows above it are ignored. Null when it is none of them.
 */
export function readSheet(file: string, text: string): Sheet | null {
  const table = parseCsv(text, { keepEmpty: true });
  for (let i = 0; i < Math.min(table.length, 60); i++) {
    const headers = table[i] ?? [];
    const keys = headers.map(headerKey);
    const kind: SheetKind | null = keys.includes("idriesgo") && keys.includes("idcontrol") ? "links" : keys.includes("codigodecontrol") ? "controls" : keys.includes("codigoderiesgo") ? "risks" : null;
    if (!kind) continue;
    const cols = findCols(keys, kind === "risks" ? RISK_COLS : kind === "controls" ? CONTROL_COLS : LINK_COLS);
    if (kind === "risks") {
      // "Nombre" is the plan's name: the column of that name after ID_PLANES.
      const after = keys.findIndex((k, j) => k === "nombre" && j > (cols["planId"] ?? -1));
      if (after >= 0) cols["planName"] = after;
    } else {
      cols["cdcF"] = keys.findIndex((k) => k.endsWith("cdcf"));
      cols["cdcI"] = keys.findIndex((k) => k.endsWith("cdci"));
    }
    if (kind === "controls") {
      // The three execution questions sit between "Evidencia" and the mitigation levels, in the method's order.
      const from = cols["d_evidencia"] ?? -1;
      const to = cols["mit_probability"] ?? -1;
      const between = from >= 0 && to > from ? Array.from({ length: to - from - 1 }, (_, j) => from + 1 + j).filter((j) => keys[j] !== "") : [];
      // The bank's sheet also has weight and value columns there, so each question is found by its words first.
      const byWord = (...words: string[]) => keys.findIndex((k, j) => j !== from && words.every((w) => k.includes(w)) && !k.includes("cdc"));
      const worded = { e_eventos: byWord("eventos"), e_diseno: byWord("diseno", "efectiv"), e_evidencia: byWord("evidencia", "efectiv") };
      EXECUTION.forEach((key, n) => { cols[key] = worded[key] >= 0 ? worded[key] : between.length === 3 ? (between[n] ?? -1) : -1; });
    }
    const impactCols = Object.fromEntries(keys.flatMap((k, j) => (k.startsWith("impacto") ? [[k, j] as const] : [])));
    const rows = table.slice(i + 1).flatMap((cells, j) => (cells.some((c) => c !== "") ? [{ line: i + 2 + j, cells }] : []));
    return { kind, file, headerRow: i + 1, headers, cols, impactCols, rows };
  }
  return null;
}

/** The level a cell starts with ("3. Posible" → 3); null when it starts with no digit. */
export const leadingDigit = (s: string): number | null => {
  const m = /^\s*(\d)/.exec(s);
  return m ? Number(m[1]) : null;
};

/** A saved coverage as a fraction 0-1, from "0.5", "0,5" or "50%"; null when the cell is empty or not a coverage. */
export function parseCoverage(s: string): number | null {
  const t = s.trim();
  if (!t) return null;
  const n = Number(t.replace("%", "").replace(/\s/g, "").replace(",", "."));
  if (!Number.isFinite(n)) return null;
  const v = t.includes("%") || n > 1 ? n / 100 : n;
  return v >= 0 && v <= 1 ? Math.round(v * 1e6) / 1e6 : null;
}

/** "Fecha de Registro" as an ISO timestamp: an Excel serial date, or a d/m/y or y-m-d date; null otherwise. */
export function excelDate(s: string): string | null {
  const t = s.trim();
  if (/^\d+([.,]\d+)?$/.test(t)) {
    const n = Number(t.replace(",", "."));
    return n >= 20000 && n <= 80000 ? new Date(Date.UTC(1899, 11, 30) + Math.round(n * 86400000)).toISOString() : null;
  }
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})(?!\d)/.exec(t);
  const ymd = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(t);
  // Day first, as Excel writes dates in Spanish; month first only when the second number cannot be a month.
  const monthFirst = !!dmy && Number(dmy[2]) > 12;
  const [y, m, d] = dmy ? [dmy[3]?.length === 2 ? `20${dmy[3]}` : dmy[3], monthFirst ? dmy[1] : dmy[2], monthFirst ? dmy[2] : dmy[1]] : ymd ? [ymd[1], ymd[2], ymd[3]] : [];
  const time = y && m && d && Number(m) <= 12 && Number(d) <= 31 ? Date.UTC(Number(y), Number(m) - 1, Number(d)) : NaN;
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

/** What the matrix's "Estatus" means: "Activo" stays active, "Unificado con <code>" was merged, anything else was removed. */
export function parseStatus(s: string): { state: "active" | "eliminado" | "unificado"; merged: string | null } {
  const n = normName(s);
  if (n === "" || n === "activo" || n === "activa") return { state: "active", merged: null };
  if (!n.startsWith("unificado")) return { state: "eliminado", merged: null };
  const m = /unificado\s+con\s+([a-z]+[\s-]?\d+)/i.exec(s);
  return { state: "unificado", merged: m?.[1] ? m[1].replace(/[\s-]/g, "").toUpperCase() : null };
}

/** Share of three-letter groups two names have in common, 0-1 (the measure the catalog imports use in the database). */
export function similarity(a: string, b: string): number {
  const grams = (s: string) => {
    const t = `  ${normName(s)} `;
    return new Set(Array.from({ length: Math.max(0, t.length - 2) }, (_, i) => t.slice(i, i + 3)));
  };
  const x = grams(a);
  const y = grams(b);
  const shared = [...x].filter((g) => y.has(g)).length;
  const all = new Set([...x, ...y]).size;
  return all ? shared / all : 0;
}

export const MAPPING_KINDS = ["unit", "department", "procedure", "event1", "event3", "factor", "risk_type"] as const;
export type MappingKind = (typeof MAPPING_KINDS)[number];
export type Option = { id: string; label: string };
export const mappingKey = (kind: MappingKind, source: string) => `${kind}|${normName(source)}`;
const es = (v: unknown): string => (v && typeof v === "object" && typeof (v as Record<string, unknown>)["es"] === "string" ? String((v as Record<string, unknown>)["es"]) : typeof v === "string" ? v : "");
const en = (v: unknown): string => (v && typeof v === "object" && typeof (v as Record<string, unknown>)["en"] === "string" ? String((v as Record<string, unknown>)["en"]) : "");

/** The catalog entries a name of each kind can be mapped to. */
export function mappingOptions(ref: RefData): Record<MappingKind, Option[]> {
  const unitName = (id: string | null) => ref.units.find((u) => u.id === id)?.name ?? "";
  return {
    unit: ref.units.map((u) => ({ id: u.id, label: u.name })),
    department: ref.areas.map((a) => ({ id: a.id, label: [a.name, unitName(a.management_unit_id)].filter(Boolean).join(" · ") })),
    procedure: ref.processes.map((p) => ({ id: p.id, label: codeName(p) })),
    event1: ref.riskCategories.map((c) => ({ id: c.id, label: es(c.name) })),
    event3: ref.eventTypes.filter((e) => e.level === 3).map((e) => ({ id: e.id, label: codeName(e) })),
    factor: ref.factors.map((f) => ({ id: f.id, label: f.name })),
    risk_type: ref.riskTypes.map((x) => ({ id: x.id, label: es(x.name) })),
  };
}

export type Skip = { sheet: SheetKind; file: string; row: number; code: string; reason: string; value?: string };
export type Unmatched = { kind: MappingKind; source: string; key: string; count: number; closest: Option | null; target: string | null };
type RiskRow = {
  row: number; code: string; risk_type_id: string | null; management_unit_id: string | null; area_id: string | null; process_id: string | null; process_ids: string[]; procedures_unresolved: number;
  category_id: string | null; event_type_id: string | null; factor_id: string | null; activity: string; risk: string; cause: string; consequence: string;
  probability: number; impacts: Record<string, number>; created_at: string | null; state: "active" | "eliminado" | "unificado"; merged: string | null;
  status_text: string; source: Record<string, string>;
};
type ControlRow = { row: number; code: string; name: string; description: string; supervisor: string | null } & Omit<ControlRating, "cdc_f_saved" | "cdc_i_saved">;
type LinkRow = { row: number; risk: string; control: string; cdc_f: number | null; cdc_i: number | null };
export type ImportPlan = {
  payload: { file: string; risks: RiskRow[]; controls: ControlRow[]; links: LinkRow[]; mappings: Array<{ kind: MappingKind; source: string; target: string | null }> };
  skipped: Skip[]; unmatched: Unmatched[];
  /** Rows whose code another row already uses: they are imported under the code with a suffix (RO04001-2). */
  repeated: Array<{ row: number; code: string; as: string }>;
  counts: { active: number; archived: number; controlsSavedDiffer: number; linksSavedDiffer: number };
};

const cut = (s: string, n: number) => s.slice(0, n);

/**
 * Turns the uploaded sheets into the rows import_matrix takes. Names are matched to the catalogs ignoring case, accents and
 * repeated spaces; a name that is not in a catalog uses the admin's choice (`choices`, by mappingKey) or stays empty, and is
 * listed in `unmatched` with how many risks use it and the closest catalog name. `known` are the controls already in the app.
 */
export function buildImport(sheets: Sheet[], ref: RefData, known: Array<{ code: string | null } & ControlRating>, choices: Record<string, string>): ImportPlan {
  const options = mappingOptions(ref);
  const skipped: Skip[] = [];
  const found = new Map<string, Unmatched>();
  const cell = (s: Sheet, r: { cells: string[] }, field: string) => { const i = s.cols[field] ?? -1; return i >= 0 ? (r.cells[i] ?? "") : ""; };
  /** The catalog entry of a name: the exact match, else the admin's choice; a name with neither is left empty. */
  const pick = (kind: MappingKind, text: string, exact: string | null | undefined): string | null => {
    if (!text) return null;
    if (exact) return exact;
    const key = mappingKey(kind, text);
    const chosen = choices[key];
    const target = chosen && options[kind].some((o) => o.id === chosen) ? chosen : null;
    const u = found.get(key);
    if (u) u.count++;
    else {
      const best = options[kind].map((o) => ({ o, s: similarity(text, o.label) })).sort((a, b) => b.s - a.s)[0];
      found.set(key, { kind, source: text, key, count: 1, closest: best && best.s >= 0.25 ? best.o : null, target });
    }
    return target;
  };
  const byName = <T extends { id: string }>(list: T[], name: (x: T) => string[], text: string) => list.find((x) => name(x).some((n) => n !== "" && normName(n) === normName(text)))?.id;

  // ---- controls ----
  const controls: ControlRow[] = [];
  const ratings = new Map<string, ControlRating>(known.flatMap((c) => (c.code ? [[c.code, asRating(c)] as const] : [])));
  let controlsSavedDiffer = 0;
  for (const s of sheets.filter((x) => x.kind === "controls")) {
    for (const r of s.rows) {
      const code = cell(s, r, "code");
      const skip = (reason: string, value?: string) => skipped.push({ sheet: "controls", file: s.file, row: r.line, code, reason, ...(value ? { value } : {}) });
      if (!code) { skip("no_code"); continue; }
      if (controls.some((c) => c.code === code)) { skip("duplicate"); continue; }
      const level = (k: keyof typeof CONTROL_MAX) => leadingDigit(cell(s, r, k)) ?? 0;
      const bad = (Object.keys(CONTROL_MAX) as Array<keyof typeof CONTROL_MAX>).find((k) => level(k) > CONTROL_MAX[k]);
      if (bad) { skip("invalid_rating", cell(s, r, bad)); continue; }
      const status = normName(cell(s, r, "status"));
      const rating: ControlRating = {
        d_responsable: level("d_responsable"), d_mejora: level("d_mejora"), d_finalidad: level("d_finalidad"), d_ejecucion: level("d_ejecucion"),
        d_frecuencia: level("d_frecuencia"), d_evidencia: level("d_evidencia"), mit_probability: level("mit_probability"), mit_impact: level("mit_impact"),
        e_eventos: leadingDigit(cell(s, r, "e_eventos")) === 1, e_diseno: leadingDigit(cell(s, r, "e_diseno")) === 1, e_evidencia: leadingDigit(cell(s, r, "e_evidencia")) === 1,
        active: status === "" || status.startsWith("activ"),
      };
      const description = cut(cell(s, r, "description"), 2000);
      controls.push({ row: r.line, code: cut(code, 40), name: cut(cell(s, r, "name") || description || code, 300), description, supervisor: cut(cell(s, r, "supervisor"), 300) || null, ...rating });
      ratings.set(code, rating);
      const calc = controlCoverage(rating, unitScale(ref, null));
      const f = parseCoverage(cell(s, r, "cdcF"));
      const i = parseCoverage(cell(s, r, "cdcI"));
      if ((f !== null && Math.abs(f - calc.calcF) > 0.0001) || (i !== null && Math.abs(i - calc.calcI) > 0.0001)) controlsSavedDiffer++;
    }
  }

  // ---- risks ----
  const risks: RiskRow[] = [];
  const riskUnit = new Map<string, string | null>();
  /** The codes the rows of one matrix code were imported under; a link names the matrix code and applies to all of them. */
  const codesOf = new Map<string, string[]>();
  const repeated: ImportPlan["repeated"] = [];
  for (const s of sheets.filter((x) => x.kind === "risks")) {
    for (const r of s.rows) {
      const original = cell(s, r, "code");
      if (!original) { skipped.push({ sheet: "risks", file: s.file, row: r.line, code: "", reason: "no_code" }); continue; }
      // The matrix repeats some codes on several rows; the app needs one code per risk, so later rows get a suffix.
      const used = codesOf.get(original) ?? [];
      const code = used.length === 0 ? cut(original, 60) : `${cut(original, 55)}-${used.length + 1}`;
      codesOf.set(original, [...used, code]);
      if (used.length > 0) repeated.push({ row: r.line, code: original, as: code });
      const text = (f: string) => cell(s, r, f);
      const unitId = pick("unit", text("unit"), byName(ref.units, (u) => [u.name], text("unit")));
      const sameName = ref.areas.filter((a) => normName(a.name) === normName(text("department")));
      const areaId = pick("department", text("department"), (sameName.find((a) => a.management_unit_id === unitId) ?? sameName[0])?.id);
      const finalUnit = ref.areas.find((a) => a.id === areaId)?.management_unit_id ?? unitId;
      let proceduresUnresolved = 0;
      const processIds = [...new Set(splitProcedures(text("procedure")).flatMap((token) => {
        const key = headerKey(token);
        const proc = ref.processes.find((p) => [p.code, p.old_code, p.name].some((v) => v && headerKey(v) === key));
        const id = pick("procedure", token, proc?.id);
        if (!id) proceduresUnresolved++;
        return id ? [id] : [];
      }))];
      // "0" in the level-3 column means the row has none.
      const event3 = /^0*$/.test(text("event3")) ? "" : text("event3");
      const l3code = /^[\d.]+/.exec(event3)?.[0] ?? event3;
      const level3 = ref.eventTypes.filter((e) => e.level === 3);
      const prefix = /^[a-z]+/i.exec(code)?.[0] ?? "";
      const typeText = text("type");
      const scale = unitScale(ref, finalUnit);
      const impacts = Object.fromEntries(scale.dimensions.flatMap((d) => {
        const i = s.impactCols[headerKey(`Impacto ${d.name.es}`)];
        return i === undefined ? [] : [[d.id, Math.min(5, leadingDigit(r.cells[i] ?? "") ?? 0)] as const];
      }));
      const st = parseStatus(text("status"));
      const registered = excelDate(text("registered"));
      const source = Object.fromEntries(Object.entries({
        unit: text("unit"), department: text("department"), procedure: text("procedure"), user: text("user"), registered: registered?.slice(0, 10) ?? text("registered"),
        plan_id: text("planId"), plan_name: text("planName"), plan_progress: text("planProgress"), inherent: text("inherent"), residual: text("residual"), status: text("status"),
      }).flatMap(([k, v]) => (v ? [[k, cut(v, 1000)] as const] : [])));
      risks.push({
        row: r.line, code,
        risk_type_id: typeText
          ? pick("risk_type", typeText, byName(ref.riskTypes, (x) => [es(x.name), en(x.name)], typeText))
          : (ref.riskTypes.find((x) => !!x.code_prefix && x.code_prefix.toLowerCase() === prefix.toLowerCase())?.id ?? null),
        management_unit_id: unitId, area_id: areaId, process_id: null, process_ids: processIds, procedures_unresolved: proceduresUnresolved,
        category_id: pick("event1", text("event1"), byName(ref.riskCategories, (c) => [es(c.name), en(c.name)], text("event1"))),
        event_type_id: pick("event3", event3, (level3.find((e) => e.code === l3code) ?? level3.find((e) => normName(e.name) === normName(event3)))?.id),
        factor_id: pick("factor", text("factor"), byName(ref.factors, (f) => [f.name], text("factor"))),
        activity: cut(text("activity"), 2000), risk: cut(text("risk"), 2000), cause: cut(text("cause"), 2000), consequence: cut(text("consequence"), 2000),
        probability: Math.min(5, Math.max(1, leadingDigit(text("probability")) ?? 1)), impacts, created_at: registered,
        state: st.state, merged: st.merged, status_text: cut(text("status"), 300), source,
      });
      riskUnit.set(code, finalUnit);
    }
  }

  // ---- links ----
  const links: LinkRow[] = [];
  let linksSavedDiffer = 0;
  for (const s of sheets.filter((x) => x.kind === "links")) {
    for (const r of s.rows) {
      const risk = cell(s, r, "risk");
      const control = cell(s, r, "control");
      const skip = (reason: string, value?: string) => skipped.push({ sheet: "links", file: s.file, row: r.line, code: risk, reason, ...(value ? { value } : {}) });
      if (!risk || !control) { skip("no_code"); continue; }
      const status = normName(cell(s, r, "status"));
      if (status !== "" && !status.startsWith("activ")) { skip("inactive_link", cell(s, r, "status")); continue; }
      // The saved coverage is kept only where it differs from strength × factor by more than 0.0001.
      const rating = ratings.get(control);
      const calc = rating ? controlCoverage(rating, unitScale(ref, riskUnit.get(codesOf.get(risk)?.[0] ?? risk) ?? null)) : null;
      const differs = (saved: number | null, value: number | undefined) => (saved !== null && value !== undefined && Math.abs(saved - value) > 0.0001 ? saved : null);
      const cdc_f = differs(parseCoverage(cell(s, r, "cdcF")), calc?.calcF);
      const cdc_i = differs(parseCoverage(cell(s, r, "cdcI")), calc?.calcI);
      const targets = (codesOf.get(risk) ?? [risk]).filter((code) => !links.some((l) => l.risk === code && l.control === control));
      if (targets.length === 0) { skip("duplicate", control); continue; }
      if (cdc_f !== null || cdc_i !== null) linksSavedDiffer++;
      for (const code of targets) links.push({ row: r.line, risk: code, control, cdc_f, cdc_i });
    }
  }

  const unmatched = [...found.values()].sort((a, b) => MAPPING_KINDS.indexOf(a.kind) - MAPPING_KINDS.indexOf(b.kind) || b.count - a.count || a.source.localeCompare(b.source));
  return {
    payload: { file: sheets.map((s) => s.file).join(", "), risks, controls, links, mappings: unmatched.map((u) => ({ kind: u.kind, source: u.source, target: u.target })) },
    skipped, unmatched, repeated,
    counts: { active: risks.filter((r) => r.state === "active").length, archived: risks.filter((r) => r.state !== "active").length, controlsSavedDiffer, linksSavedDiffer },
  };
}

/** The app's level that a result of the bank's matrix names ("4. Crítico" → critico); null when it names none. */
export function matchLevel(text: string | null | undefined, scale: ScaleSet): LevelKey | null {
  const n = normName(text ?? "");
  if (!n) return null;
  return scale.levels.find((l) => n.includes(normName(l.name.es)) || n.includes(l.key))?.key ?? null;
}

/** The columns each sheet is read from, as the workbook names them (shown in the preview next to the file's own header). */
export const EXPECTED_COLUMNS: Record<SheetKind, Array<[field: string, header: string]>> = {
  risks: [...Object.entries(RISK_COLS).map(([f, names]) => [f, names[0] ?? f] as [string, string])],
  controls: [
    ...Object.entries(CONTROL_COLS).map(([f, names]) => [f, names[0] ?? f] as [string, string]),
    ["e_eventos", "Ejecución 1"], ["e_diseno", "Ejecución 2"], ["e_evidencia", "Ejecución 3"], ["cdcF", "CDC(f)"], ["cdcI", "CDC(i)"],
  ],
  links: [["risk", "ID_Riesgo"], ["control", "ID_Control"], ["cdcF", "CDC(f)"], ["cdcI", "CDC(i)"], ["status", "estatus"]],
};
