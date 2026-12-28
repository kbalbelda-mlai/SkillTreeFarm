-- SkillTreeFarm v0.0 | 04 - Public Biome read interface
-- Run once after 01_schema.sql, 02_seed.sql and 03_register_owner.sql in your NEW installation.
-- Enables only the public read-only Biome RPCs, never direct access to protected tables.
-- Keeps owner authentication, private data, and existing RLS protections intact.
-- The installation guard below is required; it fails closed for unsafe configurations.
BEGIN;

-- Guard: fail closed if the private baseline is absent or unexpected grants exist.
DO $$
DECLARE n text;
BEGIN
  IF (SELECT count(*) FROM public.owners) <> 1 THEN
    RAISE EXCEPTION 'Enroll exactly one owner before enabling public Biome access';
  END IF;
  FOREACH n IN ARRAY ARRAY['technologies','crops','plots','trees','courses','prerequisites',
    'tree_layout','planting_slots','owners','course_progress','project_evidence'] LOOP
    IF NOT EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace s ON s.oid=c.relnamespace
      WHERE s.nspname='public' AND c.relname=n AND c.relrowsecurity) THEN
      RAISE EXCEPTION 'RLS missing: %',n;
    END IF;
    IF has_table_privilege('anon',format('public.%I',n),'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN
      RAISE EXCEPTION 'Unexpected anonymous table grant: %',n;
    END IF;
    IF has_table_privilege('authenticated',format('public.%I',n),'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') THEN
      RAISE EXCEPTION 'Unexpected authenticated write grant: %',n;
    END IF;
  END LOOP;
  FOREACH n IN ARRAY ARRAY['v_plot_counts','v_tree_counts','v_planting_slots','v_course_states'] LOOP
    IF has_table_privilege('anon',format('public.%I',n),'SELECT') THEN
      RAISE EXCEPTION 'Unexpected anonymous private view grant: %',n;
    END IF;
  END LOOP;
  FOREACH n IN ARRAY ARRAY['public.start_course(text)','public.set_course_certificate(text,text,boolean)',
    'public.add_project_evidence(text,text,boolean)','public.set_project_evidence_visibility(uuid,boolean)',
    'public.remove_project_evidence(uuid)'] LOOP
    IF has_function_privilege('anon',n,'EXECUTE') THEN
      RAISE EXCEPTION 'Unexpected anonymous write RPC grant: %',n;
    END IF;
  END LOOP;
END $$;

-- Explicit sanitized public projection: definer is needed specifically because
-- normal callers cannot select private records. No dynamic SQL or caller identity
-- override; fully qualified tables and fixed search path. The singleton owner
-- determines the one shared portfolio. A row with private evidence still represents G3.
CREATE FUNCTION public.get_public_biome_snapshot()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'version','v0.0',
    'plots',coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'plot_id',p.plot_id,
        'plot_name',p.plot_name,
        'plot_zone',p.plot_zone,
        'plot_description',p.plot_description,
        'crop_id',k.crop_id,
        'crop_name',k.crop_name,
        'asset_id',k.botanical_asset_id,
        'harvest_asset_reference',k.crop_harvest_asset_reference
      ) ORDER BY p.plot_id)
      FROM public.plots p JOIN public.crops k USING(crop_id)
    ),'[]'::jsonb),
    'slots',coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'slot_id',s.slot_id,
        'plot_id',c.plot_id,
        'render_index',s.render_index,
        'ground_x_u',s.ground_x_u,
        'ground_y_u',s.ground_y_u,
        'growth_state',CASE
          WHEN cp.course_id IS NULL THEN 'Empty'
          WHEN cp.certificate_url IS NULL THEN 'G1'
          WHEN EXISTS(SELECT 1 FROM public.project_evidence e
             WHERE e.user_id=cp.user_id AND e.course_id=cp.course_id) THEN 'G3'
          ELSE 'G2' END
      ) ORDER BY s.render_index)
      FROM public.planting_slots s
      JOIN public.courses c ON c.course_id=s.course_id
      LEFT JOIN public.owners o ON true
      LEFT JOIN public.course_progress cp ON cp.user_id=o.user_id AND cp.course_id=s.course_id
    ),'[]'::jsonb)
  )
$$;

-- Only courses with progress records appear. Unstarted/locked courses are never
-- returned, and there are no total course counts, progress dates, or owner UUIDs.
-- Private certificate URLs are NULL; private evidence links are excluded entirely.
-- If the certificate is removed, evidence links are withheld until it is restored.
CREATE FUNCTION public.get_public_plot_discoveries(p_plot_id text)
RETURNS TABLE(
  slot_id text,
  course_id text,
  course_name text,
  technology_id text,
  technology_name text,
  growth_state text,
  certificate_url text,
  evidence_urls text[]
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT s.slot_id,c.course_id,c.course_name,c.technology_id,t.technology_name,
    CASE WHEN cp.certificate_url IS NULL THEN 'G1'
         WHEN EXISTS(SELECT 1 FROM public.project_evidence e
             WHERE e.user_id=cp.user_id AND e.course_id=cp.course_id) THEN 'G3'
         ELSE 'G2' END,
    CASE WHEN cp.certificate_is_public THEN cp.certificate_url ELSE NULL END,
    CASE WHEN cp.certificate_url IS NULL THEN ARRAY[]::text[]
         ELSE ARRAY(
           SELECT e.evidence_url FROM public.project_evidence e
           WHERE e.user_id=cp.user_id AND e.course_id=cp.course_id AND e.is_public
           ORDER BY e.evidence_id
         ) END
  FROM public.owners o
  JOIN public.course_progress cp ON cp.user_id=o.user_id
  JOIN public.courses c ON c.course_id=cp.course_id
  JOIN public.technologies t ON t.technology_id=c.technology_id
  JOIN public.planting_slots s ON s.course_id=c.course_id
  WHERE c.plot_id=p_plot_id
  ORDER BY s.render_index
$$;

-- Explicit function grants; no base-table grants and no public write privileges.
REVOKE ALL ON FUNCTION public.get_public_biome_snapshot(),
  public.get_public_plot_discoveries(text) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_public_biome_snapshot(),
  public.get_public_plot_discoveries(text) TO anon, authenticated;

COMMIT;
-- Let PostgREST refresh the RPC schema cache.
NOTIFY pgrst, 'reload schema';
SELECT 'PASS: public Biome read interface installed; existing private RLS unchanged' AS result;
