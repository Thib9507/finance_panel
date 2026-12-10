-- Finance Panel : schéma initial
-- Chaque table métier porte un user_id et est protégée par RLS :
-- un compte ne voit et ne modifie que ses propres lignes.

-- ---------------------------------------------------------------
-- Groupes d'actifs
-- ---------------------------------------------------------------
create table if not exists public.asset_groups (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  created_at  timestamptz not null default now()
);
create index if not exists asset_groups_user_idx on public.asset_groups(user_id);

-- ---------------------------------------------------------------
-- Actifs du portefeuille
-- symbol : ticker Yahoo Finance (AAPL, MC.PA, GC=F, BTC-USD…) ; null = actif manuel
-- isin : identifiant unique international du titre (FR0000121014…), facultatif
-- unit_price : prix d'achat unitaire (dans la devise de l'actif)
-- manual_price : valeur unitaire actuelle pour un actif sans cotation
-- ---------------------------------------------------------------
create table if not exists public.assets (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  symbol         text check (symbol is null or char_length(symbol) between 1 and 32),
  name           text not null check (char_length(name) between 1 and 120),
  isin           text check (isin is null or isin ~ '^[A-Z]{2}[A-Z0-9]{9}[0-9]$'),
  asset_type     text not null default 'action'
                 check (asset_type in ('action','etf','matiere','crypto','devise','obligation','autre')),
  currency       text not null default 'EUR' check (char_length(currency) = 3),
  quantity       numeric(20,8) not null default 0 check (quantity >= 0),
  unit_price     numeric(20,6) not null default 0 check (unit_price >= 0),
  manual_price   numeric(20,6) check (manual_price is null or manual_price >= 0),
  purchase_date  date,
  notes          text check (notes is null or char_length(notes) <= 1000),
  created_at     timestamptz not null default now()
);
create index if not exists assets_user_idx on public.assets(user_id);

-- ---------------------------------------------------------------
-- Appartenance actif <-> groupe (un actif peut être dans plusieurs groupes)
-- ---------------------------------------------------------------
create table if not exists public.asset_group_members (
  asset_id  uuid not null references public.assets(id) on delete cascade,
  group_id  uuid not null references public.asset_groups(id) on delete cascade,
  user_id   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  primary key (asset_id, group_id)
);
create index if not exists agm_user_idx on public.asset_group_members(user_id);
create index if not exists agm_group_idx on public.asset_group_members(group_id);

-- ---------------------------------------------------------------
-- Budget : revenus, abonnements, charges
-- ---------------------------------------------------------------
create table if not exists public.budget_items (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind        text not null check (kind in ('income','subscription','expense')),
  label       text not null check (char_length(label) between 1 and 120),
  amount      numeric(14,2) not null check (amount >= 0),
  frequency   text not null default 'monthly'
              check (frequency in ('weekly','monthly','quarterly','yearly')),
  category    text not null default 'Autre' check (char_length(category) between 1 and 60),
  start_date  date not null default current_date,
  end_date    date,
  active      boolean not null default true,
  notes       text check (notes is null or char_length(notes) <= 1000),
  created_at  timestamptz not null default now()
);
create index if not exists budget_items_user_idx on public.budget_items(user_id);

-- ---------------------------------------------------------------
-- Cache des cours (écrit uniquement par l'Edge Function avec la clé service)
-- ---------------------------------------------------------------
create table if not exists public.market_cache (
  key         text primary key,
  payload     jsonb not null,
  fetched_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------
alter table public.asset_groups        enable row level security;
alter table public.assets              enable row level security;
alter table public.asset_group_members enable row level security;
alter table public.budget_items        enable row level security;
alter table public.market_cache        enable row level security; -- aucune policy : inaccessible aux clients

do $$
declare t text;
begin
  foreach t in array array['asset_groups','assets','asset_group_members','budget_items'] loop
    execute format('create policy "own_select" on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('create policy "own_insert" on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "own_update" on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "own_delete" on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t);
  end loop;
end $$;

-- Un membre de groupe doit relier un actif ET un groupe du même utilisateur
create or replace function public.check_group_member_owner()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if not exists (select 1 from public.assets a where a.id = new.asset_id and a.user_id = new.user_id)
     or not exists (select 1 from public.asset_groups g where g.id = new.group_id and g.user_id = new.user_id) then
    raise exception 'asset and group must belong to the current user';
  end if;
  return new;
end $$;

create trigger asset_group_members_owner
  before insert or update on public.asset_group_members
  for each row execute function public.check_group_member_owner();
