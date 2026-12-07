-- Applied on the shared Life Produces Life Supabase on 2026-12-07 (plenty_* tables).
-- Do not run from the app. Nullable: an empty value means the default pickup time zone.
-- colsWithZone() in queries.ts looks for this column on every cold start. Without it the
-- lookup logged "column plenty_pantries.timezone does not exist" several times an hour.

alter table plenty_pantries add column if not exists timezone text;

alter table plenty_locations add column if not exists timezone text;
