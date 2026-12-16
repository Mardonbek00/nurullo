-- =====================================================================
--  TEST TIZIMI — BAZA (bitta fayl)
--  Supabase > SQL Editor ga to'liq joylab, bir marta "Run" bosing.
--
--  Bu fayl istalgan holatda xavfsiz ishlaydi (qayta ishga tushirsa ham zarar yo'q):
--   • baza bo'sh bo'lsa      -> hamma jadvallarni yaratadi
--   • eski tuzilma bo'lsa     -> (fan ichida testlar yo'q edi) ma'lumotlarni saqlab, yangisiga o'tkazadi:
--                                har bir eski fan uchun "Asosiy test" yaratiladi, savollar va natijalar shunga ko'chadi
--   • allaqachon yangi bo'lsa -> hech narsani buzmaydi
--  Coin, Challenge va Do'kon jadvallari/funksiyalari ham shu yerda (avvalgi natijalar uchun coin ham hisoblab qo'yiladi).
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

-- Savol va variant rasmlari
create table if not exists question_images (
  id         uuid primary key default gen_random_uuid(),
  mime       text not null,
  data       text not null,
  created_at timestamptz not null default now()
);
alter table question_images enable row level security;
alter table questions add column if not exists image_id uuid;
alter table questions add column if not exists option_images jsonb not null default '[]'::jsonb;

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

-- ======================================================== COIN, CHALLENGE, DO'KON
-- Natijalar: birinchi urinish va olingan coin
alter table results add column if not exists first_attempt boolean not null default false;
alter table results add column if not exists coins         int     not null default 0;

-- Kunlik Challenge (har sana uchun bittadan)
create table if not exists challenges (
  id               uuid primary key default gen_random_uuid(),
  challenge_date   date not null unique,
  title            text not null default 'Kunlik Challenge',
  description      text not null default '',
  coins_per_correct int not null default 2,
  time_limit_min   int not null default 0,
  is_active        boolean not null default true,
  created_at       timestamptz not null default now()
);

-- Challenge savollari ham "questions" jadvalida saqlanadi (test_id YOKI challenge_id)
alter table questions add column if not exists challenge_id uuid references challenges(id) on delete cascade;
alter table questions alter column test_id drop not null;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'questions_owner_chk') then
    alter table questions add constraint questions_owner_chk check ((test_id is not null) <> (challenge_id is not null));
  end if;
end
$$;

create table if not exists challenge_attempts (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id) on delete cascade,
  challenge_id uuid not null references challenges(id) on delete cascade,
  status       text not null default 'in_progress' check (status in ('in_progress', 'finished', 'expired')),
  question_ids jsonb not null default '[]',
  answers      jsonb not null default '{}',
  score        int not null default 0,
  total        int not null default 0,
  percent      int not null default 0,
  coins        int not null default 0,
  duration_sec int,
  started_at   timestamptz not null default now(),
  finished_at  timestamptz,
  unique (user_id, challenge_id)            -- kuniga 1 marta
);

-- Coin daftari: balans = amount yig'indisi. Reyting = faqat musbat 'test' va 'challenge' yozuvlari.
do $$
begin
  if to_regclass('public.coin_transactions') is null then
    create table coin_transactions (
      id         uuid primary key default gen_random_uuid(),
      user_id    uuid not null references users(id) on delete cascade,
      amount     int  not null,
      type       text not null check (type in ('test', 'challenge', 'game', 'tournament', 'shop', 'refund', 'admin')),
      ref_id     uuid,
      note       text not null default '',
      created_at timestamptz not null default now()
    );
    -- Avvalgi (coin tizimidan oldingi) natijalar uchun: har bir test bo'yicha birinchi urinish uchun coin beramiz
    insert into coin_transactions (user_id, amount, type, ref_id, note, created_at)
    select r.user_id, r.score, 'test', r.id, 'Avvalgi natija', coalesce(r.finished_at, now())
    from (select distinct on (user_id, test_id) * from results where status = 'finished'
          order by user_id, test_id, finished_at) r
    where r.score > 0;
  end if;
end
$$;
create index if not exists coin_tx_user_idx on coin_transactions(user_id);
create index if not exists coin_tx_period_idx on coin_transactions(type, created_at);
-- 'game' turini qo'shish (eski bazalar uchun ham): tekshiruv va unikal indeksni qayta yaratamiz
alter table coin_transactions drop constraint if exists coin_transactions_type_check;
alter table coin_transactions add constraint coin_transactions_type_check
  check (type in ('test', 'challenge', 'game', 'tournament', 'shop', 'refund', 'admin'));
drop index if exists coin_tx_once;
create unique index if not exists coin_tx_once on coin_transactions(type, ref_id)
  where ref_id is not null and type in ('test', 'challenge', 'game', 'tournament', 'shop', 'refund');

-- So'z topish o'yini
create table if not exists word_words (
  id         uuid primary key default gen_random_uuid(),
  word       text not null unique,
  category   text not null default '',
  is_active  boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists word_daily (
  game_date date primary key,
  word      text not null,
  category  text not null default ''
);
create table if not exists word_games (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  game_date   date not null,
  guesses     jsonb not null default '[]'::jsonb,
  status      text not null default 'playing' check (status in ('playing', 'won', 'lost')),
  attempts    int  not null default 0,
  coins       int  not null default 0,
  created_at  timestamptz not null default now(),
  finished_at timestamptz,
  unique (user_id, game_date)
);
create index if not exists word_games_user_idx on word_games(user_id, game_date desc);

-- Tez hisoblash o'yini (60 soniya). Savollar serverda `seed` dan qayta hosil qilinadi.
-- Prava (YHQ): biletlar oddiy testlar jadvalida kind='bilet' bilan saqlanadi
alter table tests add column if not exists kind text not null default 'test';
alter table tests add column if not exists number int;
alter table questions add column if not exists seq bigint generated by default as identity;
create index if not exists tests_kind_idx on tests(kind, number);
create index if not exists questions_test_seq_idx on questions(test_id, seq);

create table if not exists prava_sessions (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id) on delete cascade,
  mode         text not null check (mode in ('bilet', 'marafon', 'real')),
  test_id      uuid references tests(id) on delete set null,
  question_ids jsonb not null default '[]'::jsonb,
  answers      jsonb not null default '{}'::jsonb,
  answered     int  not null default 0,
  wrong        int  not null default 0,
  status       text not null default 'playing' check (status in ('playing', 'finished', 'abandoned')),
  passed       boolean,
  started_at   timestamptz not null default now(),
  expires_at   timestamptz,
  finished_at  timestamptz
);
create index if not exists prava_sessions_user_idx on prava_sessions(user_id, mode, status);
alter table prava_sessions enable row level security;

-- Omad g'ildiragi (kuniga 1 marta)
create table if not exists wheel_spins (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  spin_date  date not null,
  slot       int  not null default 0,
  coins      int  not null default 0,
  days       int  not null default 0,
  created_at timestamptz not null default now(),
  unique (user_id, spin_date)
);

-- Duel (1 ga 1)
create table if not exists xo_games (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique,
  mode          text not null default 'friend' check (mode in ('friend','random')),
  x_id          uuid not null references users(id) on delete cascade,
  o_id          uuid references users(id) on delete set null,
  board         text not null default '.........',
  turn          text not null default 'X' check (turn in ('X','O')),
  status        text not null default 'waiting' check (status in ('waiting','playing','finished','cancelled')),
  winner        text check (winner in ('X','O','draw')),
  moves         int not null default 0,
  rematch_code  text,
  created_at    timestamptz not null default now(),
  last_move_at  timestamptz,
  finished_at   timestamptz
);
create index if not exists xo_games_wait_idx on xo_games(status, mode, created_at);
create index if not exists xo_games_x_idx on xo_games(x_id);
create index if not exists xo_games_o_idx on xo_games(o_id);
alter table xo_games enable row level security;

create table if not exists duels (
  id             uuid primary key default gen_random_uuid(),
  code           text not null unique,
  creator_id     uuid not null references users(id) on delete cascade,
  opponent_id    uuid references users(id) on delete set null,
  subject_id     uuid references subjects(id) on delete set null,
  question_ids   jsonb not null default '[]'::jsonb,
  status         text not null default 'waiting' check (status in ('waiting', 'playing', 'finished', 'cancelled')),
  created_at     timestamptz not null default now(),
  started_at     timestamptz,
  finished_at    timestamptz,
  creator_score  int,
  opponent_score int,
  winner_id      uuid references users(id) on delete set null,
  reward         int not null default 0
);
create index if not exists duels_creator_idx on duels(creator_id, created_at desc);
create index if not exists duels_opponent_idx on duels(opponent_id, created_at desc);
create table if not exists duel_answers (
  duel_id     uuid not null references duels(id) on delete cascade,
  user_id     uuid not null references users(id) on delete cascade,
  question_id uuid not null,
  option_idx  int  not null,
  ok          boolean not null,
  answered_at timestamptz not null default now(),
  primary key (duel_id, user_id, question_id)
);

-- Haftalik turnir: savollari yashirin `tests` yozuvida (kind='turnir') saqlanadi
create table if not exists tournaments (
  id             uuid primary key default gen_random_uuid(),
  title          text not null,
  test_id        uuid not null references tests(id) on delete cascade,
  starts_on      date not null,
  ends_on        date not null,
  time_limit_min int  not null default 20,
  prize_text     text not null default '',
  prize_coins    jsonb not null default '[10,6,3]'::jsonb,
  settled_at     timestamptz,
  created_at     timestamptz not null default now()
);
create table if not exists tournament_entries (
  id            uuid primary key default gen_random_uuid(),
  tournament_id uuid not null references tournaments(id) on delete cascade,
  user_id       uuid not null references users(id) on delete cascade,
  question_ids  jsonb not null default '[]'::jsonb,
  status        text not null default 'playing' check (status in ('playing', 'finished')),
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  score         int not null default 0,
  total         int not null default 0,
  duration_ms   int,
  late          boolean not null default false,
  unique (tournament_id, user_id)
);
create index if not exists tentries_rank_idx on tournament_entries(tournament_id, score desc, duration_ms);
alter table wheel_spins enable row level security;
alter table duels enable row level security;
alter table duel_answers enable row level security;
alter table tournaments enable row level security;
alter table tournament_entries enable row level security;

create table if not exists math_games (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references users(id) on delete cascade,
  game_date   date not null,
  seed        int  not null,
  status      text not null default 'playing' check (status in ('playing', 'finished')),
  score       int  not null default 0,
  correct     int  not null default 0,
  wrong       int  not null default 0,
  coins       int  not null default 0,
  started_at  timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists math_games_user_idx on math_games(user_id, game_date desc);
create index if not exists math_games_week_idx on math_games(game_date, score desc) where status = 'finished';

-- Do'kon
create table if not exists shop_items (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  description text not null default '',
  price       int  not null check (price > 0),
  stock       int  check (stock >= 0),            -- null = cheksiz
  image_mime  text,
  image_b64   text,
  image_ver   int  not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists shop_orders (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  item_id    uuid references shop_items(id) on delete set null,
  item_name  text not null,
  price      int  not null,
  status     text not null default 'new' check (status in ('new', 'confirmed', 'delivered', 'cancelled')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table shop_orders add column if not exists phone text not null default '';
create index if not exists shop_orders_user_idx on shop_orders(user_id);
create index if not exists shop_orders_created_idx on shop_orders(created_at desc);

-- ------------------------------------------------------------------ funksiyalar
-- Sotib olish: bir tranzaksiyada (coin yetarliligi, ombor, buyurtma, coin yechish) — ikki marta yechilib ketmasligi uchun
drop function if exists shop_buy(uuid, uuid);
create or replace function shop_buy(p_user uuid, p_item uuid, p_phone text default '') returns json language plpgsql as $$
declare it shop_items%rowtype; bal bigint; oid uuid;
begin
  perform 1 from users where id = p_user for update;
  if not found then return json_build_object('error', 'no_user'); end if;
  select * into it from shop_items where id = p_item and is_active for update;
  if not found then return json_build_object('error', 'not_found'); end if;
  if it.stock is not null and it.stock <= 0 then return json_build_object('error', 'out_of_stock'); end if;
  select coalesce(sum(amount), 0) into bal from coin_transactions where user_id = p_user;
  if bal < it.price then return json_build_object('error', 'insufficient', 'balance', bal); end if;
  insert into shop_orders (user_id, item_id, item_name, price, phone) values (p_user, it.id, it.name, it.price, coalesce(p_phone, '')) returning id into oid;
  insert into coin_transactions (user_id, amount, type, ref_id, note) values (p_user, -it.price, 'shop', oid, it.name);
  if it.stock is not null then update shop_items set stock = stock - 1 where id = it.id; end if;
  return json_build_object('order_id', oid, 'balance', bal - it.price);
end $$;

-- Buyurtmani bekor qilish: coin qaytariladi, ombor tiklanadi
create or replace function shop_cancel(p_order uuid) returns json language plpgsql as $$
declare o shop_orders%rowtype;
begin
  select * into o from shop_orders where id = p_order for update;
  if not found then return json_build_object('error', 'not_found'); end if;
  if o.status = 'cancelled' then return json_build_object('error', 'already'); end if;
  update shop_orders set status = 'cancelled', updated_at = now() where id = o.id;
  insert into coin_transactions (user_id, amount, type, ref_id, note) values (o.user_id, o.price, 'refund', o.id, o.item_name);
  if o.item_id is not null then update shop_items set stock = stock + 1 where id = o.item_id and stock is not null; end if;
  return json_build_object('ok', true);
end $$;

create or replace function coin_balance(p_user uuid) returns bigint language sql stable as $$
  select coalesce(sum(amount), 0)::bigint from coin_transactions where user_id = p_user
$$;

create or replace function coin_balances_all() returns table (user_id uuid, balance bigint) language sql stable as $$
  select t.user_id, sum(t.amount)::bigint from coin_transactions t group by t.user_id
$$;

-- Reyting: davr ichida yig'ilgan coin (faqat test, challenge va o'yin uchun; sovg'a/do'kon/admin hisobga kirmaydi)
create or replace function coin_leaderboard(p_from timestamptz, p_to timestamptz, p_limit int)
returns table (user_id uuid, full_name text, username text, coins bigint) language sql stable as $$
  select u.id, u.full_name, u.username, sum(t.amount)::bigint as c
  from coin_transactions t join users u on u.id = t.user_id
  where t.amount > 0 and t.type in ('test', 'challenge', 'game') and t.created_at >= p_from and t.created_at < p_to
        and u.role = 'student' and not u.is_blocked
  group by u.id, u.full_name, u.username
  having sum(t.amount) > 0
  order by c desc, max(t.created_at) asc
  limit p_limit
$$;

create or replace function coin_rank(p_user uuid, p_from timestamptz, p_to timestamptz)
returns table (coins bigint, rank bigint) language sql stable as $$
  with s as (
    select t.user_id, sum(t.amount)::bigint as c
    from coin_transactions t join users u on u.id = t.user_id
    where t.amount > 0 and t.type in ('test', 'challenge', 'game') and t.created_at >= p_from and t.created_at < p_to
          and u.role = 'student' and not u.is_blocked
    group by t.user_id
  ), me as (select coalesce((select c from s where user_id = p_user), 0)::bigint as c)
  select me.c, (case when me.c > 0 then (select count(*) + 1 from s where s.c > me.c) end)::bigint from me
$$;

-- Bu funksiyalarni faqat server (service_role) chaqira oladi; anon/authenticated emas
do $$
declare f text;
begin
  foreach f in array array[
    'shop_buy(uuid,uuid,text)', 'shop_cancel(uuid)', 'coin_balance(uuid)', 'coin_balances_all()',
    'coin_leaderboard(timestamptz,timestamptz,int)', 'coin_rank(uuid,timestamptz,timestamptz)'
  ] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
    if exists (select 1 from pg_roles where rolname = 'service_role') then execute format('grant execute on function %s to service_role', f); end if;
  end loop;
end
$$;

-- ======================================================== PREMIUM
alter table users add column if not exists premium_until timestamptz;       -- null yoki o'tgan sana = Free
alter table tests add column if not exists coins_per_correct int not null default 1;  -- birinchi urinishda har to'g'ri javob uchun coin (faqat Premium)

create table if not exists app_settings (
  key   text primary key,
  value text not null default ''
);

create table if not exists premium_payments (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id) on delete cascade,
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  amount       int  not null default 0,
  days         int  not null default 30,
  note         text not null default '',
  created_at   timestamptz not null default now(),
  processed_at timestamptz
);
create index if not exists premium_payments_user_idx on premium_payments(user_id, status);
create index if not exists premium_payments_status_idx on premium_payments(status, created_at desc);
alter table app_settings enable row level security;
alter table premium_payments enable row level security;

-- Bildirishnomalar (ilova ichida)
create table if not exists notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  title      text not null,
  body       text not null default '',
  link       text not null default '',
  is_read    boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_idx on notifications(user_id, is_read, created_at desc);
alter table notifications enable row level security;
alter table word_words enable row level security;
alter table word_daily enable row level security;
alter table word_games enable row level security;
alter table math_games enable row level security;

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
alter table challenges         enable row level security;
alter table challenge_attempts enable row level security;
alter table coin_transactions  enable row level security;
alter table shop_items         enable row level security;
alter table shop_orders        enable row level security;

-- service_role ga ruxsatlar (yangi Supabase loyihalarida kerak bo'lishi mumkin)
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
