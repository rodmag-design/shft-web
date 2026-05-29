-- Run this file in Supabase SQL editor.
-- It creates an organized per-user data model with RLS policies.

create extension if not exists pgcrypto;

-- Generic updated_at helper.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- Profiles (1:1 with auth.users)
create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  email text,
  full_name text,
  avatar_url text,
  role text not null default 'user' check (role in ('admin', 'user')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
before update on public.profiles
for each row execute procedure public.set_updated_at();

create index if not exists idx_profiles_email on public.profiles(email);

-- Financial settings (1:1 per user)
create table if not exists public.financial_settings (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  base_shift_value numeric(12,2) not null default 0,
  night_shift_extra numeric(12,2) not null default 0,
  weekend_shift_extra numeric(12,2) not null default 0,
  tax_percent numeric(5,2) not null default 0 check (tax_percent >= 0 and tax_percent <= 100),
  monthly_fixed_cost numeric(12,2) not null default 0,
  retirement_monthly numeric(12,2) not null default 0,
  travel_annual_target numeric(12,2) not null default 0,
  started_tracking_at date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_financial_settings_updated_at on public.financial_settings;
create trigger trg_financial_settings_updated_at
before update on public.financial_settings
for each row execute procedure public.set_updated_at();

create index if not exists idx_financial_settings_user_id on public.financial_settings(user_id);

-- Goals (1:N)
create table if not exists public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  category text not null default 'outro',
  annual_target_value numeric(12,2) not null default 0,
  already_saved_value numeric(12,2) not null default 0,
  target_date date,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_goals_updated_at on public.goals;
create trigger trg_goals_updated_at
before update on public.goals
for each row execute procedure public.set_updated_at();

create index if not exists idx_goals_user_id on public.goals(user_id);
create index if not exists idx_goals_user_active on public.goals(user_id, is_active);

-- Shifts (1:N)
create table if not exists public.shifts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  shift_date date not null,
  shift_type text not null check (shift_type in ('semana', 'final_de_semana', 'noturno', 'extra')),
  gross_value numeric(12,2) not null default 0,
  net_value numeric(12,2) not null default 0,
  is_completed boolean not null default true,
  source text not null default 'manual' check (source in ('manual', 'onboarding', 'import')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_shifts_updated_at on public.shifts;
create trigger trg_shifts_updated_at
before update on public.shifts
for each row execute procedure public.set_updated_at();

create index if not exists idx_shifts_user_id on public.shifts(user_id);
create index if not exists idx_shifts_user_date on public.shifts(user_id, shift_date desc);
create index if not exists idx_shifts_user_type on public.shifts(user_id, shift_type);

-- Simulations (optional history)
create table if not exists public.simulations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  simulated_shift_value numeric(12,2) not null default 0,
  required_shifts_until_year_end integer not null default 0,
  monthly_reduction integer not null default 0,
  annual_reduction integer not null default 0,
  freedom_percent numeric(5,2) not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_simulations_user_id on public.simulations(user_id);
create index if not exists idx_simulations_user_created_at on public.simulations(user_id, created_at desc);

-- Enable RLS
alter table public.profiles enable row level security;
alter table public.financial_settings enable row level security;
alter table public.goals enable row level security;
alter table public.shifts enable row level security;
alter table public.simulations enable row level security;

-- Profiles policies
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
for select using (auth.uid() = user_id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
for insert with check (auth.uid() = user_id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
for update using (auth.uid() = user_id);

-- Financial settings policies
drop policy if exists "financial_settings_select_own" on public.financial_settings;
create policy "financial_settings_select_own" on public.financial_settings
for select using (auth.uid() = user_id);

drop policy if exists "financial_settings_insert_own" on public.financial_settings;
create policy "financial_settings_insert_own" on public.financial_settings
for insert with check (auth.uid() = user_id);

drop policy if exists "financial_settings_update_own" on public.financial_settings;
create policy "financial_settings_update_own" on public.financial_settings
for update using (auth.uid() = user_id);

drop policy if exists "financial_settings_delete_own" on public.financial_settings;
create policy "financial_settings_delete_own" on public.financial_settings
for delete using (auth.uid() = user_id);

-- Goals policies
drop policy if exists "goals_select_own" on public.goals;
create policy "goals_select_own" on public.goals
for select using (auth.uid() = user_id);

drop policy if exists "goals_insert_own" on public.goals;
create policy "goals_insert_own" on public.goals
for insert with check (auth.uid() = user_id);

drop policy if exists "goals_update_own" on public.goals;
create policy "goals_update_own" on public.goals
for update using (auth.uid() = user_id);

drop policy if exists "goals_delete_own" on public.goals;
create policy "goals_delete_own" on public.goals
for delete using (auth.uid() = user_id);

-- Shifts policies
drop policy if exists "shifts_select_own" on public.shifts;
create policy "shifts_select_own" on public.shifts
for select using (auth.uid() = user_id);

drop policy if exists "shifts_insert_own" on public.shifts;
create policy "shifts_insert_own" on public.shifts
for insert with check (auth.uid() = user_id);

drop policy if exists "shifts_update_own" on public.shifts;
create policy "shifts_update_own" on public.shifts
for update using (auth.uid() = user_id);

drop policy if exists "shifts_delete_own" on public.shifts;
create policy "shifts_delete_own" on public.shifts
for delete using (auth.uid() = user_id);

-- Simulations policies
drop policy if exists "simulations_select_own" on public.simulations;
create policy "simulations_select_own" on public.simulations
for select using (auth.uid() = user_id);

drop policy if exists "simulations_insert_own" on public.simulations;
create policy "simulations_insert_own" on public.simulations
for insert with check (auth.uid() = user_id);

drop policy if exists "simulations_delete_own" on public.simulations;
create policy "simulations_delete_own" on public.simulations
for delete using (auth.uid() = user_id);

-- Auto-create profile row when a new auth user is created.
create or replace function public.handle_new_user_profile()
returns trigger
language plpgsql
security definer
as $$
begin
  insert into public.profiles (user_id, email, full_name, role)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'name', split_part(coalesce(new.email, ''), '@', 1)),
    'user'
  )
  on conflict (user_id) do nothing;

  insert into public.financial_settings (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
after insert on auth.users
for each row execute procedure public.handle_new_user_profile();

-- ---------------------------------------------
-- Deploy 1 extension (operational layer)
-- ---------------------------------------------

create table if not exists public.locations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  color text not null default '#111111',
  default_shift_value numeric(12,2) not null default 0,
  night_shift_extra numeric(12,2) not null default 0,
  weekend_shift_extra numeric(12,2) not null default 0,
  payment_term_days integer not null default 30,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

drop trigger if exists trg_locations_updated_at on public.locations;
create trigger trg_locations_updated_at
before update on public.locations
for each row execute procedure public.set_updated_at();

create index if not exists idx_locations_user_id on public.locations(user_id);
create index if not exists idx_locations_user_active on public.locations(user_id, is_active);

alter table public.locations enable row level security;

drop policy if exists "locations_select_own" on public.locations;
create policy "locations_select_own" on public.locations
for select using (auth.uid() = user_id);

drop policy if exists "locations_insert_own" on public.locations;
create policy "locations_insert_own" on public.locations
for insert with check (auth.uid() = user_id);

drop policy if exists "locations_update_own" on public.locations;
create policy "locations_update_own" on public.locations
for update using (auth.uid() = user_id);

drop policy if exists "locations_delete_own" on public.locations;
create policy "locations_delete_own" on public.locations
for delete using (auth.uid() = user_id);

alter table public.shifts
  add column if not exists shift_status text not null default 'completed' check (shift_status in ('planned', 'completed', 'paid', 'canceled')),
  add column if not exists modality text not null default 'plantao' check (modality in ('plantao', 'meio_plantao', 'horas')),
  add column if not exists hours numeric(6,2),
  add column if not exists location_id uuid references public.locations(id) on delete set null,
  add column if not exists payment_due_date date,
  add column if not exists paid_at date;

create index if not exists idx_shifts_user_status on public.shifts(user_id, shift_status);
create index if not exists idx_shifts_user_payment_due on public.shifts(user_id, payment_due_date);
create index if not exists idx_shifts_user_location on public.shifts(user_id, location_id);
