DROP POLICY IF EXISTS "read processes" ON public.processes;
CREATE POLICY "read processes" ON public.processes FOR SELECT TO authenticated
USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)) OR area_id = (SELECT public.user_area_id()));
DROP POLICY IF EXISTS "read impact cats" ON public.impact_categories;
CREATE POLICY "read impact cats" ON public.impact_categories FOR SELECT TO authenticated
USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)) OR (SELECT public.user_area_id()) IS NOT NULL);
DROP POLICY IF EXISTS "read risk cats" ON public.risk_categories;
CREATE POLICY "read risk cats" ON public.risk_categories FOR SELECT TO authenticated
USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)) OR (SELECT public.user_area_id()) IS NOT NULL);