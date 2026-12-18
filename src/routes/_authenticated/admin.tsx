import { createFileRoute, redirect } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useI18n } from "@/lib/i18n";
import { meQuery, refQuery, usersQuery } from "@/lib/queries";
import { Catalogs, CatalogsReadOnly, UnitsDepartments } from "@/components/admin/Catalogs";
import { Methodology } from "@/components/admin/Methodology";
import { MatrixImport } from "@/components/admin/MatrixImport";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({ meta: [{ title: "Administración — Riesgo Operacional" }, { name: "description", content: "Gerencias, departamentos, catálogos, metodología y usuarios." }, { property: "og:title", content: "Administración" }, { property: "og:description", content: "Gerencias, departamentos, catálogos, metodología y usuarios." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  loader: async ({ context }) => {
    const me = await context.queryClient.ensureQueryData(meQuery);
    // Risk analysts read the catalogs and weights; users and access are for administrators only.
    if (!me.isStaff) throw redirect({ to: "/panel" });
    await Promise.all([context.queryClient.ensureQueryData(refQuery), ...(me.isAdmin ? [context.queryClient.ensureQueryData(usersQuery)] : [])]);
  },
  component: Admin,
});

const ROLES = ["owner", "analyst", "admin"] as const;
type Role = (typeof ROLES)[number];
const asRole = (v: string): Role => ROLES.find((r) => r === v) ?? "owner";

function useRun() {
  const qc = useQueryClient();
  return async (p: PromiseLike<{ error: { message: string } | null }>) => {
    const { error } = await p;
    if (error) toast.error(error.message);
    await qc.invalidateQueries();
  };
}

function Admin() {
  const { t } = useI18n();
  const { data: me } = useSuspenseQuery(meQuery);
  const ro = !me.isAdmin;
  return (
    <CatalogsReadOnly value={ro}>
    <div className="space-y-6">
      <h1 className="text-3xl">{t("navAdmin")}</h1>
      {ro && <p data-testid="admin-read-only" className="rounded border bg-card p-3 text-sm text-muted-foreground">{t("readOnlyCatalogs")}</p>}
      <Tabs defaultValue="areas">
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="areas">{t("areasProcesses")}</TabsTrigger>
          <TabsTrigger value="catalogs">{t("catalogs")}</TabsTrigger>
          <TabsTrigger value="method">{t("methodology")}</TabsTrigger>
          {!ro && <TabsTrigger value="matrix">{t("matrixImport")}</TabsTrigger>}
          {!ro && <TabsTrigger value="users">{t("users")}</TabsTrigger>}
        </TabsList>
        <TabsContent value="areas"><UnitsDepartments /></TabsContent>
        <TabsContent value="catalogs"><Catalogs /></TabsContent>
        <TabsContent value="method"><Methodology readOnly={ro} /></TabsContent>
        {!ro && <TabsContent value="matrix"><MatrixImport /></TabsContent>}
        {!ro && <TabsContent value="users"><Users /></TabsContent>}
      </Tabs>
    </div>
    </CatalogsReadOnly>
  );
}

function Users() {
  const { t } = useI18n();
  const run = useRun();
  const qc = useQueryClient();
  const { data: users } = useSuspenseQuery(usersQuery);
  const { data: ref } = useSuspenseQuery(refQuery);
  const { data: me } = useSuspenseQuery(meQuery);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("owner");
  const [area, setArea] = useState("");

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim()) return;
    const { error } = await supabase.rpc("add_member_by_email", { _email: email.trim(), _role: role, _area: (area || null) as string });
    if (error) { toast.error(error.message); return; }
    toast.success(t("memberAdded"));
    setEmail("");
    await qc.invalidateQueries({ queryKey: ["users"] });
  }

  async function resetDemo() {
    if (!confirm(t("resetDemoConfirm"))) return;
    const { error } = await supabase.rpc("reset_demo_data");
    if (error) { toast.error(error.message); return; }
    toast.success(t("resetDone"));
    await qc.invalidateQueries();
  }

  const sel = "h-9 rounded border bg-card px-2";
  return (
    <div className="space-y-4">
      <form className="flex flex-wrap items-end gap-2" onSubmit={add}>
        <Input className="max-w-xs" type="email" aria-label={t("email")} placeholder={t("email")} value={email} onChange={(e) => setEmail(e.target.value)} />
        <select aria-label={t("role")} className={sel} value={role} onChange={(e) => setRole(asRole(e.target.value))}>
          {ROLES.map((r) => <option key={r} value={r}>{t(r)}</option>)}
        </select>
        <select aria-label={t("area")} className={sel} value={area} onChange={(e) => setArea(e.target.value)}>
          <option value="">{t("noAreaShort")}</option>
          {ref.areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <Button type="submit">{t("addMember")}</Button>
      </form>
      <div className="overflow-x-auto rounded border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-muted-foreground"><tr><th className="px-3 py-2 font-medium">{t("fullName")}</th><th className="px-3 py-2 font-medium">{t("email")}</th><th className="px-3 py-2 font-medium">{t("area")}</th><th className="px-3 py-2 font-medium">{t("role")}</th><th /></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.memberId} className="border-t">
                <td className="px-3 py-2">{u.full_name}</td>
                <td className="px-3 py-2">{u.email}</td>
                <td className="px-3 py-2">
                  <select aria-label={`${t("area")} ${u.email}`} className={sel} value={u.area_id ?? ""} disabled={u.id === me.id} onChange={(e) => run(supabase.from("organization_members").update({ area_id: e.target.value || null }).eq("id", u.memberId))}>
                    <option value="">{t("noAreaShort")}</option>
                    {ref.areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </td>
                <td className="px-3 py-2">
                  <select aria-label={`${t("role")} ${u.email}`} className={sel} value={u.role} disabled={u.id === me.id}
                    onChange={(e) => run(supabase.from("organization_members").update({ role: asRole(e.target.value) }).eq("id", u.memberId))}>
                    {ROLES.map((r) => <option key={r} value={r}>{t(r)}</option>)}
                  </select>
                </td>
                <td className="px-3 py-2 text-right">
                  {u.id !== me.id && <Button size="icon" variant="ghost" aria-label={`${t("removeMember")} ${u.email}`} onClick={() => confirm(t("delete_confirm")) && run(supabase.from("organization_members").delete().eq("id", u.memberId))}><Trash2 /></Button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {me.org && !me.homeOrg && me.org.template !== "blank" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded border bg-card p-4">
          <p className="text-sm text-muted-foreground">{t("sampleData")}: {me.org.name}</p>
          <Button variant="outline" onClick={resetDemo}>{t("resetDemo")}</Button>
        </div>
      )}
    </div>
  );
}
