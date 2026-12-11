-- Supabase > SQL Editor ga to'liq joylab, "Run" bosing.

create extension if not exists pgcrypto;

create table if not exists users (
  id            uuid primary key default gen_random_uuid(),
  full_name     text not null,
  username      text not null unique,
  password_hash text not null,
  role          text not null default 'student' check (role in ('student', 'admin')),
  is_blocked    boolean not null default false,
  created_at    timestamptz not null default now()
);

create table if not exists subjects (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null,
  description        text not null default '',
  time_limit_min     int  not null default 0,    -- 0 = vaqt cheklovi yo'q
  questions_per_test int  not null default 0,    -- 0 = barcha savollar
  pass_percent       int  not null default 60,
  shuffle_questions  boolean not null default true,
  show_answers       boolean not null default true, -- test tugagach to'g'ri javoblarni ko'rsatish
  is_active          boolean not null default true,
  created_at         timestamptz not null default now()
);

create table if not exists questions (
  id            uuid primary key default gen_random_uuid(),
  subject_id    uuid not null references subjects(id) on delete cascade,
  text          text not null,
  options       jsonb not null,
  correct_index int  not null,
  explanation   text not null default '',
  created_at    timestamptz not null default now()
);
create index if not exists questions_subject_idx on questions(subject_id);

create table if not exists results (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id) on delete cascade,
  subject_id   uuid not null references subjects(id) on delete cascade,
  status       text not null default 'in_progress' check (status in ('in_progress', 'finished', 'expired')),
  question_ids jsonb not null default '[]',
  answers      jsonb not null default '{}',
  score        int not null default 0,
  total        int not null default 0,
  percent      int not null default 0,
  passed       boolean not null default false,
  duration_sec int,
  started_at   timestamptz not null default now(),
  finished_at  timestamptz
);
create index if not exists results_user_idx    on results(user_id, status);
create index if not exists results_subject_idx on results(subject_id, status);

-- Barcha jadvallarga to'g'ridan-to'g'ri (anon kalit orqali) kirishni yopamiz.
-- Server service_role kaliti bilan ishlaydi, u RLS ni chetlab o'tadi.
alter table users     enable row level security;
alter table subjects  enable row level security;
alter table questions enable row level security;
alter table results   enable row level security;
