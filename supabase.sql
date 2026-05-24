-- Run this in Supabase SQL editor
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  role text not null default 'user' check (role in ('admin','user')),
  created_at timestamp with time zone not null default now()
);

alter table public.profiles enable row level security;

create policy if not exists "users can read own profile"
on public.profiles
for select
using (auth.uid() = id);

create policy if not exists "users can update own profile"
on public.profiles
for update
using (auth.uid() = id);

create policy if not exists "users can insert own profile"
on public.profiles
for insert
with check (auth.uid() = id);

create or replace function public.handle_new_user_profile()
returns trigger
language plpgsql
security definer
as $$
begin
  insert into public.profiles (id, email, role)
  values (new.id, new.email, 'user')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created_profile on auth.users;
create trigger on_auth_user_created_profile
after insert on auth.users
for each row execute procedure public.handle_new_user_profile();
