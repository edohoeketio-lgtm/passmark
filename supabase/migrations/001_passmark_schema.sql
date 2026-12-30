-- Passmark Production Schema & Row Level Security (RLS)
-- Paste into Supabase Dashboard -> SQL Editor -> Run

create extension if not exists "pgcrypto";

-- 1. PROFILES (one row per auth user: student, guardian, or admin)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'student' check (role in ('student', 'guardian', 'admin')),
  first_name text not null default '',
  target_exam text not null default 'jamb' check (target_exam in ('jamb', 'waec', 'neco')),
  target_score integer not null default 250,
  exam_year text not null default '2027',
  selected_subjects text[] not null default array['english', 'mathematics', 'economics', 'government'],
  daily_goal integer not null default 10,
  streak integer not null default 0,
  streak_freezes integer not null default 1,
  last_active_date date,
  total_answered integer not null default 0,
  total_correct integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Auto-create profile when a user signs up
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, first_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'first_name', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 2. GUARDIAN LINKS (replaces legacy hardcoded PIN modal)
create table if not exists public.guardian_links (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  guardian_id uuid references public.profiles(id) on delete set null,
  invite_code text not null unique,
  verified_at timestamptz,
  created_at timestamptz not null default now()
);

-- 3. SUBSCRIPTIONS (Paystack-verified entitlements)
create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  plan text not null check (plan in ('free', 'weekly', 'monthly', 'season', 'bundle', 'b2b_school')),
  status text not null default 'active' check (status in ('active', 'expired', 'cancelled')),
  paystack_customer_code text,
  paystack_reference text,
  amount_ngn integer not null default 0,
  starts_at timestamptz not null default now(),
  expires_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_subscriptions_user on public.subscriptions(user_id, status, expires_at);

-- 4. PAYSTACK EVENTS (idempotency log for webhooks; service_role only)
create table if not exists public.paystack_events (
  reference text primary key,
  event text not null,
  payload jsonb not null,
  processed_at timestamptz not null default now()
);

-- 5. QUESTIONS (curated + cached ALOC; answers/marking schemes kept server-side)
create table if not exists public.questions (
  id text primary key,
  source text not null default 'curated' check (source in ('curated', 'aloc')),
  exam text not null check (exam in ('jamb', 'waec', 'neco')),
  subject text not null,
  year integer,
  topic text,
  type text not null default 'mcq' check (type in ('mcq', 'theory')),
  question text not null,
  options jsonb,
  hint text,
  explanation text,
  correct_answer text,
  marking_scheme jsonb,
  sample_answer text,
  max_marks integer default 6,
  created_at timestamptz not null default now()
);

create index if not exists idx_questions_lookup on public.questions(exam, subject, type);

-- 6. QUIZ SESSIONS
create table if not exists public.quiz_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  exam text not null check (exam in ('jamb', 'waec', 'neco')),
  subject text not null,
  mode text not null default 'practice' check (mode in ('practice', 'exam', 'quick_fix', 'mock')),
  correct_count integer not null default 0,
  total_count integer not null default 0,
  percentage numeric(5,2) not null default 0,
  projected_score integer,
  grade text,
  passed_for_uni boolean default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_quiz_sessions_user on public.quiz_sessions(user_id, created_at desc);

-- 7. QUESTION ATTEMPTS
create table if not exists public.question_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  session_id uuid references public.quiz_sessions(id) on delete set null,
  question_id text not null,
  selected_answer text,
  is_correct boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_attempts_user on public.question_attempts(user_id, created_at desc);

-- 8. SPACED REPETITION QUEUE (replaces flat missedQuestions slice)
create table if not exists public.srs_cards (
  user_id uuid not null references public.profiles(id) on delete cascade,
  question_id text not null,
  ease numeric(4,2) not null default 2.50,
  interval_days integer not null default 1,
  reps integer not null default 0,
  due_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, question_id)
);

-- 9. STUDY PLANS (weekly calendar)
create table if not exists public.study_plans (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  week_json jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 10. AI USAGE LEDGER (per-user cost guardrails & analytics)
create table if not exists public.ai_usage_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null,
  prompt_tokens integer not null default 0,
  completion_tokens integer not null default 0,
  est_cost_usd numeric(10,6) not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_ai_usage_user on public.ai_usage_ledger(user_id, created_at desc);

-- =========================================================================
-- ROW LEVEL SECURITY (RLS)
-- =========================================================================
alter table public.profiles enable row level security;
alter table public.guardian_links enable row level security;
alter table public.subscriptions enable row level security;
alter table public.paystack_events enable row level security;
alter table public.questions enable row level security;
alter table public.quiz_sessions enable row level security;
alter table public.question_attempts enable row level security;
alter table public.srs_cards enable row level security;
alter table public.study_plans enable row level security;
alter table public.ai_usage_ledger enable row level security;

-- Profiles: users read/update only their own row; linked guardians can read student profile
create policy "profiles_select_own" on public.profiles
  for select using (
    auth.uid() = id
    or exists (
      select 1 from public.guardian_links gl
      where gl.student_id = profiles.id and gl.guardian_id = auth.uid() and gl.verified_at is not null
    )
  );
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = id);

-- Guardian links: student or linked guardian can view; student creates
create policy "guardian_links_select" on public.guardian_links
  for select using (auth.uid() = student_id or auth.uid() = guardian_id);
create policy "guardian_links_insert_student" on public.guardian_links
  for insert with check (auth.uid() = student_id);

-- Subscriptions: user reads own only (writes happen via server service_role on Paystack webhook)
create policy "subscriptions_select_own" on public.subscriptions
  for select using (auth.uid() = user_id);

-- Paystack events: no public access (service_role bypasses RLS)

-- Questions: read-only via server/service_role so correct_answer & marking_scheme never leak directly

-- Quiz sessions: student reads/inserts own; linked guardian reads
create policy "quiz_sessions_select" on public.quiz_sessions
  for select using (
    auth.uid() = user_id
    or exists (
      select 1 from public.guardian_links gl
      where gl.student_id = quiz_sessions.user_id and gl.guardian_id = auth.uid() and gl.verified_at is not null
    )
  );
create policy "quiz_sessions_insert_own" on public.quiz_sessions
  for insert with check (auth.uid() = user_id);

-- Question attempts: own only
create policy "attempts_select_own" on public.question_attempts
  for select using (auth.uid() = user_id);
create policy "attempts_insert_own" on public.question_attempts
  for insert with check (auth.uid() = user_id);

-- SRS cards: own only
create policy "srs_manage_own" on public.srs_cards
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Study plans: own only
create policy "study_plans_manage_own" on public.study_plans
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- AI usage ledger: user reads own only (writes via service_role)
create policy "ai_usage_select_own" on public.ai_usage_ledger
  for select using (auth.uid() = user_id);
