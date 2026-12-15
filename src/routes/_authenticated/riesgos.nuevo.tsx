import { createFileRoute } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { RiskForm } from "@/components/risk/RiskForm";
import { useI18n } from "@/lib/i18n";
import { meQuery, refQuery } from "@/lib/queries";

export const Route = createFileRoute("/_authenticated/riesgos/nuevo")({
  head: () => ({ meta: [{ title: "Nuevo riesgo — Riesgo Operacional" }, { name: "description", content: "Registrar un riesgo operacional." }, { property: "og:title", content: "Nuevo riesgo" }, { property: "og:description", content: "Registrar un riesgo operacional." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary_large_image" }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(refQuery),
  component: NewRisk,
});

function NewRisk() {
  const { t } = useI18n();
  const { data: me } = useSuspenseQuery(meQuery);
  const { data: ref } = useSuspenseQuery(refQuery);
  if (!me.isAdmin && !me.profile?.area_id) return <p className="rounded border bg-card p-6">{t("noArea")}</p>;
  return (
    <div className="space-y-6">
      <h1 className="text-3xl">{t("navNew")}</h1>
      <RiskForm risk={null} me={me} ref={ref} />
    </div>
  );
}
