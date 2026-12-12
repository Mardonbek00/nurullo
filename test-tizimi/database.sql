-- =====================================================================
--  TEST TIZIMI — BAZA (bitta fayl)
--  Supabase > SQL Editor ga to'liq joylab, bir marta "Run" bosing.
--
--  Bu fayl istalgan holatda xavfsiz ishlaydi (qayta ishga tushirsa ham zarar yo'q):
--   • baza bo'sh bo'lsa      -> hamma jadvallarni yaratadi
--   • eski tuzilma bo'lsa     -> (fan ichida testlar yo'q edi) ma'lumotlarni saqlab, yangisiga o'tkazadi:
--                                har bir eski fan uchun "Asosiy test" yaratiladi, savollar va natijalar shunga ko'chadi
--   • allaqachon yangi bo'lsa -> hech narsani buzmaydi
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- jadvallar
create table if not exists users (
  id            uuid primary key default gen_random_uuid(),
  full_name     text not null,
  username      text not null unique,
  password_hash text not null,
  role          text not null default 'student' check (role in ('student', 'admin')),
  is_blocked    boolean not null default false,
  created_at    timestamptz not null default now()
);

-- Fan (masalan: Matematika)
create table if not exists subjects (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  description text not null default '',
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);
alter table subjects add column if not exists description text not null default '';
alter table subjects add column if not exists is_active   boolean not null default true;

-- Fan ichidagi testlar (masalan: "1-test", "Oraliq nazorat")
create table if not exists tests (
  id                 uuid primary key default gen_random_uuid(),
  subject_id         uuid not null references subjects(id) on delete cascade,
  name               text not null,
  description        text not null default '',
  time_limit_min     int  not null default 0,        -- 0 = vaqt cheklovi yo'q
  questions_per_test int  not null default 0,        -- 0 = barcha savollar
  pass_percent       int  not null default 60,
  shuffle_questions  boolean not null default true,
  show_answers       boolean not null default true,  -- test tugagach to'g'ri javoblarni ko'rsatish
  is_active          boolean not null default true,
  created_at         timestamptz not null default now()
);

create table if not exists questions (
  id            uuid primary key default gen_random_uuid(),
  test_id       uuid not null references tests(id) on delete cascade,
  text          text not null,
  options       jsonb not null,
  correct_index int  not null,
  explanation   text not null default '',
  created_at    timestamptz not null default now()
);

create table if not exists results (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id) on delete cascade,
  subject_id   uuid not null references subjects(id) on delete cascade,
  test_id      uuid not null references tests(id) on delete cascade,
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

-- --------------------------------------------- eski tuzilmadan o'tkazish (kerak bo'lsa)
do $$
begin
  -- 1) Eski fanlar (sozlamalari fanning o'zida edi) uchun "Asosiy test" yaratamiz
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'subjects' and column_name = 'time_limit_min') then
    execute $q$
      insert into tests (subject_id, name, time_limit_min, questions_per_test, pass_percent, shuffle_questions, show_answers, is_active)
      select s.id, 'Asosiy test', s.time_limit_min, s.questions_per_test, s.pass_percent, s.shuffle_questions, s.show_answers, true
      from subjects s
      where not exists (select 1 from tests t where t.subject_id = s.id)
    $q$;
  end if;

  -- 2) Savollar: subject_id -> test_id
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'questions' and column_name = 'subject_id') then
    alter table questions add column if not exists test_id uuid references tests(id) on delete cascade;
    execute $q$
      update questions q
         set test_id = (select t.id from tests t where t.subject_id = q.subject_id order by t.created_at limit 1)
       where q.test_id is null
    $q$;
    execute 'delete from questions where test_id is null';
    execute 'alter table questions alter column test_id set not null';
    execute 'alter table questions drop column subject_id';
  end if;

  -- 3) Natijalar: test_id qo'shamiz (subject_id ham qoladi)
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'results' and column_name = 'test_id') then
    alter table results add column test_id uuid references tests(id) on delete cascade;
    execute $q$
      update results r
         set test_id = (select t.id from tests t where t.subject_id = r.subject_id order by t.created_at limit 1)
       where r.test_id is null
    $q$;
    execute 'delete from results where test_id is null';
    execute 'alter table results alter column test_id set not null';
  end if;
end
$$;

-- Eski fan sozlamalari endi testlarda saqlanadi
alter table subjects drop column if exists time_limit_min;
alter table subjects drop column if exists questions_per_test;
alter table subjects drop column if exists pass_percent;
alter table subjects drop column if exists shuffle_questions;
alter table subjects drop column if exists show_answers;

-- ------------------------------------------------------------------ indekslar
create index if not exists tests_subject_idx    on tests(subject_id);
create index if not exists questions_test_idx   on questions(test_id);
create index if not exists results_user_idx     on results(user_id, status);
create index if not exists results_subject_idx  on results(subject_id, status);
create index if not exists results_test_idx     on results(test_id, status);

-- ------------------------------------------------------------------ xavfsizlik
-- Jadvallarga to'g'ridan-to'g'ri (anon kalit orqali) kirishni yopamiz.
-- Server service_role kaliti bilan ishlaydi, u RLS ni chetlab o'tadi.
alter table users     enable row level security;
alter table subjects  enable row level security;
alter table tests     enable row level security;
alter table questions enable row level security;
alter table results   enable row level security;

-- service_role ga ruxsatlar (yangi Supabase loyihalarida kerak bo'lishi mumkin)
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
