import { createFileRoute, Link, Outlet, redirect, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { meQuery, notificationsQuery } from "@/lib/queries";
import { OrgManager, useSwitchOrg } from "@/components/org/OrgManager";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth" });
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(meQuery),
  component: Layout,
});

function Layout() {
  const { t, lang, setLang } = useI18n();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: me } = useQuery(meQuery);
  const { data: notes } = useQuery(notificationsQuery);
  const unread = (notes ?? []).filter((n) => !n.read).length;
  const switchOrg = useSwitchOrg();
  const fallbackOrg = !me?.org && !me?.homeOrg ? me?.memberships[0]?.id : undefined;
  useEffect(() => { if (fallbackOrg) void switchOrg(fallbackOrg); }, [fallbackOrg]); // eslint-disable-line react-hooks/exhaustive-deps

  async function signOut() {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  }

  const link = "rounded px-3 py-1.5 text-sm text-primary-foreground/75 hover:text-primary-foreground";
  const active = { className: "bg-primary-foreground/15 text-primary-foreground" };
  return (
    <div className="min-h-screen">
      <header className="bg-primary text-primary-foreground">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Link to="/panel" className="font-display text-lg">{t("appName")}</Link>
          <nav className="flex flex-wrap gap-1">
            <Link to="/panel" className={link} activeProps={active}>{t("navPanel")}</Link>
            <Link to="/riesgos" className={link} activeProps={active} activeOptions={{ exact: true }}>{t("navRisks")}</Link>
            <Link to="/riesgos/nuevo" className={link} activeProps={active}>{t("navNew")}</Link>
            <Link to="/eventos" className={link} activeProps={active}>{t("navEvents")}</Link>
            <Link to="/planes" className={link} activeProps={active}>{t("navPlans")}</Link>
            {me?.isStaff && <Link to="/controles" className={link} activeProps={active}>{t("navControls")}</Link>}
            <Link to="/alertas" className={link} activeProps={active}>
              {t("navAlerts")}{unread > 0 && <span className="ml-1 rounded-full bg-destructive px-1.5 text-xs text-primary-foreground">{unread}</span>}
            </Link>
            {me?.isStaff && <Link to="/admin" className={link} activeProps={active}>{t("navAdmin")}</Link>}
          </nav>
          <div className="ml-auto flex items-center gap-2 text-sm">
            {me?.org && !me.homeOrg && (
              <select aria-label={t("switchOrg")} className="h-8 max-w-48 truncate rounded border border-primary-foreground/30 bg-primary px-2 text-primary-foreground" value={me.org.id}
                onChange={(e) => (e.target.value === "__manage" ? navigate({ to: "/organizaciones" }) : switchOrg(e.target.value))}>
                {me.memberships.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                <option value="__manage">{t("newOrg")}…</option>
              </select>
            )}
            <span className="hidden opacity-75 sm:inline">{me?.profile?.full_name ?? me?.email} · {me?.isAdmin ? t("admin") : me?.isStaff ? t("analyst") : t("owner")}</span>
            <Button size="sm" variant="ghost" className="text-primary-foreground hover:bg-primary-foreground/15 hover:text-primary-foreground" onClick={() => setLang(lang === "es" ? "en" : "es")}>{lang === "es" ? "EN" : "ES"}</Button>
            <Button size="sm" variant="secondary" onClick={signOut}>{t("signOut")}</Button>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-8">{me && !me.org && me.homeOrg ? <p className="rounded border bg-card p-6">{t("noAccess")}</p> : me && !me.org && me.memberships.length === 0 ? <OrgManager firstTime /> : me?.org ? <Outlet /> : null}</main>
    </div>
  );
}
