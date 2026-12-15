import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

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
    const [p, m] = await Promise.all([
      supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
      supabase.from("organization_members").select("organization_id, role, area_id, organizations(id, name, template)").eq("user_id", user.id),
    ]);
    const base = must(p);
    const memberships = (must(m) ?? []).flatMap((x) =>
      x.organizations ? [{ id: x.organizations.id, name: x.organizations.name, template: x.organizations.template, role: x.role, areaId: x.area_id }] : [],
    );
    const current = memberships.find((o) => o.id === base?.current_org_id) ?? null;
    // Role and area come from the membership in the active organization.
    const profile = base ? { ...base, area_id: current?.areaId ?? null } : null;
    return { id: user.id, email: user.email ?? "", profile, memberships, org: current, isAdmin: current?.role === "admin" };
  },
});

export const refQuery = queryOptions({
  queryKey: ["ref"],
  queryFn: async () => {
    const [areas, processes, impacts, cats] = await Promise.all([
      supabase.from("areas").select("*").order("name"),
      supabase.from("processes").select("*").order("name"),
      supabase.from("impact_categories").select("*").order("sort_order"),
      supabase.from("risk_categories").select("*").order("sort_order"),
    ]);
    return {
      areas: must(areas) ?? [],
      processes: must(processes) ?? [],
      impacts: (must(impacts) ?? []).map((c) => ({ ...c, weight: Number(c.weight) })),
      riskCategories: must(cats) ?? [],
    };
  },
});

export const risksQuery = queryOptions({
  queryKey: ["risks"],
  queryFn: async () =>
    must(await supabase.from("risks").select("*, controls(description, design, effectiveness)").is("archived_at", null).order("created_at", { ascending: false })) ?? [],
});

/** Archived risks are hidden everywhere by default; the matrix loads them only on request. */
export const archivedRisksQuery = queryOptions({
  queryKey: ["risks", "archived"],
  queryFn: async () =>
    must(await supabase.from("risks").select("*, controls(description, design, effectiveness)").not("archived_at", "is", null).order("created_at", { ascending: false })) ?? [],
});

export const riskQuery = (id: string) =>
  queryOptions({
    queryKey: ["risk", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("risks")
        .select("*, controls(*), risk_changes(*), events(*)")
        .eq("id", id)
        .maybeSingle();
      if (error) throw new Error(error.message);
      return data;
    },
  });

export const notificationsQuery = queryOptions({
  queryKey: ["notifications"],
  queryFn: async () =>
    must(await supabase.from("notifications").select("*").order("created_at", { ascending: false }).limit(200)) ?? [],
});

export const usersQuery = queryOptions({
  queryKey: ["users"],
  queryFn: async () => {
    const [m, p] = await Promise.all([
      supabase.from("organization_members").select("id, user_id, role, area_id, organization_id").order("created_at"),
      supabase.from("profiles").select("id, full_name, email"),
    ]);
    const profiles = must(p) ?? [];
    const { data: me } = await supabase.auth.getUser();
    const { data: prof } = await supabase.from("profiles").select("current_org_id").eq("id", me.user?.id ?? "").maybeSingle();
    return (must(m) ?? [])
      .filter((x) => x.organization_id === prof?.current_org_id)
      .map((x) => {
        const u = profiles.find((y) => y.id === x.user_id);
        return { memberId: x.id, id: x.user_id, full_name: u?.full_name ?? null, email: u?.email ?? "", area_id: x.area_id, isAdmin: x.role === "admin" };
      });
  },
});

export const asImpacts = (v: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  if (v && typeof v === "object") for (const [k, n] of Object.entries(v as Record<string, unknown>)) if (typeof n === "number") out[k] = n;
  return out;
};
