import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { cellLevel, levelDef } from "@/lib/scoring";
import { DEFAULT_SCALE } from "@/lib/scale-default";
import { useState } from "react";
import { z } from "zod";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { lovable } from "@/integrations/lovable/index";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useI18n } from "@/lib/i18n";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Iniciar sesión — Riesgo Operacional" },
      { name: "description", content: "Accede a la matriz de riesgos operacionales." },
      { property: "og:title", content: "Iniciar sesión — Riesgo Operacional" },
      { property: "og:description", content: "Accede a la matriz de riesgos operacionales." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AuthPage,
});

const schema = z.object({ email: z.string().trim().email().max(255), password: z.string().min(8).max(128) });

function AuthPage() {
  const { t, lang, setLang } = useI18n();
  const navigate = useNavigate();
  const [mode, setMode] = useState<"in" | "up">("in");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = schema.safeParse({ email, password });
    if (!parsed.success) { toast.error(parsed.error.issues[0]?.message ?? "Error"); return; }
    setBusy(true);
    if (mode === "in") {
      const { error } = await supabase.auth.signInWithPassword(parsed.data);
      setBusy(false);
      if (error) { toast.error(error.message); return; }
      navigate({ to: "/panel" });
    } else {
      const { error } = await supabase.auth.signUp({
        ...parsed.data,
        options: { emailRedirectTo: window.location.origin, data: { full_name: name.trim().slice(0, 120) } },
      });
      setBusy(false);
      if (error) { toast.error(error.message); return; }
      setSent(true);
    }
  }

  async function google() {
    const r = await lovable.auth.signInWithOAuth("google", { redirect_uri: window.location.origin });
    if (r.error) { toast.error(r.error.message); return; }
    if (r.redirected) return;
    navigate({ to: "/panel" });
  }

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-primary p-12 text-primary-foreground lg:flex">
        <p className="text-sm uppercase tracking-widest opacity-70">{t("appName")}</p>
        <div>
          <h1 className="text-5xl leading-tight">{t("tagline")}</h1>
          <div className="mt-8 grid w-64 grid-cols-5 gap-1">
            {Array.from({ length: 25 }, (_, k) => {
              // The bank's grid: probability on the vertical axis, severity on the horizontal one.
              const sev = (k % 5) + 1, prob = 5 - Math.floor(k / 5);
              return <div key={k} className="aspect-square rounded-sm" style={{ backgroundColor: levelDef(DEFAULT_SCALE, cellLevel(DEFAULT_SCALE, prob, sev)).color }} />;
            })}
          </div>
        </div>
        <p className="text-xs opacity-60">ISO 31000 · COSO ERM · Basilea</p>
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm space-y-6">
          <div className="flex justify-end">
            <Button variant="ghost" size="sm" onClick={() => setLang(lang === "es" ? "en" : "es")}>{lang === "es" ? "English" : "Español"}</Button>
          </div>
          <h2 className="text-3xl">{mode === "in" ? t("signIn") : t("signUp")}</h2>
          {sent ? (
            <p className="rounded border bg-card p-4 text-sm">{t("checkEmail")}</p>
          ) : (
            <form onSubmit={submit} className="space-y-4">
              {mode === "up" && (
                <div className="space-y-1.5"><Label htmlFor="name">{t("fullName")}</Label><Input id="name" value={name} onChange={(e) => setName(e.target.value)} /></div>
              )}
              <div className="space-y-1.5"><Label htmlFor="email">{t("email")}</Label><Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></div>
              <div className="space-y-1.5"><Label htmlFor="password">{t("password")}</Label><Input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required /></div>
              <Button type="submit" className="w-full" disabled={busy}>{mode === "in" ? t("signIn") : t("signUp")}</Button>
            </form>
          )}
          <div className="flex items-center gap-3 text-xs text-muted-foreground"><div className="h-px flex-1 bg-border" />{t("or")}<div className="h-px flex-1 bg-border" /></div>
          <Button type="button" onClick={google} className="w-full border border-[#747775] bg-[#FFFFFF] text-[#1F1F1F] hover:bg-[#F2F2F2]">
            <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"><path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"/><path fill="#FBBC05" d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"/><path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"/></svg>
            {t("continueGoogle")}
          </Button>
          <button type="button" className="w-full text-sm text-muted-foreground underline-offset-4 hover:underline" onClick={() => { setMode(mode === "in" ? "up" : "in"); setSent(false); }}>
            {mode === "in" ? t("signUp") : t("signIn")}
          </button>
        </div>
      </div>
    </div>
  );
}
