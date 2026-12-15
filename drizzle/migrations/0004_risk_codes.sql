ALTER TABLE public.risks ADD COLUMN code integer;
WITH n AS (SELECT id, row_number() OVER (PARTITION BY organization_id ORDER BY created_at, id) rn FROM public.risks)
UPDATE public.risks r SET code = n.rn FROM n WHERE n.id = r.id;
CREATE OR REPLACE FUNCTION public.assign_risk_code() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.code IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('risk_code:' || NEW.organization_id::text));
    SELECT coalesce(max(code), 0) + 1 INTO NEW.code FROM public.risks WHERE organization_id = NEW.organization_id;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.assign_risk_code() FROM public, anon, authenticated;
CREATE TRIGGER risks_assign_code BEFORE INSERT ON public.risks FOR EACH ROW EXECUTE FUNCTION public.assign_risk_code();
CREATE UNIQUE INDEX risks_org_code_key ON public.risks (organization_id, code);