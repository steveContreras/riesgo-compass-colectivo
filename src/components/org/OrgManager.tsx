import { useState } from "react";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useI18n, type TKey } from "@/lib/i18n";
import { meQuery } from "@/lib/queries";

const templates = ["retail", "fintech", "blank"] as const;

/** Makes an organization the active one, then reloads every query for the new tenant. */
export function useSwitchOrg() {
  const qc = useQueryClient();
  return async (orgId: string) => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) return;
    const { error } = await supabase.from("profiles").update({ current_org_id: orgId }).eq("id", data.user.id);
    if (error) { toast.error(error.message); return; }
    await qc.resetQueries();
  };
}

export function OrgManager({ firstTime = false }: { firstTime?: boolean }) {
  const { t } = useI18n();
  const qc = useQueryClient();
  const switchOrg = useSwitchOrg();
  const { data: me } = useQuery(meQuery);
  const [name, setName] = useState("");
  const [tpl, setTpl] = useState<(typeof templates)[number]>("retail");
  const [busy, setBusy] = useState(false);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    const { error } = await supabase.rpc("create_organization", { _name: name.trim().slice(0, 120), _template: tpl });
    setBusy(false);
    if (error) { toast.error(error.message); return; }
    toast.success(t("orgCreated"));
    setName("");
    await qc.resetQueries();
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-3xl">{firstTime ? t("noOrgTitle") : t("orgs")}</h1>
        <p className="mt-2 text-muted-foreground">{firstTime ? t("noOrgText") : t("orgsIntro")}</p>
      </div>
      {!firstTime && (me?.memberships.length ?? 0) > 0 && (
        <div className="divide-y rounded border bg-card">
          {me?.memberships.map((o) => (
            <div key={o.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate font-medium">{o.name}</p>
                <p className="text-sm text-muted-foreground">
                  {o.role === "admin" ? t("admin") : t("owner")}
                  {o.template !== "blank" && ` · ${t("sampleData")}`}
                </p>
              </div>
              {o.id === me.org?.id ? (
                <span className="text-sm font-medium text-primary">{t("current")}</span>
              ) : (
                <Button size="sm" variant="outline" onClick={() => switchOrg(o.id)}>{t("use")}</Button>
              )}
            </div>
          ))}
        </div>
      )}
      <Card>
        <CardHeader><CardTitle className="text-lg">{t("newOrg")}</CardTitle></CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={create}>
            <div className="space-y-1.5">
              <Label htmlFor="org-name">{t("orgName")}</Label>
              <Input id="org-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder="Banco Andino" />
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">{t("template")}</legend>
              {templates.map((k) => (
                <label key={k} className="flex items-center gap-2 text-sm">
                  <input type="radio" name="tpl" value={k} checked={tpl === k} onChange={() => setTpl(k)} />
                  {t(`tpl_${k}` as TKey)}
                </label>
              ))}
            </fieldset>
            <Button type="submit" disabled={busy || !name.trim()}>{t("createOrg")}</Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
