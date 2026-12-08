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

-- Stage 2 (CHIP_ENGINE=postgres, pool.ts): what a search's first pass reads instead of every card in memory.
-- Built from every card in the store (pg.ts cardDerived), unreachable people included, as the search sees them.
create table if not exists card_titles (
  id text not null references cards (id) on delete cascade,
  words text[] not null    -- one title's words, each also with an s and without one (chipSearch hasW)
);
create index if not exists card_titles_words on card_titles using gin (words);
create index if not exists card_titles_id on card_titles (id);
create table if not exists card_blobs (
  id text primary key references cards (id) on delete cascade,
  blob text not null       -- titles, employers, skills, qualifications and the card's text, lower case (agent.ts word scan)
);
create index if not exists cards_roles on cards using gin ((card -> 'roles'));

-- SQLite's instr, which the fast path and the agent's own SQL use.
create or replace function instr(text, text) returns integer language sql immutable as 'select strpos($1, $2)';
