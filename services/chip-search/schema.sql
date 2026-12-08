-- The chip search's own store in the chip_search database (pg.ts). Run by the
-- service at start; safe to run again. The agent's tables (people, jobs, ...)
-- are not here: pgtable.ts builds them into the schema "agent" from this store.
create table if not exists cards (
  id text primary key,
  card jsonb not null,               -- the Profile (convex/lib/search/types.ts); no name, email or phone
  source text not null default 'nightly',  -- 'extraction' (from the CV, never replaced by 'nightly') | 'nightly'
  version integer not null default 1,      -- the profile prompt's version, for rebuilds after a prompt change
  built_at timestamptz not null default now()
);
create index if not exists cards_built_at on cards (built_at);

create table if not exists cv_rows (
  id text primary key,
  t text,      -- the record and the CV's own text, scrubbed, 8,000 characters (read.ts searchText)
  n text,      -- the name, for the agent's table only
  e boolean,   -- holds an email / a phone (never the address or number)
  p boolean,
  g text,      -- gender read from the first name: 'f' | 'm'
  k text,      -- where the CV's full text sits in Cloudflare R2
  built_at timestamptz not null default now()
);

-- SQLite's instr, which the fast path and the agent's own SQL use.
create or replace function instr(text, text) returns integer language sql immutable as 'select strpos($1, $2)';
