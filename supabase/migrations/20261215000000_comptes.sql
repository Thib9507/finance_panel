-- Comptes (PEA, compte-titres, assurance-vie…) et leurs mouvements : ordres avec frais de
-- courtage, frais annuels, retraits (enveloppes) et impôts payés.
-- L'impôt estimé est calculé côté client (js/accounts.js) : rien de fiscal n'est stocké
-- à part le taux personnalisé éventuel et les montants réellement payés.

create table if not exists public.accounts (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 80),
  account_type  text not null default 'cto'
                check (account_type in ('pea','cto','av','per','crypto','livret','autre')),
  broker        text check (broker is null or char_length(broker) <= 80),
  broker_offer  text check (broker_offer is null or char_length(broker_offer) <= 60), -- "courtier:offre" (js/brokers.js)
  opened_on     date,
  tax_rate      numeric(5,2) check (tax_rate is null or (tax_rate >= 0 and tax_rate <= 100)), -- null = taux par défaut du type
  notes         text check (notes is null or char_length(notes) <= 1000),
  created_at    timestamptz not null default now()
);
create index if not exists accounts_user_idx on public.accounts(user_id);

-- kind :
--   order      : ordre d'achat / vente. amount = montant de l'ordre, fees = courtage,
--                cost_basis = prix de revient des titres vendus (ventes) => plus-value
--   fee        : frais hors ordre (droits de garde, gestion…). amount = montant, category = type
--   withdrawal : retrait d'une enveloppe (PEA, assurance-vie, PER). amount = retiré, gain = part de gain
--   tax        : impôt réellement payé. amount = montant, tax_year = année des revenus concernés
--   deposit    : versement d'argent sur le compte (plafond PEA, performance). amount = versé
--   dividend   : dividende / coupon / intérêts reçus. amount = brut, fees = retenue déjà prélevée
-- Un ordre relié à un actif du portefeuille porte asset_id, quantity et price (devise de l'actif) :
-- la quantité et le prix de revient de l'actif sont alors recalculés à partir des ordres.
create table if not exists public.account_entries (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  account_id  uuid not null references public.accounts(id) on delete cascade,
  kind        text not null check (kind in ('order','fee','withdrawal','tax','deposit','dividend')),
  entry_date  date not null default current_date,
  label       text check (label is null or char_length(label) <= 120),
  side        text check (side is null or side in ('buy','sell')),
  market      text check (market is null or market in ('eu','us','crypto','other')),
  amount      numeric(14,2) not null default 0 check (amount >= 0),
  fees        numeric(14,2) not null default 0 check (fees >= 0),
  cost_basis  numeric(14,2) check (cost_basis is null or cost_basis >= 0),
  gain        numeric(14,2),
  category    text check (category is null or char_length(category) <= 60),
  tax_year    int check (tax_year is null or tax_year between 1990 and 2100),
  asset_id    uuid references public.assets(id) on delete set null,
  quantity    numeric(20,8) check (quantity is null or quantity >= 0),
  price       numeric(20,6) check (price is null or price >= 0),
  notes       text check (notes is null or char_length(notes) <= 1000),
  created_at  timestamptz not null default now()
);
create index if not exists account_entries_asset_idx on public.account_entries(asset_id);
create index if not exists account_entries_user_idx on public.account_entries(user_id);
create index if not exists account_entries_account_idx on public.account_entries(account_id);

alter table public.accounts        enable row level security;
alter table public.account_entries enable row level security;

do $$
declare t text;
begin
  foreach t in array array['accounts','account_entries'] loop
    execute format('create policy "own_select" on public.%I for select to authenticated using ((select auth.uid()) = user_id)', t);
    execute format('create policy "own_insert" on public.%I for insert to authenticated with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "own_update" on public.%I for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
    execute format('create policy "own_delete" on public.%I for delete to authenticated using ((select auth.uid()) = user_id)', t);
  end loop;
end $$;

-- Un mouvement doit appartenir à un compte du même utilisateur
create or replace function public.check_account_entry_owner()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if not exists (select 1 from public.accounts a where a.id = new.account_id and a.user_id = new.user_id) then
    raise exception 'account must belong to the current user';
  end if;
  if new.asset_id is not null
     and not exists (select 1 from public.assets x where x.id = new.asset_id and x.user_id = new.user_id) then
    raise exception 'asset must belong to the current user';
  end if;
  return new;
end $$;

create trigger account_entries_owner
  before insert or update on public.account_entries
  for each row execute function public.check_account_entry_owner();

-- Compte d'un actif du portefeuille (pour calculer ses frais d'achat avec la grille du courtier)
alter table public.assets
  add column if not exists account_id uuid references public.accounts(id) on delete set null;
create index if not exists assets_account_idx on public.assets(account_id);

create or replace function public.check_asset_account_owner()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.account_id is not null
     and not exists (select 1 from public.accounts a where a.id = new.account_id and a.user_id = new.user_id) then
    raise exception 'account must belong to the current user';
  end if;
  return new;
end $$;

create trigger assets_account_owner
  before insert or update of account_id on public.assets
  for each row execute function public.check_asset_account_owner();
