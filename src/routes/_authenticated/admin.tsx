import { createFileRoute, redirect } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useI18n } from "@/lib/i18n";
import { meQuery, refQuery, usersQuery } from "@/lib/queries";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({ meta: [{ title: "Administración — Riesgo Operacional" }, { name: "description", content: "Áreas, procesos, pesos y usuarios." }, { property: "og:title", content: "Administración" }, { property: "og:description", content: "Áreas, procesos, pesos y usuarios." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  loader: async ({ context }) => {
    const me = await context.queryClient.ensureQueryData(meQuery);
    if (!me.isAdmin) throw redirect({ to: "/panel" });
    await Promise.all([context.queryClient.ensureQueryData(refQuery), context.queryClient.ensureQueryData(usersQuery)]);
  },
  component: Admin,
});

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
  return (
    <div className="space-y-6">
      <h1 className="text-3xl">{t("navAdmin")}</h1>
      <Tabs defaultValue="areas">
        <TabsList>
          <TabsTrigger value="areas">{t("areasProcesses")}</TabsTrigger>
          <TabsTrigger value="weights">{t("impactWeights")}</TabsTrigger>
          <TabsTrigger value="users">{t("users")}</TabsTrigger>
        </TabsList>
        <TabsContent value="areas"><Areas /></TabsContent>
        <TabsContent value="weights"><Weights /></TabsContent>
        <TabsContent value="users"><Users /></TabsContent>
      </Tabs>
    </div>
  );
}

function Areas() {
  const { t } = useI18n();
  const run = useRun();
  const { data: ref } = useSuspenseQuery(refQuery);
  const [area, setArea] = useState("");
  const [proc, setProc] = useState<Record<string, string>>({});
  return (
    <div className="space-y-4">
      <form className="flex max-w-md gap-2" onSubmit={(e) => { e.preventDefault(); if (area.trim()) { run(supabase.from("areas").insert({ name: area.trim().slice(0, 120) })); setArea(""); } }}>
        <Input aria-label={t("newArea")} placeholder={t("newArea")} value={area} onChange={(e) => setArea(e.target.value)} />
        <Button type="submit">{t("add")}</Button>
      </form>
      <div className="grid gap-4 md:grid-cols-2">
        {ref.areas.map((a) => (
          <Card key={a.id}>
            <CardHeader className="flex-row items-center justify-between space-y-0">
              <CardTitle className="text-lg">{a.name}</CardTitle>
              <Button size="icon" variant="ghost" aria-label={`${t("delete")} ${a.name}`} onClick={() => confirm(t("delete_confirm")) && run(supabase.from("areas").delete().eq("id", a.id))}><Trash2 /></Button>
            </CardHeader>
            <CardContent className="space-y-2">
              {ref.processes.filter((p) => p.area_id === a.id).map((p) => (
                <div key={p.id} className="flex items-center justify-between border-t pt-2 text-sm">
                  <span>{p.name}</span>
                  <Button size="icon" variant="ghost" aria-label={`${t("delete")} ${p.name}`} onClick={() => run(supabase.from("processes").delete().eq("id", p.id))}><Trash2 /></Button>
                </div>
              ))}
              <form className="flex gap-2 pt-2" onSubmit={(e) => { e.preventDefault(); const v = (proc[a.id] ?? "").trim(); if (v) { run(supabase.from("processes").insert({ area_id: a.id, name: v.slice(0, 120) })); setProc({ ...proc, [a.id]: "" }); } }}>
                <Input aria-label={`${t("newProcess")} ${a.name}`} placeholder={t("newProcess")} value={proc[a.id] ?? ""} onChange={(e) => setProc({ ...proc, [a.id]: e.target.value })} />
                <Button type="submit" variant="outline">{t("add")}</Button>
              </form>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}

function Weights() {
  const { t, loc } = useI18n();
  const run = useRun();
  const { data: ref } = useSuspenseQuery(refQuery);
  const [w, setW] = useState<Record<string, string>>(Object.fromEntries(ref.impacts.map((c) => [c.id, String(c.weight)])));
  const total = ref.impacts.reduce((s, c) => s + (Number(w[c.id]) || 0), 0);
  async function save() {
    for (const c of ref.impacts) await run(supabase.from("impact_categories").update({ weight: Math.max(0, Number(w[c.id]) || 0) }).eq("id", c.id));
    toast.success(t("saved"));
  }
  return (
    <Card className="max-w-xl">
      <CardContent className="space-y-3 pt-6">
        {ref.impacts.map((c) => (
          <div key={c.id} className="grid grid-cols-[minmax(0,1fr)_6rem_4rem] items-center gap-3">
            <label htmlFor={`w-${c.id}`}>{loc(c.name)}</label>
            <Input id={`w-${c.id}`} inputMode="decimal" value={w[c.id] ?? ""} onChange={(e) => setW({ ...w, [c.id]: e.target.value.replace(/[^\d.]/g, "") })} />
            <span className="text-right text-sm text-muted-foreground">{total ? Math.round(((Number(w[c.id]) || 0) / total) * 100) : 0}%</span>
          </div>
        ))}
        <Button onClick={save}>{t("saveChanges")}</Button>
      </CardContent>
    </Card>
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
  const [role, setRole] = useState<"owner" | "admin">("owner");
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
        <select aria-label={t("role")} className={sel} value={role} onChange={(e) => setRole(e.target.value === "admin" ? "admin" : "owner")}>
          <option value="owner">{t("owner")}</option>
          <option value="admin">{t("admin")}</option>
        </select>
        <select aria-label={t("area")} className={sel} value={area} onChange={(e) => setArea(e.target.value)}>
          <option value="">—</option>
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
                    <option value="">—</option>
                    {ref.areas.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </td>
                <td className="px-3 py-2">
                  <select aria-label={`${t("role")} ${u.email}`} className={sel} value={u.isAdmin ? "admin" : "owner"} disabled={u.id === me.id}
                    onChange={(e) => run(supabase.from("organization_members").update({ role: e.target.value === "admin" ? "admin" : "owner" }).eq("id", u.memberId))}>
                    <option value="owner">{t("owner")}</option>
                    <option value="admin">{t("admin")}</option>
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
      {me.org && me.org.template !== "blank" && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded border bg-card p-4">
          <p className="text-sm text-muted-foreground">{t("sampleData")}: {me.org.name}</p>
          <Button variant="outline" onClick={resetDemo}>{t("resetDemo")}</Button>
        </div>
      )}
    </div>
  );
}
