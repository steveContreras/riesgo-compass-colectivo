import { createFileRoute } from "@tanstack/react-router";
import { OrgManager } from "@/components/org/OrgManager";

export const Route = createFileRoute("/_authenticated/organizaciones")({
  head: () => ({ meta: [{ title: "Organizaciones — Riesgo Operacional" }, { name: "description", content: "Organizaciones y datos de ejemplo." }] }),
  component: () => <OrgManager />,
});
