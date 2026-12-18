-- The catalog imports look for the closest name of every row they skip; with the bank's full files that takes longer
-- than the default limit for a request, and the import was cancelled.
alter function public.import_management_units(jsonb, boolean) set statement_timeout to '180s';
alter function public.import_procedures(jsonb, boolean) set statement_timeout to '180s';
alter function public.import_event_types(jsonb, boolean) set statement_timeout to '180s';
alter function public.import_business_lines(jsonb, boolean) set statement_timeout to '180s';