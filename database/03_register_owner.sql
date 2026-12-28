-- SkillTreeFarm v0.0 | 03 - Register the owner
-- Run once after 01_schema.sql and 02_seed.sql, only in your NEW installation.
-- Create your own user in Supabase Authentication > Users first.
-- Copy the user UUID, then replace REPLACE_WITH_YOUR_AUTH_USER_UUID in a local copy.
-- Keep the published script as a placeholder. Never commit your UUID, password or tokens.
-- One owner maximum; insertion fails if the Auth user does not exist.
BEGIN;
INSERT INTO public.owners(user_id) VALUES ('REPLACE_WITH_YOUR_AUTH_USER_UUID'::uuid);
COMMIT;
-- Do not change owner by deleting the row after progress exists. The FK protects existing data.
-- Next: 04_public_biome_access.sql.
