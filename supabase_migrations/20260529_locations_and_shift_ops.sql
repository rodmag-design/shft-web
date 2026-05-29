-- Deploy 1 foundation: locations + operational shift fields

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

create index if not exists idx_locations_user_id on public.locations(user_id);
create index if not exists idx_locations_user_active on public.locations(user_id, is_active);

drop trigger if exists trg_locations_updated_at on public.locations;
create trigger trg_locations_updated_at
before update on public.locations
for each row execute procedure public.set_updated_at();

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

update public.shifts
set shift_status = 'completed'
where shift_status is null;

update public.shifts
set modality = 'plantao'
where modality is null;
