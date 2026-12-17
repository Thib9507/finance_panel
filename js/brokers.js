// Courtiers en ligne, leurs offres et leurs grilles de frais de courtage (actions / ETF).
// Sert à pré-remplir les frais d'un ordre : l'utilisateur peut toujours corriger le montant.
//
// MISE À JOUR : les tarifs changent. Vérifier chaque grille sur la brochure tarifaire officielle
// du courtier (`source` = page où la grille a été relevée), corriger les chiffres et mettre
// `checked` à la date du jour. Garder ce format (pas de logique ailleurs).
//
// Règle de frais par marché (`eu` = Euronext Paris / Amsterdam / Bruxelles, `us` = NYSE / Nasdaq,
// `crypto` = achat de cryptomonnaie) :
//   tiers : [{ upTo, fee }]  frais fixe pour un ordre ≤ upTo (première tranche qui convient)
//   pct   : % du montant au-delà de la dernière tranche (null = inconnu => pas de calcul)
//   min   : minimum appliqué au pourcentage
//   fixed : frais fixe quel que soit le montant
//   add   : frais fixe ajouté au pourcentage (ex. 0,99 % + 0,12 €)
//   symbolPct : { "BTC-USD": 0.99 } pourcentage propre à certains symboles Yahoo
// `kind` : "broker" (actions, ETF) ou "crypto" (plateforme crypto).
// Sur un PEA, les frais sont plafonnés à 0,5 % du montant de l'ordre (plafond légal en ligne).

export const BROKERS_CHECKED = "2026-12-15";

export const BROKERS = [
  {
    id: "boursobank", kind: "broker", name: "BoursoBank (Boursorama)", checked: "2026-12-15",
    source: "https://www.boursobank.com/content/brochure_tarifaire/boursorama_bt.pdf",
    offers: [
      { id: "decouverte", name: "Découverte", eu: { tiers: [{ upTo: 500, fee: 1.99 }], pct: 0.6 }, us: { tiers: [{ upTo: 6000, fee: 6.95 }], pct: null }, note: "Offre par défaut, sans condition d'activité." },
      { id: "classic", name: "Classic", eu: { tiers: [{ upTo: 1000, fee: 5.5 }], pct: 0.48 }, us: { tiers: [{ upTo: 6000, fee: 6.95 }], pct: null }, note: "Compte-titres uniquement ; 5,95 €/mois sans ordre dans le mois." },
      { id: "trader", name: "Trader", eu: { tiers: [{ upTo: 7750, fee: 16.65 }], pct: 0.22 }, us: { tiers: [{ upTo: 6000, fee: 6.95 }], pct: null }, note: "5,95 €/mois sans ordre dans le mois." },
      { id: "ultimate", name: "Ultimate Trader", eu: { tiers: [{ upTo: 10000, fee: 9.9 }], pct: 0.12 }, us: { tiers: [{ upTo: 6000, fee: 6.95 }], pct: null }, note: "30 ordres par mois minimum, sinon forfait de 119 €." },
    ],
  },
  {
    id: "fortuneo", kind: "broker", name: "Fortuneo", checked: "2026-12-15",
    source: "https://www.fortuneo.fr/bourse/tarifs",
    offers: [
      { id: "starter", name: "Starter", eu: { pct: 0.35 }, note: "Le 1er ordre de 500 € maximum de chaque mois est offert (non déduit ici)." },
      { id: "progress", name: "Progress", eu: { tiers: [{ upTo: 3000, fee: 4.9 }], pct: 0.15 } },
      { id: "traderpro", name: "Trader Pro", eu: { tiers: [{ upTo: 10000, fee: 9.5 }], pct: 0.1 } },
    ],
  },
  {
    id: "traderepublic", kind: "broker", name: "Trade Republic", checked: "2026-12-15",
    source: "https://place-des-epargnants.fr/observatoire/frais-courtiers/",
    offers: [{ id: "standard", name: "Standard", eu: { fixed: 1 }, us: { fixed: 1 }, crypto: { fixed: 1 }, note: "1 € par ordre, crypto comprise (écart de cotation non publié) ; plans d'investissement programmés gratuits." }],
  },
  {
    id: "degiro", kind: "broker", name: "DEGIRO", checked: "2026-12-15",
    source: "https://www.xtb.com/fr/formation/meilleur-broker",
    offers: [{ id: "standard", name: "Standard", eu: { fixed: 2 }, us: { fixed: 2 }, note: "1 € de courtage + 1 € de frais de traitement ; ETF de la sélection « core » : 1 €. Pas de PEA." }],
  },
  {
    id: "boursedirect", kind: "broker", name: "Bourse Direct", checked: "2026-12-15",
    source: "https://place-des-epargnants.fr/observatoire/frais-courtiers/",
    offers: [{ id: "standard", name: "Standard", eu: { tiers: [{ upTo: 500, fee: 0.99 }, { upTo: 1000, fee: 1.9 }, { upTo: 2000, fee: 2.9 }, { upTo: 4400, fee: 3.8 }], pct: 0.09 } }],
  },
  {
    id: "saxo", kind: "broker", name: "Saxo Banque", checked: "2026-12-15",
    source: "https://www.xtb.com/fr/formation/meilleur-broker",
    offers: [{ id: "classic", name: "Classic", eu: { pct: 0.08, min: 2 }, note: "Tarifs dégressifs pour les statuts Platinum et VIP." }],
  },
  {
    id: "ibkr", kind: "broker", name: "Interactive Brokers", checked: "2026-12-15",
    source: "https://www.xtb.com/fr/formation/meilleur-broker",
    offers: [{ id: "fixed", name: "Tarif fixe", eu: { pct: 0.05, min: 3 }, note: "Actions américaines facturées à l'action : saisis les frais à la main." }],
  },
  {
    id: "xtb", kind: "broker", name: "XTB", checked: "2026-12-15",
    source: "https://www.xtb.com/fr/formation/meilleur-broker",
    offers: [{ id: "standard", name: "Standard", eu: { fixed: 0 }, us: { fixed: 0 }, note: "0 € jusqu'à 100 000 € d'ordres par mois, puis 0,2 % (minimum 10 €). Pas de PEA." }],
  },

  // ---------- Plateformes crypto (relevé du 15/12/2026, hors écart de cotation et frais de carte) ----------
  // Binance n'est pas listée : sans agrément MiCA, elle a cessé ses services de trading en France
  // le 1er juillet 2026 (source grainedinvestisseur).
  {
    id: "kraken", kind: "crypto", name: "Kraken", checked: "2026-12-15",
    source: "https://www.grainedinvestisseur.com/comparatif-plateformes-crypto-monnaie/",
    offers: [
      { id: "simple", name: "Achat simple", crypto: { pct: 1 } },
      { id: "pro", name: "Kraken Pro", crypto: { pct: 0.8 }, note: "Ordre au marché (taker) 0,80 % ; ordre à cours limité (maker) 0,40 % ; dégressif selon le volume." },
    ],
  },
  {
    id: "coinbase", kind: "crypto", name: "Coinbase", checked: "2026-12-15",
    source: "https://syskb.com/frais-crypto-cout-reel-achat/",
    offers: [
      { id: "simple", name: "Achat simple", crypto: { pct: 1.49 }, note: "1,49 % à 3,99 % selon le moyen de paiement : le coût exact s'affiche avant validation." },
      { id: "advanced", name: "Coinbase Advanced", crypto: { pct: 0.6 }, note: "Ordre au marché (taker) 0,60 % ; ordre à cours limité (maker) 0,40 %." },
    ],
  },
  {
    id: "bitpanda", kind: "crypto", name: "Bitpanda", checked: "2026-12-15",
    source: "https://www.grainedinvestisseur.com/comparatif-plateformes-crypto-monnaie/",
    offers: [
      { id: "simple", name: "Achat simple", crypto: { pct: 1.49, symbolPct: { "BTC-USD": 0.99, "BTC-EUR": 0.99 } }, note: "0,99 % sur le bitcoin, 1,49 % sur les autres cryptos, jusqu'à 2,49 % sur les plus petites." },
      { id: "fusion", name: "Bitpanda Fusion", crypto: { pct: 0.25 }, note: "Premier palier, jusqu'à 100 000 € échangés sur 30 jours." },
    ],
  },
  {
    id: "revolut", kind: "crypto", name: "Revolut", checked: "2026-12-15",
    source: "https://www.grainedinvestisseur.com/comparatif-plateformes-crypto-monnaie/",
    offers: [
      { id: "standard", name: "Standard / Plus", crypto: { pct: 1.49, min: 0.99 }, note: "Minimum de 0,99 € à 2,99 € par échange selon le montant." },
      { id: "premium", name: "Premium / Metal", crypto: { pct: 0.99 } },
      { id: "ultra", name: "Ultra", crypto: { pct: 0.49 } },
      { id: "x", name: "Revolut X", crypto: { pct: 0.09 }, note: "Ordre au marché (taker) 0,09 % ; ordre à cours limité (maker) 0 %." },
    ],
  },
  {
    id: "bitstack", kind: "crypto", name: "Bitstack", checked: "2026-12-15",
    source: "https://www.grainedinvestisseur.com/comparatif-plateformes-crypto-monnaie/",
    offers: [{ id: "standard", name: "Standard", crypto: { pct: 1.5 }, note: "Dégressif selon les achats des 30 derniers jours : 1,50 % sous 250 €, 1,25 % jusqu'à 1 000 €, 1 % au-delà ; +0,70 % par carte." }],
  },
  {
    id: "coinhouse", kind: "crypto", name: "Coinhouse", checked: "2026-12-15",
    source: "https://www.grainedinvestisseur.com/comparatif-plateformes-crypto-monnaie/",
    offers: [{ id: "standard", name: "Achat simple", crypto: { pct: 0.99, add: 0.12 }, note: "Par carte bancaire : 1,99 % + 0,12 €." }],
  },
  {
    id: "paymium", kind: "crypto", name: "Paymium", checked: "2026-12-15",
    source: "https://www.grainedinvestisseur.com/comparatif-plateformes-crypto-monnaie/",
    offers: [
      { id: "simple", name: "Achat simple", crypto: { pct: 1.49 } },
      { id: "advanced", name: "Mode avancé", crypto: { pct: 0.6 }, note: "Ordre au marché (taker) 0,60 % ; à cours limité (maker) 0,40 %." },
    ],
  },
];

export const MARKETS = { eu: "Euronext · Paris, Amsterdam, Bruxelles (ex. LVMH, CW8)", us: "US · NYSE, Nasdaq (ex. Apple, NVIDIA)", crypto: "Crypto · achat de cryptomonnaie (ex. bitcoin)" };

export const findBroker = (id) => BROKERS.find((b) => b.id === id) ?? null;
export function findOffer(key) {
  if (!key) return null;
  const [b, o] = String(key).split(":");
  const broker = findBroker(b);
  const offer = broker?.offers.find((x) => x.id === o);
  return offer ? { broker, offer } : null;
}

// Frais d'un ordre selon la grille, ou null si la grille ne permet pas de le calculer
export function computeFee(offerKey, market, amount, accountType, symbol) {
  const found = findOffer(offerKey);
  const rule = found?.offer[market];
  if (!rule || !(amount > 0)) return null;
  let fee = null;
  if (rule.fixed != null) fee = rule.fixed;
  else {
    const tier = (rule.tiers ?? []).find((t) => amount <= t.upTo);
    if (tier) fee = tier.fee;
    else {
      const pct = rule.symbolPct?.[String(symbol || "").toUpperCase()] ?? rule.pct;
      if (pct != null) fee = Math.max((amount * pct) / 100, rule.min ?? 0) + (rule.add ?? 0);
    }
  }
  if (fee == null) return null;
  if (accountType === "pea") fee = Math.min(fee, amount * 0.005);
  return Math.round(fee * 100) / 100;
}

// Résumé lisible d'une grille, ex. « 1,99 € jusqu'à 500 €, puis 0,6 % »
export function describeRule(rule) {
  if (!rule) return "";
  const eur = (v) => v.toLocaleString("fr-FR", { minimumFractionDigits: v % 1 ? 2 : 0, maximumFractionDigits: 2 }) + " €";
  if (rule.fixed != null) return `${eur(rule.fixed)} par ordre`;
  const parts = (rule.tiers ?? []).map((t) => `${eur(t.fee)} jusqu'à ${eur(t.upTo)}`);
  if (rule.pct != null) parts.push(`${parts.length ? "puis " : ""}${rule.pct.toLocaleString("fr-FR")} %${rule.add ? ` + ${eur(rule.add)}` : ""}${rule.min ? ` (minimum ${eur(rule.min)})` : ""}`);
  else if (parts.length) parts.push("au-delà : à saisir");
  return parts.join(", ");
}

// Marché d'un symbole Yahoo, pour appliquer la bonne grille de courtage
export function marketOf(symbol, type) {
  const s = String(symbol || "").toUpperCase();
  if (!s) return null;
  if (type === "crypto") return "crypto";
  if (!["action", "etf", "obligation", "autre"].includes(type)) return null;
  if (/\.(PA|AS|BR|LS|IR)$/.test(s)) return "eu";
  if (/^[A-Z]{1,5}(\.[AB])?$/.test(s)) return "us";
  return null;
}

// Éligibilité au PEA (estimation) : titres de sociétés ayant leur siège dans l'Union européenne
// ou l'Espace économique européen, et ETF « éligibles PEA » (souvent domiciliés en France ou au
// Luxembourg, même s'ils répliquent le S&P 500). Crypto, obligations et actions US : non.
const EEA = "AT BE BG CY CZ DE DK EE ES FI FR GR HR HU IE IS IT LI LT LU LV MT NL NO PL PT RO SE SI SK".split(" ");
export function peaWarning(asset) {
  const t = asset.asset_type, isin = String(asset.isin || "").toUpperCase();
  if (t === "crypto") return "Les cryptos ne peuvent pas être détenues dans un PEA.";
  if (t === "obligation") return "Les obligations ne sont pas éligibles au PEA.";
  if (isin.length === 12 && !EEA.includes(isin.slice(0, 2))) return `Ce titre (ISIN ${isin.slice(0, 2)}…) n'est pas européen : il n'est en principe pas éligible au PEA. Utilise plutôt un compte-titres.`;
  if (!isin && marketOf(asset.symbol, t) === "us") return "Les actions américaines ne sont pas éligibles au PEA. Pour investir sur les États-Unis dans un PEA, prends un ETF « éligible PEA » (ex. ESE.PA, S&P 500).";
  return null;
}
