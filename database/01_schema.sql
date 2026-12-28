-- SkillTreeFarm v0.0 | 01 - Database schema
-- Run once as the database administrator in the SQL Editor of a NEW Supabase project.
-- Creates tables, constraints, views, progression functions, RLS and private access policies.
-- Do not run against an existing SkillTreeFarm database.
-- Next: 02_seed.sql. No owner or learning progress is created here.
BEGIN;
SET LOCAL standard_conforming_strings = on;
CREATE SCHEMA stf_private;
REVOKE ALL ON SCHEMA stf_private FROM PUBLIC, anon, authenticated, service_role;

-- Only https links to ordinary DNS hosts; reject whitespace, HTML delimiter and backslash.
-- Link identity handles common Google Drive/Docs sharing URLs; generic URLs strip fragments.
CREATE FUNCTION stf_private.is_https(p_url text) RETURNS boolean
LANGUAGE sql IMMUTABLE STRICT SET search_path = '' AS $$
  SELECT length(p_url) <= 2048
     AND p_url = btrim(p_url)
     AND p_url ~ '^https://[a-z0-9][a-z0-9.-]*\.[a-z]{2,}([/?#].*)?$'
     AND p_url !~ '[[:space:][:cntrl:]<>"]'
     AND strpos(p_url, chr(92)) = 0
$$;

CREATE FUNCTION stf_private.drive_key(p_url text) RETURNS text
LANGUAGE plpgsql IMMUTABLE STRICT SET search_path = '' AS $$
DECLARE v_id text;
BEGIN
  -- File/folder IDs are case-sensitive. Ignore sharing query parameters.
  v_id := substring(p_url from '^https://drive\.google\.com/(?:file/d/|drive/(?:u/[0-9]+/)?folders/)([A-Za-z0-9_-]+)(?:[/?#]|$)');
  IF v_id IS NULL THEN
    v_id := substring(p_url from '^https://docs\.google\.com/(?:document|spreadsheets|presentation|drawings)/d/([A-Za-z0-9_-]+)(?:[/?#]|$)');
  END IF;
  IF v_id IS NULL THEN
    v_id := substring(p_url from '^https://docs\.google\.com/forms/d/(?:e/)?([A-Za-z0-9_-]+)(?:[/?#]|$)');
  END IF;
  IF v_id IS NULL AND p_url ~ '^https://drive\.google\.com/(?:open|uc)\?' THEN
    v_id := substring(p_url from '[?&]id=([A-Za-z0-9_-]+)(?:[&#]|$)');
  END IF;
  RETURN CASE WHEN v_id IS NULL THEN NULL ELSE 'drive:' || v_id END;
END $$;

CREATE FUNCTION stf_private.link_key(p_url text) RETURNS text
LANGUAGE sql IMMUTABLE STRICT SET search_path = '' AS $$
  SELECT coalesce(stf_private.drive_key(p_url),
      lower(substring(p_url from '^https://[^/?#]+')) ||
      coalesce(substring(split_part(p_url, '#', 1) from '^https://[^/?#]+(.*)$'), ''))
$$;

CREATE TABLE public.technologies (
  technology_id text PRIMARY KEY CHECK (technology_id ~ '^TEC-[0-9]{3}$'),
  technology_name text NOT NULL UNIQUE CHECK (length(btrim(technology_name)) > 0)
);
CREATE TABLE public.crops (
  crop_id text PRIMARY KEY CHECK (crop_id ~ '^CRP-[0-9]{3}$'),
  crop_name text NOT NULL UNIQUE CHECK (length(btrim(crop_name)) > 0),
  botanical_asset_id text NOT NULL UNIQUE CHECK (botanical_asset_id ~ '^BOT-[0-9]{3}$'),
  crop_harvest_asset_reference text NOT NULL CHECK (
    crop_harvest_asset_reference ~ '^BOT-[0-9]{3}-[0-9]{2}$' AND
    split_part(crop_harvest_asset_reference, '-', 1) || '-' || split_part(crop_harvest_asset_reference, '-', 2) = botanical_asset_id
  )
);
CREATE TABLE public.plots (
  plot_id text PRIMARY KEY CHECK (plot_id ~ '^PLT-[0-9]{3}$'),
  plot_name text NOT NULL UNIQUE CHECK (length(btrim(plot_name)) > 0),
  plot_zone text NOT NULL CHECK (plot_zone IN ('Farm','Orchard','Vineyard','Garden')),
  crop_id text NOT NULL REFERENCES public.crops(crop_id),
  plot_description text NOT NULL
);
CREATE TABLE public.trees (
  tree_id text PRIMARY KEY CHECK (tree_id ~ '^TREE-[0-9]{3}$'),
  tree_name text NOT NULL UNIQUE CHECK (length(btrim(tree_name)) > 0)
);
CREATE TABLE public.courses (
  course_id text PRIMARY KEY CHECK (course_id ~ '^DC-[0-9]{4}$'),
  course_name text NOT NULL CHECK (length(btrim(course_name)) > 0),
  difficulty text NOT NULL CHECK (difficulty IN ('Beginner','Intermediate','Advanced')),
  technology_id text NOT NULL REFERENCES public.technologies(technology_id),
  plot_id text NOT NULL REFERENCES public.plots(plot_id),
  tree_id text NOT NULL REFERENCES public.trees(tree_id),
  description text NOT NULL
);
CREATE INDEX courses_plot_idx ON public.courses(plot_id);
CREATE INDEX courses_tree_idx ON public.courses(tree_id);
CREATE INDEX courses_technology_idx ON public.courses(technology_id);
CREATE TABLE public.prerequisites (
  course_id text NOT NULL REFERENCES public.courses(course_id),
  prerequisite_id text NOT NULL REFERENCES public.courses(course_id),
  PRIMARY KEY(course_id, prerequisite_id),
  CHECK(course_id <> prerequisite_id)
);
CREATE INDEX prerequisites_reverse_idx ON public.prerequisites(prerequisite_id);
CREATE TABLE public.tree_layout (
  course_id text PRIMARY KEY REFERENCES public.courses(course_id),
  lane_no integer NOT NULL CHECK(lane_no BETWEEN 1 AND 5),
  display_row integer NOT NULL CHECK(display_row > 0)
);
CREATE TABLE public.planting_slots (
  slot_id text PRIMARY KEY CHECK(slot_id ~ '^SLOT-[0-9]{4}$'),
  course_id text NOT NULL UNIQUE REFERENCES public.courses(course_id),
  render_index integer NOT NULL UNIQUE CHECK(render_index BETWEEN 0 AND 743),
  ground_x_u double precision NOT NULL CHECK(ground_x_u >= 0 AND ground_x_u <= 4865.0/128.0),
  ground_y_u double precision NOT NULL CHECK(ground_y_u >= 0 AND ground_y_u <= 3770.0/128.0),
  UNIQUE(ground_x_u,ground_y_u),
  CHECK(slot_id = 'SLOT-' || lpad((render_index+1)::text,4,'0'))
);

CREATE TABLE public.owners (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id)
);
-- A unique constant expression allows at most one row without adding an unapproved field.
CREATE UNIQUE INDEX owners_singleton ON public.owners ((true));
CREATE TABLE public.course_progress (
  user_id uuid NOT NULL REFERENCES public.owners(user_id),
  course_id text NOT NULL REFERENCES public.courses(course_id),
  started_at timestamptz,
  certificate_url text CHECK (certificate_url IS NULL OR
     (stf_private.is_https(certificate_url) AND stf_private.drive_key(certificate_url) IS NOT NULL)),
  certificate_is_public boolean NOT NULL DEFAULT false,
  completed_at timestamptz,
  first_evidence_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(user_id,course_id),
  CHECK(certificate_url IS NOT NULL OR NOT certificate_is_public),
  CHECK(certificate_url IS NULL OR completed_at IS NOT NULL)
);
CREATE TABLE public.project_evidence (
  evidence_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  course_id text NOT NULL,
  evidence_url text NOT NULL CHECK(stf_private.is_https(evidence_url)),
  is_public boolean NOT NULL DEFAULT false,
  FOREIGN KEY (user_id,course_id) REFERENCES public.course_progress(user_id,course_id)
);
CREATE UNIQUE INDEX evidence_unique_link ON public.project_evidence
  (user_id,course_id,stf_private.link_key(evidence_url));

-- All catalogue relationships are validated, including future administrator edits.
-- Catalogue is immutable to all API users. These triggers protect administrative seed/maintenance.
CREATE FUNCTION stf_private.check_prerequisite_cycle() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF EXISTS (
    WITH RECURSIVE reach(id) AS (
      SELECT NEW.prerequisite_id
      UNION
      SELECT p.prerequisite_id FROM public.prerequisites p JOIN reach r ON p.course_id=r.id
    )
    SELECT 1 FROM reach WHERE id=NEW.course_id
  ) THEN RAISE EXCEPTION 'Circular prerequisite chain for %', NEW.course_id; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER prerequisite_cycle_check AFTER INSERT OR UPDATE ON public.prerequisites
FOR EACH ROW EXECUTE FUNCTION stf_private.check_prerequisite_cycle();

CREATE FUNCTION stf_private.check_tree_position() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.tree_layout l
    JOIN public.courses c1 ON c1.course_id=l.course_id
    JOIN public.courses c2 ON c2.course_id=NEW.course_id
    WHERE l.course_id<>NEW.course_id AND c1.tree_id=c2.tree_id
      AND l.lane_no=NEW.lane_no AND l.display_row=NEW.display_row
  ) THEN RAISE EXCEPTION 'Duplicate position within tree for %',NEW.course_id; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER tree_position_check AFTER INSERT OR UPDATE ON public.tree_layout
FOR EACH ROW EXECUTE FUNCTION stf_private.check_tree_position();

CREATE FUNCTION stf_private.check_course_tree_change() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.tree_id IS DISTINCT FROM OLD.tree_id AND EXISTS (
    SELECT 1 FROM public.tree_layout a JOIN public.tree_layout b
       ON a.lane_no=b.lane_no AND a.display_row=b.display_row AND a.course_id<>b.course_id
    JOIN public.courses c ON c.course_id=b.course_id
    WHERE a.course_id=NEW.course_id AND c.tree_id=NEW.tree_id
  ) THEN RAISE EXCEPTION 'Tree move would cause a position collision'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER course_tree_change_check BEFORE UPDATE OF tree_id ON public.courses
FOR EACH ROW EXECUTE FUNCTION stf_private.check_course_tree_change();

-- Authorization helper for RLS; JWT identity is checked in the database.
CREATE FUNCTION stf_private.is_owner() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT EXISTS(SELECT 1 FROM public.owners o WHERE o.user_id=(SELECT auth.uid()))
$$;
CREATE FUNCTION stf_private.require_owner() RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid := auth.uid();
BEGIN
  IF v_user IS NULL THEN RAISE EXCEPTION 'Owner authentication required' USING ERRCODE='42501'; END IF;
  -- Single-owner lock serializes all mutations, including cross-table link comparisons.
  PERFORM 1 FROM public.owners o WHERE o.user_id=v_user FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Owner authorization required' USING ERRCODE='42501'; END IF;
  RETURN v_user;
END $$;

-- Controlled write endpoints. No direct client INSERT/UPDATE/DELETE grants.
CREATE FUNCTION public.start_course(p_course_id text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid := stf_private.require_owner(); v_now timestamptz := clock_timestamp();
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.courses c WHERE c.course_id=p_course_id) THEN
    RAISE EXCEPTION 'Unknown course ID';
  END IF;
  IF EXISTS(SELECT 1 FROM public.course_progress p WHERE p.user_id=v_user AND p.course_id=p_course_id) THEN RETURN; END IF;
  IF EXISTS (
    SELECT 1 FROM public.prerequisites r
    WHERE r.course_id=p_course_id AND NOT EXISTS(
      SELECT 1 FROM public.course_progress p WHERE p.user_id=v_user
      AND p.course_id=r.prerequisite_id AND p.certificate_url IS NOT NULL
    )
  ) THEN RAISE EXCEPTION 'Course is locked: prerequisites incomplete'; END IF;
  INSERT INTO public.course_progress(user_id,course_id,started_at,created_at,updated_at)
  VALUES(v_user,p_course_id,v_now,v_now,v_now);
END $$;

CREATE FUNCTION public.set_course_certificate(p_course_id text,p_certificate_url text,p_is_public boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid := stf_private.require_owner(); v_url text := nullif(btrim(p_certificate_url),'');
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.course_progress p WHERE p.user_id=v_user AND p.course_id=p_course_id)
    THEN RAISE EXCEPTION 'Start this course first'; END IF;
  IF v_url IS NOT NULL THEN
    IF NOT stf_private.is_https(v_url) OR stf_private.drive_key(v_url) IS NULL
      THEN RAISE EXCEPTION 'Provide a valid HTTPS Google Drive/Docs file link'; END IF;
    IF EXISTS (SELECT 1 FROM public.project_evidence e WHERE e.user_id=v_user AND e.course_id=p_course_id
      AND stf_private.link_key(e.evidence_url)=stf_private.link_key(v_url))
      THEN RAISE EXCEPTION 'Certificate cannot also be project evidence'; END IF;
  END IF;
  UPDATE public.course_progress p SET certificate_url=v_url,
    certificate_is_public=(v_url IS NOT NULL AND coalesce(p_is_public,false)),
    completed_at=CASE WHEN v_url IS NULL THEN p.completed_at ELSE coalesce(p.completed_at,clock_timestamp()) END,
    updated_at=clock_timestamp()
  WHERE p.user_id=v_user AND p.course_id=p_course_id;
END $$;

CREATE FUNCTION public.add_project_evidence(p_course_id text,p_evidence_url text,p_is_public boolean DEFAULT false)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid := stf_private.require_owner(); v_url text := nullif(btrim(p_evidence_url),'');
        v_cert text; v_evidence uuid; v_now timestamptz := clock_timestamp();
BEGIN
  SELECT p.certificate_url INTO v_cert FROM public.course_progress p
    WHERE p.user_id=v_user AND p.course_id=p_course_id;
  IF v_cert IS NULL THEN RAISE EXCEPTION 'Register a course certificate before adding evidence'; END IF;
  IF v_url IS NULL OR NOT stf_private.is_https(v_url) THEN RAISE EXCEPTION 'Provide a valid HTTPS evidence link'; END IF;
  IF stf_private.link_key(v_cert)=stf_private.link_key(v_url) THEN RAISE EXCEPTION 'Certificate cannot also be project evidence'; END IF;
  INSERT INTO public.project_evidence(user_id,course_id,evidence_url,is_public)
  VALUES(v_user,p_course_id,v_url,coalesce(p_is_public,false)) RETURNING evidence_id INTO v_evidence;
  UPDATE public.course_progress p SET first_evidence_at=coalesce(p.first_evidence_at,v_now),updated_at=v_now
    WHERE p.user_id=v_user AND p.course_id=p_course_id;
  RETURN v_evidence;
END $$;

CREATE FUNCTION public.set_project_evidence_visibility(p_evidence_id uuid,p_is_public boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid := stf_private.require_owner(); v_course text;
BEGIN
  UPDATE public.project_evidence e SET is_public=coalesce(p_is_public,false)
  WHERE e.evidence_id=p_evidence_id AND e.user_id=v_user RETURNING e.course_id INTO v_course;
  IF NOT FOUND THEN RAISE EXCEPTION 'Evidence record not found'; END IF;
  UPDATE public.course_progress p SET updated_at=clock_timestamp() WHERE p.user_id=v_user AND p.course_id=v_course;
END $$;

CREATE FUNCTION public.remove_project_evidence(p_evidence_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE v_user uuid := stf_private.require_owner(); v_course text;
BEGIN
  DELETE FROM public.project_evidence e WHERE e.evidence_id=p_evidence_id AND e.user_id=v_user
  RETURNING e.course_id INTO v_course;
  IF NOT FOUND THEN RAISE EXCEPTION 'Evidence record not found'; END IF;
  UPDATE public.course_progress p SET updated_at=clock_timestamp() WHERE p.user_id=v_user AND p.course_id=v_course;
END $$;

-- Owner-only read models: derived counts, normalized slot joins, and live course states.
CREATE VIEW public.v_plot_counts WITH (security_invoker=true) AS
SELECT p.*, (SELECT count(*)::integer FROM public.courses c WHERE c.plot_id=p.plot_id) AS course_count
FROM public.plots p;
CREATE VIEW public.v_tree_counts WITH (security_invoker=true) AS
SELECT t.*, (SELECT count(*)::integer FROM public.courses c WHERE c.tree_id=t.tree_id) AS course_count
FROM public.trees t;
CREATE VIEW public.v_planting_slots WITH (security_invoker=true) AS
SELECT s.*,c.plot_id,p.crop_id,k.botanical_asset_id AS asset_id,p.plot_zone
FROM public.planting_slots s JOIN public.courses c USING(course_id)
JOIN public.plots p USING(plot_id) JOIN public.crops k USING(crop_id);
CREATE VIEW public.v_course_states WITH (security_invoker=true) AS
SELECT o.user_id,c.course_id,
  CASE WHEN p.course_id IS NULL THEN 'Empty'
       WHEN p.certificate_url IS NULL THEN 'G1'
       WHEN e.evidence_count=0 THEN 'G2' ELSE 'G3' END AS growth_state,
  CASE WHEN p.course_id IS NOT NULL THEN CASE WHEN p.certificate_url IS NOT NULL THEN 'completed' ELSE 'started' END
       WHEN u.unmet_prerequisites=0 THEN 'available' ELSE 'locked' END AS course_status,
  (p.course_id IS NULL AND u.unmet_prerequisites=0) AS is_available,
  u.unmet_prerequisites,e.evidence_count,p.started_at,p.completed_at,p.first_evidence_at
FROM public.owners o CROSS JOIN public.courses c
LEFT JOIN public.course_progress p ON p.user_id=o.user_id AND p.course_id=c.course_id
CROSS JOIN LATERAL (SELECT count(*)::integer AS evidence_count FROM public.project_evidence x
  WHERE x.user_id=o.user_id AND x.course_id=c.course_id) e
CROSS JOIN LATERAL (SELECT count(*)::integer AS unmet_prerequisites FROM public.prerequisites r
  WHERE r.course_id=c.course_id AND NOT EXISTS(
    SELECT 1 FROM public.course_progress q WHERE q.user_id=o.user_id AND q.course_id=r.prerequisite_id
    AND q.certificate_url IS NOT NULL)) u;

-- Restrictive deployment baseline. Public Biome read models are intentionally deferred to 04_public_biome_access.sql
-- rather than accidentally exposing the entire catalogue, owner UUID or private link columns.
DO $$
DECLARE n text;
BEGIN
  FOREACH n IN ARRAY ARRAY['technologies','crops','plots','trees','courses','prerequisites','tree_layout','planting_slots',
    'owners','course_progress','project_evidence'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',n);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated, service_role',n);
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated',n);
    IF n='owners' THEN
      EXECUTE 'CREATE POLICY owner_self_read ON public.owners FOR SELECT TO authenticated USING (user_id=(SELECT auth.uid()))';
    ELSIF n IN ('course_progress','project_evidence') THEN
      EXECUTE format('CREATE POLICY owner_read ON public.%I FOR SELECT TO authenticated USING (user_id=(SELECT auth.uid()) AND (SELECT stf_private.is_owner()))',n);
    ELSE
      EXECUTE format('CREATE POLICY owner_read ON public.%I FOR SELECT TO authenticated USING ((SELECT stf_private.is_owner()))',n);
    END IF;
  END LOOP;
  FOREACH n IN ARRAY ARRAY['v_plot_counts','v_tree_counts','v_planting_slots','v_course_states'] LOOP
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC, anon, authenticated, service_role',n);
    EXECUTE format('GRANT SELECT ON TABLE public.%I TO authenticated',n);
  END LOOP;
END $$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA stf_private FROM PUBLIC, anon, authenticated, service_role;
-- RLS calls the helper with fully qualified name; no need to expose private schema to Data API.
GRANT USAGE ON SCHEMA stf_private TO authenticated;
GRANT EXECUTE ON FUNCTION stf_private.is_owner() TO authenticated;
REVOKE ALL ON FUNCTION public.start_course(text),
  public.set_course_certificate(text,text,boolean),
  public.add_project_evidence(text,text,boolean),
  public.set_project_evidence_visibility(uuid,boolean),
  public.remove_project_evidence(uuid)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.start_course(text),
  public.set_course_certificate(text,text,boolean),
  public.add_project_evidence(text,text,boolean),
  public.set_project_evidence_visibility(uuid,boolean),
  public.remove_project_evidence(uuid)
TO authenticated;
COMMIT;
