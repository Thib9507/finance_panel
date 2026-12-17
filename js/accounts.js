// Calculs de la page « Comptes » : frais, plus-values réalisées et estimation d'impôt.
// Règles françaises simplifiées (particulier résident). Ce n'est PAS un calcul officiel :
// l'utilisateur peut toujours imposer son propre taux par compte (accounts.tax_rate).
import { parseYmd } from "./util.js";

// taxOn : ce qui déclenche l'impôt.
//   sale       : chaque vente avec plus-value (compte-titres, crypto)
//   withdrawal : seulement les retraits d'argent de l'enveloppe (PEA, assurance-vie, PER)
//   none       : jamais (livrets réglementés)
export const ACCOUNT_TYPES = {
  pea: { label: "PEA", long: "Plan d'épargne en actions", option: "PEA · Plan d'épargne en actions (ou PEA-PME)", taxOn: "withdrawal" },
  cto: { label: "Compte-titres", long: "Compte-titres ordinaire (CTO)", option: "CTO · Compte-titres ordinaire (actions, ETF du monde entier)", taxOn: "sale" },
  av: { label: "Assurance-vie", long: "Contrat d'assurance-vie", option: "AV · Assurance-vie (ex. Linxea Spirit, Lucya Cardif)", taxOn: "withdrawal" },
  per: { label: "PER", long: "Plan d'épargne retraite", option: "PER · Plan d'épargne retraite (bloqué jusqu'à la retraite)", taxOn: "withdrawal" },
  crypto: { label: "Crypto", long: "Plateforme crypto", option: "Crypto · Plateforme crypto (ex. Binance, Kraken, Coinbase)", taxOn: "sale" },
  livret: { label: "Livret", long: "Livret réglementé (A, LDDS, LEP…)", option: "Livret · Livret réglementé (ex. Livret A, LDDS, LEP)", taxOn: "none" },
  autre: { label: "Autre", long: "Autre compte", option: "Autre · Autre compte (ex. compte à terme, PEE d'entreprise)", taxOn: "sale" },
};

export const FEE_CATEGORIES = ["Droits de garde", "Frais de gestion", "Tenue de compte", "Frais de transfert", "Frais de change", "Autre"];
// Exemples affichés dans la liste déroulante (la valeur enregistrée reste le nom seul)
export const FEE_EXAMPLES = {
  "Droits de garde": "conservation des titres, ex. 0,1 %/an",
  "Frais de gestion": "ex. 0,5 %/an d'une assurance-vie",
  "Tenue de compte": "forfait annuel, ex. 30 €/an",
  "Frais de transfert": "changement de courtier, ex. 15 € par ligne",
  "Frais de change": "conversion € ↔ $, ex. 0,25 %",
  "Autre": "ex. frais d'inactivité, relevé papier",
};

// Hausse de la CSG au 1er janvier 2026 (LFSS 2026) : prélèvements sociaux 17,2 % -> 18,6 %,
// flat tax 30 % -> 31,4 %. L'assurance-vie reste à 17,2 %.
const flatTax = (year) => (year >= 2026 ? 31.4 : 30);
const social = (year) => (year >= 2026 ? 18.6 : 17.2);

export function yearsBetween(from, to) {
  if (!from) return null;
  const a = parseYmd(from), b = parseYmd(to);
  let y = b.getFullYear() - a.getFullYear();
  if (b.getMonth() < a.getMonth() || (b.getMonth() === a.getMonth() && b.getDate() < a.getDate())) y--;
  return y;
}

// Taux par défaut (%) pour un événement imposable à la date `date`
export function defaultRate(acc, date) {
  const year = parseYmd(date).getFullYear();
  const age = yearsBetween(acc.opened_on, date);
  switch (acc.account_type) {
    case "livret": return 0;
    // PEA : après 5 ans, seulement les prélèvements sociaux. Date d'ouverture inconnue => on
    // suppose moins de 5 ans (estimation prudente, plus haute).
    case "pea": return age != null && age >= 5 ? social(year) : flatTax(year);
    // Assurance-vie : après 8 ans, prélèvements sociaux seuls (17,2 %), l'abattement annuel de
    // 4 600 € couvrant souvent l'impôt sur le revenu ; avant 8 ans : 12,8 % + 17,2 %.
    case "av": return age != null && age >= 8 ? 17.2 : 30;
    default: return flatTax(year);
  }
}

export const rateFor = (acc, date) => (acc.tax_rate != null ? acc.tax_rate : defaultRate(acc, date));

// Plus-value (ou moins-value si négative) d'un mouvement, null s'il n'est pas imposable
export function entryGain(acc, e) {
  const on = ACCOUNT_TYPES[acc.account_type]?.taxOn;
  if (on === "sale" && e.kind === "order" && e.side === "sell" && e.cost_basis != null) return e.amount - e.fees - e.cost_basis;
  if (on === "withdrawal" && e.kind === "withdrawal" && e.gain != null) return e.gain;
  return null;
}

// Frais payés dans un mouvement (courtage d'un ordre, frais annuels)
export const entryFees = (e) => (e.kind === "order" ? e.fees : e.kind === "fee" ? e.amount : 0);

export const yearOf = (e) => (e.kind === "tax" ? e.tax_year : parseYmd(e.entry_date).getFullYear());

// Dividendes : imposés à la flat tax sur un compte-titres (et types « sale »), pas dans une
// enveloppe (PEA, assurance-vie, PER) tant que l'argent y reste.
export const dividendTaxed = (acc) => ACCOUNT_TYPES[acc.account_type]?.taxOn === "sale";
export const dividendTax = (acc, e) => (dividendTaxed(acc) ? (e.amount * rateFor(acc, e.entry_date)) / 100 : 0);

// Plafond de versements d'un PEA classique
export const PEA_CAP = 150000;

// Versements et retraits d'un compte (tous temps confondus)
export function depositSummary(acc, entries) {
  let deposited = 0, withdrawn = 0;
  for (const e of entries) {
    if (e.account_id !== acc.id) continue;
    if (e.kind === "deposit") deposited += e.amount;
    if (e.kind === "withdrawal") withdrawn += e.amount;
  }
  return { deposited, withdrawn, net: deposited - withdrawn };
}

// Récapitulatif d'un compte par année : { [année]: { fees, gains, losses, net, tax, paid, orders, dividends } }
// Impôt estimé = max(0, Σ plus-value × taux) + impôt sur les dividendes : les moins-values de
// l'année compensent les gains du même compte, pas les dividendes (le report sur 10 ans et la
// compensation entre comptes ne sont pas gérés).
export function yearSummary(acc, entries) {
  const out = {};
  const row = (y) => (out[y] ??= { fees: 0, gains: 0, losses: 0, net: 0, taxRaw: 0, tax: 0, paid: 0, orders: 0, dividends: 0, divTax: 0, deposits: 0, rates: new Set() });
  for (const e of entries) {
    if (e.account_id !== acc.id) continue;
    if (e.kind === "tax") { row(e.tax_year).paid += e.amount; continue; }
    const r = row(yearOf(e));
    r.fees += entryFees(e);
    if (e.kind === "order") r.orders++;
    if (e.kind === "deposit") r.deposits += e.amount;
    if (e.kind === "dividend") {
      r.dividends += e.amount;
      r.divTax += dividendTax(acc, e);
      if (dividendTaxed(acc)) r.rates.add(rateFor(acc, e.entry_date));
    }
    const g = entryGain(acc, e);
    if (g != null) {
      if (g >= 0) r.gains += g; else r.losses -= g;
      const rate = rateFor(acc, e.entry_date);
      r.taxRaw += (g * rate) / 100;
      r.rates.add(rate);
    }
  }
  for (const r of Object.values(out)) {
    r.net = r.gains - r.losses;
    r.tax = Math.max(0, r.taxRaw) + r.divTax;
  }
  return out;
}
