DROP POLICY IF EXISTS "read settings" ON public.app_settings;

CREATE POLICY "members read settings" ON public.app_settings
  FOR SELECT TO authenticated
  USING (home_organization_id IS NULL OR home_organization_id IN (SELECT public.user_org_ids()));

-- Tells a signed-in user whether this installation is tied to one organization, without saying which.
CREATE OR REPLACE FUNCTION public.home_org_set()
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$ select public.home_org_id() is not null $$;

REVOKE ALL ON FUNCTION public.home_org_set() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.home_org_set() TO authenticated, service_role;