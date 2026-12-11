-- Staking des cryptos : rendement annuel (APY, en %) et date de début.
-- La quantité saisie est celle au début du staking ; les récompenses sont estimées
-- côté client (intérêts composés quotidiens), voir js/market.js > quantityAt().
-- Frais : purchase_fees = frais d'achat / courtage (montant total, devise de l'actif),
-- ter = frais de gestion annuels d'un ETF / fonds (en %).
alter table public.assets
  add column if not exists staking_apy numeric(7,4) check (staking_apy is null or (staking_apy > 0 and staking_apy <= 1000)),
  add column if not exists staking_since date,
  add column if not exists purchase_fees numeric(14,2) not null default 0 check (purchase_fees >= 0),
  add column if not exists ter numeric(6,4) check (ter is null or (ter >= 0 and ter <= 10));
