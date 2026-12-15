DROP POLICY IF EXISTS "read areas" ON public.areas;
CREATE POLICY "read areas" ON public.areas FOR SELECT TO authenticated
USING ((SELECT public.has_role((SELECT auth.uid()), 'admin'::public.app_role)) OR id = (SELECT public.user_area_id()));