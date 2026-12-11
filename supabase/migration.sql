-- =====================================================================
-- Search Platform: database + storage setup
-- Paste this whole file into Supabase -> SQL Editor -> New query -> Run.
-- It is safe to run more than once.
-- =====================================================================

create extension if not exists btree_gin;

-- ---------------------------------------------------------------------
-- Files: one row per uploaded file
-- ---------------------------------------------------------------------
create table if not exists public.files (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name          text not null,
  mime_type     text,
  kind          text not null check (kind in ('pdf', 'document', 'video', 'audio')),
  size_bytes    bigint,
  storage_path  text not null unique,
  status        text not null default 'uploading'
                check (status in ('uploading', 'queued', 'processing', 'transcribing', 'ready', 'failed')),
  error         text,
  page_count    int,
  duration_sec  real,
  chunk_count   int not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  processed_at  timestamptz
);

create index if not exists files_user_created_idx on public.files (user_id, created_at desc);

-- ---------------------------------------------------------------------
-- Chunks: searchable passages. A PDF passage knows its page,
-- a video/audio passage knows its start and end second.
-- ---------------------------------------------------------------------
create table if not exists public.chunks (
  id         bigint generated always as identity primary key,
  file_id    uuid not null references public.files (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  ord        int not null,
  content    text not null,
  page       int,
  start_sec  real,
  end_sec    real,
  tsv        tsvector generated always as (to_tsvector('english', content)) stored
);

-- Composite GIN index: (owner, words). Every search is "my files that
-- contain these words", so both conditions are answered by one index scan.
create index if not exists chunks_user_tsv_idx on public.chunks using gin (user_id, tsv);
create index if not exists chunks_file_ord_idx on public.chunks (file_id, ord);

-- ---------------------------------------------------------------------
-- Row level security: users only ever see their own rows
-- ---------------------------------------------------------------------
alter table public.files  enable row level security;
alter table public.chunks enable row level security;

drop policy if exists "files: owner select" on public.files;
drop policy if exists "files: owner insert" on public.files;
drop policy if exists "files: owner update" on public.files;
drop policy if exists "files: owner delete" on public.files;
create policy "files: owner select" on public.files for select to authenticated using (user_id = (select auth.uid()));
create policy "files: owner insert" on public.files for insert to authenticated with check (user_id = (select auth.uid()));
create policy "files: owner update" on public.files for update to authenticated using (user_id = (select auth.uid()));
create policy "files: owner delete" on public.files for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists "chunks: owner select" on public.chunks;
create policy "chunks: owner select" on public.chunks for select to authenticated using (user_id = (select auth.uid()));
-- Chunks are only written by the server (secret key), which bypasses RLS.

-- ---------------------------------------------------------------------
-- Search: ranked passages with highlighted snippets.
-- Ranking runs over matching rows only; snippets (the expensive part)
-- are built only for the top results.
-- ---------------------------------------------------------------------
create or replace function public.search_chunks(q text, max_results int default 30, kind_filter text default null)
returns table (
  chunk_id   bigint,
  file_id    uuid,
  file_name  text,
  kind       text,
  page       int,
  start_sec  real,
  end_sec    real,
  snippet    text,
  rank       real
)
language sql
stable
-- SECURITY DEFINER on purpose: with RLS active, Postgres refuses to use the
-- full-text index condition before the policy check (the @@ operator is not
-- "leakproof"), which turns every search into a scan of all the user's rows.
-- The owner filter below (user_id = auth.uid()) enforces the same rule
-- explicitly, so the function still only ever returns the caller's data.
security definer
set search_path = public
as $$
  with query as (
    select websearch_to_tsquery('english', q) as tsq
  ),
  -- Index lookup. Capped so a very vague query (a word found in almost
  -- every passage) still answers in milliseconds instead of ranking
  -- hundreds of thousands of rows.
  candidates as (
    select c.id, c.file_id, c.page, c.start_sec, c.end_sec, c.content, c.tsv
    from public.chunks c, query
    where c.user_id = (select auth.uid())
      and c.tsv @@ query.tsq
      and (kind_filter is null or exists (
            select 1 from public.files f2 where f2.id = c.file_id and f2.kind = kind_filter))
    limit 3000
  ),
  hits as (
    select c.id, c.file_id, c.page, c.start_sec, c.end_sec, c.content,
           ts_rank_cd(c.tsv, query.tsq) as rank
    from candidates c, query
    order by rank desc, c.id
    limit least(greatest(max_results, 1), 100)
  )
  select h.id, h.file_id, f.name, f.kind, h.page, h.start_sec, h.end_sec,
         ts_headline('english', h.content, query.tsq,
           'StartSel=[[[, StopSel=]]], MaxWords=45, MinWords=20, MaxFragments=2, FragmentDelimiter=" … "'),
         h.rank
  from hits h
  join public.files f on f.id = h.file_id
  cross join query
  order by h.rank desc, h.id;
$$;

revoke execute on function public.search_chunks(text, int, text) from public, anon;
grant execute on function public.search_chunks(text, int, text) to authenticated;

-- ---------------------------------------------------------------------
-- Storage: private bucket, 50 MB per file, each user owns the folder
-- named after their user id.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('files', 'files', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

drop policy if exists "files bucket: owner read"   on storage.objects;
drop policy if exists "files bucket: owner insert" on storage.objects;
drop policy if exists "files bucket: owner update" on storage.objects;
drop policy if exists "files bucket: owner delete" on storage.objects;
create policy "files bucket: owner read" on storage.objects for select to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "files bucket: owner insert" on storage.objects for insert to authenticated
  with check (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "files bucket: owner update" on storage.objects for update to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "files bucket: owner delete" on storage.objects for delete to authenticated
  using (bucket_id = 'files' and (storage.foldername(name))[1] = (select auth.uid())::text);
