import { createFileRoute, redirect } from "@tanstack/react-router";
import { meQuery } from "@/lib/queries";
import { OrgManager } from "@/components/org/OrgManager";

export const Route = createFileRoute("/_authenticated/organizaciones")({
  head: () => ({ meta: [{ title: "Organizaciones — Riesgo Operacional" }, { name: "description", content: "Organizaciones y datos de ejemplo." }] }),
  // One organization per installation: with a home organization there is nothing to switch or create.
  loader: async ({ context }) => {
    const me = await context.queryClient.ensureQueryData(meQuery);
    if (me.homeOrg) throw redirect({ to: "/panel" });
  },
  component: () => <OrgManager />,
});
