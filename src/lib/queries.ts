import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { parseScale, type ScaleSet } from "./scoring";

function must<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

export const meQuery = queryOptions({
  queryKey: ["me"],
  queryFn: async () => {
    const { data } = await supabase.auth.getUser();
    const user = data.user;
    if (!user) throw new Error("Not signed in");
    const [p, m, st, hs] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
      supabase.from("organization_members").select("organization_id, role, area_id, organizations(id, name, template)").eq("user_id", user.id),
      supabase.from("app_settings").select("home_organization_id").maybeSingle(),
      supabase.rpc("home_org_set"),
    ]);
    // One organization per installation: when a home organization is set it is the only one, whatever the profile says.
    // Only its members can read which one it is; everyone else just learns that one is set and gets no organization.
    const homeSet = !!must(hs);
    const home = must(st)?.home_organization_id ?? null;
    const base = must(p);
    const memberships = (must(m) ?? []).filter((x) => !homeSet || x.organization_id === home).flatMap((x) =>
      x.organizations ? [{ id: x.organizations.id, name: x.organizations.name, template: x.organizations.template, role: x.role, areaId: x.area_id }] : [],
    );
    const current = memberships.find((o) => o.id === (homeSet ? home : base?.current_org_id)) ?? null;
    // Role and area come from the membership in the active organization.
    const profile = base ? { ...base, area_id: current?.areaId ?? null } : null;
    return { id: user.id, email: user.email ?? "", profile, memberships, org: current, homeOrg: homeSet,
      isAdmin: current?.role === "admin",
      /** Risk department staff: administrators and risk analysts. Use it for Risk work; isAdmin only for administration. */
      isStaff: current?.role === "admin" || current?.role === "analyst",
    };
  },
});

/** Reads every row of a list that can pass the 1,000-row response cap. */
async function allRows<T>(page: (from: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const p = must(await page(rows.length)) ?? [];
    rows.push(...p);
    if (p.length === 0) break;
  }
  return rows;
}

async function fetchRef() {
  const [areas, processes, companies, scaleRows, cats, units, riskTypes, eventTypes, factors, lines] = await Promise.all([
    allRows((from) => supabase.from("areas").select("*").order("name").order("id").range(from, from + 999)),
    allRows((from) => supabase.from("processes").select("*").order("name").order("id").range(from, from + 999)),
    supabase.from("companies").select("*").order("is_default", { ascending: false }).order("name"),
    supabase.from("scale_sets").select("company_id, config"),
    supabase.from("risk_categories").select("*").order("sort_order"),
    supabase.from("management_units").select("*").order("name"),
    supabase.from("risk_types").select("*").order("sort_order"),
    allRows((from) => supabase.from("event_types").select("*").order("code").order("id").range(from, from + 999)),
    supabase.from("risk_factors").select("*").order("sort_order").order("name"),
    supabase.from("business_lines").select("*").order("name"),
  ]);
  return {
    areas,
    processes,
    companies: must(companies) ?? [],
    /** Each company's scale set, by company id. */
    scales: Object.fromEntries((must(scaleRows) ?? []).flatMap((r) => {
      const scale = parseScale(r.config);
      return scale ? [[r.company_id, scale] as const] : [];
    })) as Record<string, ScaleSet>,
    riskCategories: must(cats) ?? [],
    units: must(units) ?? [],
    riskTypes: must(riskTypes) ?? [],
    eventTypes,
    factors: must(factors) ?? [],
    businessLines: must(lines) ?? [],
  };
}
/** The organization's catalogs: companies with their scale sets, management units, departments (areas), procedures (processes), types, factors and lines. */
export type RefData = Awaited<ReturnType<typeof fetchRef>>;
export const refQuery = queryOptions({ queryKey: ["ref"], queryFn: fetchRef });

// A risk's controls come through the risk_controls links: one catalog control can be linked to several risks.
// Each control carries the coverage saved on that link (cdc_f_saved / cdc_i_saved), which scoring uses instead of the calculated one.
const riskSelect = "*, risk_processes(process_id), risk_controls(cdc_f_saved, cdc_i_saved, controls(*))";
type Linked = { process_id: string | null; risk_processes: Array<{ process_id: string }>; risk_controls: Array<{ cdc_f_saved: number | null; cdc_i_saved: number | null; controls: Tables<"controls"> | null }> };
const withControls = <T extends Linked>({ risk_controls, risk_processes, ...r }: T) => ({
  ...r, process_ids: risk_processes.length ? risk_processes.map((p) => p.process_id) : r.process_id ? [r.process_id] : [], controls: risk_controls.flatMap((k) => (k.controls ? [{ ...k.controls, cdc_f_saved: k.cdc_f_saved, cdc_i_saved: k.cdc_i_saved }] : [])),
});

export const risksQuery = queryOptions({
  queryKey: ["risks"],
  queryFn: async () =>
    (await allRows((from) => supabase.from("risks").select(riskSelect).is("archived_at", null).order("created_at", { ascending: false }).order("id").range(from, from + 999))).map(withControls),
});

/** Archived risks are hidden everywhere by default; the matrix loads them only on request. */
export const archivedRisksQuery = queryOptions({
  queryKey: ["risks", "archived"],
  queryFn: async () =>
    (await allRows((from) => supabase.from("risks").select(riskSelect).not("archived_at", "is", null).order("created_at", { ascending: false }).order("id").range(from, from + 999))).map(withControls),
});

/** The organization's control catalog, with how many risks use each control (counting risks the reader may not see). */
export const controlsQuery = queryOptions({
  queryKey: ["controls"],
  queryFn: async () => {
    const [rows, usage] = await Promise.all([
      allRows((from) => supabase.from("controls").select("*").order("code", { nullsFirst: false }).order("name").order("id").range(from, from + 999)),
      supabase.rpc("control_usage"),
    ]);
    const used = new Map((must(usage) ?? []).map((u) => [u.control_id, u.risks]));
    return rows.map((c) => ({ ...c, usage: used.get(c.id) ?? 0 }));
  },
});
export type CatalogControl = Tables<"controls"> & { usage: number };

/** The recorded changes to a company's scale set, newest first. */
export const scaleChangesQuery = (companyId: string) =>
  queryOptions({
    queryKey: ["scale-changes", companyId],
    queryFn: async () => must(await supabase.from("scale_set_changes").select("*").eq("company_id", companyId).order("created_at", { ascending: false }).limit(50)) ?? [],
  });

export const riskQuery = (id: string) =>
  queryOptions({
    queryKey: ["risk", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("risks")
        .select("*, risk_processes(process_id), risk_controls(cdc_f_saved, cdc_i_saved, controls(*)), risk_changes(*), events(*)")
        .eq("id", id)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data ? withControls(data) : null;
    },
  });

const eventsPage = async (from: number) =>
  must(await supabase.from("events").select("*, risks(id, code, risk, assigned_to, assigned_name)").order("created_at", { ascending: false }).order("id").range(from, from + 999)) ?? [];

/** Every event the user may see (RLS decides), newest first, with the reporter's name when the user may read it. */
export const eventsQuery = queryOptions({
  queryKey: ["events"],
  queryFn: async () => {
    const rows: Awaited<ReturnType<typeof eventsPage>> = [];
    for (;;) {
      const page = await eventsPage(rows.length);
      rows.push(...page);
      if (page.length === 0) break;
    }
    const profiles = must(await supabase.from("profiles").select("id, full_name, email")) ?? [];
    return rows.map((e) => {
      const p = profiles.find((x) => x.id === e.reported_by);
      return { ...e, reporter: p?.full_name || p?.email || "" };
    });
  },
});

export const eventQuery = (id: string) =>
  queryOptions({
    queryKey: ["events", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("events").select("*").eq("id", id).maybeSingle();
      if (error) throw new Error(error.message);
      return data;
    },
  });

const planSelect = "*, risks(id, code, risk, area_id), action_plan_updates(*)";
const plansPage = async (from: number) =>
  must(await supabase.from("action_plans").select(planSelect).order("due_date").order("id").range(from, from + 999)) ?? [];

/** Every action plan the user may see (RLS decides), with its update log. The risk is null when the user can't see it. */
export const plansQuery = queryOptions({
  queryKey: ["plans"],
  queryFn: async () => {
    const rows: Awaited<ReturnType<typeof plansPage>> = [];
    for (;;) {
      const page = await plansPage(rows.length);
      rows.push(...page);
      if (page.length === 0) break;
    }
    return rows;
  },
});

export const riskPlansQuery = (riskId: string) =>
  queryOptions({
    queryKey: ["plans", riskId],
    queryFn: async () => must(await supabase.from("action_plans").select(planSelect).eq("risk_id", riskId).order("due_date").order("id")) ?? [],
  });

/** The admin's choices for names of the bank's matrix that are not in the catalogs, remembered between imports. */
export const importMappingsQuery = queryOptions({
  queryKey: ["import-mappings"],
  queryFn: async () => must(await supabase.from("import_mappings").select("kind, source, target_id")) ?? [],
});

/** The latest imports of the bank's matrix (without the data kept to undo them). */
export const matrixImportsQuery = queryOptions({
  queryKey: ["matrix-imports"],
  queryFn: async () => must(await supabase.from("matrix_imports").select("id, file_name, created_at, created_by_name, summary, undone_at, undone_by_name").order("created_at", { ascending: false }).limit(10)) ?? [],
});

export const notificationsQuery = queryOptions({
  queryKey: ["notifications"],
  queryFn: async () =>
    must(await supabase.from("notifications").select("*").order("created_at", { ascending: false }).limit(200)) ?? [],
});

export const usersQuery = queryOptions({
  queryKey: ["users"],
  queryFn: async () => {
    const [m, p, st] = await Promise.all([
      supabase.from("organization_members").select("id, user_id, role, area_id, organization_id").order("created_at"),
      supabase.from("profiles").select("id, full_name, email"),
      supabase.from("app_settings").select("home_organization_id").maybeSingle(),
    ]);
    const home = must(st)?.home_organization_id ?? null;
    const profiles = must(p) ?? [];
    const { data: me } = await supabase.auth.getUser();
    const { data: prof } = await supabase.from("profiles").select("current_org_id").eq("id", me.user?.id ?? "").maybeSingle();
    return (must(m) ?? [])
      .filter((x) => x.organization_id === (home ?? prof?.current_org_id))
      .map((x) => {
        const u = profiles.find((y) => y.id === x.user_id);
        return { memberId: x.id, id: x.user_id, full_name: u?.full_name ?? null, email: u?.email ?? "", area_id: x.area_id, role: x.role, isStaff: x.role === "admin" || x.role === "analyst" };
      });
  },
});
