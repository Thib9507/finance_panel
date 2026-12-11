// Calculs de portefeuille à partir des historiques de cours :
// conversion en devise de base, alignement des dates, agrégation par groupe et total.
import { CONFIG } from "./config.js";
import { ymd, parseYmd, today } from "./util.js";

// Quantité détenue à une date (YYYY-MM-DD) : pour un actif en staking, la quantité saisie
// grossit des récompenses estimées (APY composé quotidiennement) depuis staking_since.
export function quantityAt(a, day = today()) {
  const apy = Number(a.staking_apy);
  if (!apy || !a.staking_since || day <= a.staking_since) return a.quantity;
  const days = Math.round((parseYmd(day) - parseYmd(a.staking_since)) / 86400000);
  return a.quantity * Math.pow(1 + apy / 100 / 365, days);
}
export const isStaking = (a) => Number(a.staking_apy) > 0 && !!a.staking_since;

const BASE = CONFIG.BASE_CURRENCY;
const fxSymbol = (cur) => `${cur}${BASE}=X`;

// Valeur la plus récente <= t (séries triées) : remplissage vers l'avant
function forwardFill(points, days) {
  const map = new Map(points.map(([t, v]) => [ymd(new Date(t)), v]));
  const out = [];
  let last = null;
  let started = false;
  for (const d of days) {
    if (map.has(d)) { last = map.get(d); started = true; }
    out.push(started ? last : null);
  }
  return out;
}

/**
 * Charge les historiques et calcule les séries de valeur (devise de base).
 * Retourne { days, assets: Map(id -> {values, price, currency, fx, value, cost, change}), errors }
 */
export async function loadPortfolio(backend, assets, range) {
  const quoted = assets.filter((a) => a.symbol);
  const symbols = [...new Set(quoted.map((a) => a.symbol))];
  const hist = symbols.length ? await backend.history(symbols, range) : { series: {}, errors: {} };
  const errors = { ...(hist.errors ?? {}) };

  // Devises à convertir
  const curOf = (a) => (a.symbol && hist.series[a.symbol]?.currency) || a.currency || BASE;
  const currencies = [...new Set(assets.map(curOf))].filter((c) => c !== BASE);
  const fxHist = currencies.length ? await backend.history(currencies.map(fxSymbol), range) : { series: {}, errors: {} };
  Object.assign(errors, fxHist.errors ?? {});

  // Axe des dates : union des jours de cotation
  const daySet = new Set();
  for (const s of Object.values(hist.series)) for (const [t] of s.points) daySet.add(ymd(new Date(t)));
  if (!daySet.size) { const d = new Date(); for (let i = 30; i >= 0; i--) { const x = new Date(d); x.setDate(d.getDate() - i); daySet.add(ymd(x)); } }
  const days = [...daySet].sort();

  const fxSeries = {};
  for (const c of currencies) {
    const s = fxHist.series[fxSymbol(c)];
    fxSeries[c] = s ? forwardFill(s.points, days) : null;
  }

  const result = new Map();
  for (const a of assets) {
    const cur = curOf(a);
    const fx = cur === BASE ? days.map(() => 1) : fxSeries[cur];
    let prices;
    if (a.symbol) {
      const s = hist.series[a.symbol];
      prices = s ? forwardFill(s.points, days) : days.map(() => null);
    } else {
      const p = a.manual_price ?? a.unit_price;
      prices = days.map(() => p);
    }
    const qty = days.map((d) => quantityAt(a, d));
    const values = prices.map((p, i) => (p == null || !fx || fx[i] == null ? null : p * qty[i] * fx[i]));
    const lastIdx = lastIndex(values);
    const firstIdx = values.findIndex((v) => v != null);
    const price = lastIdx >= 0 ? prices[lastIdx] : null;
    const fxNow = fx && lastIdx >= 0 ? fx[lastIdx] : null;
    const value = lastIdx >= 0 ? values[lastIdx] : null;
    const prevIdx = lastIndex(values, lastIdx - 1);
    result.set(a.id, {
      values, price, currency: cur, fx: fxNow, value, quantityNow: quantityAt(a),
      // coût de revient = prix d'achat × quantité + frais d'achat (devise de l'actif)
      cost: fxNow != null ? (a.unit_price * a.quantity + (Number(a.purchase_fees) || 0)) * fxNow : null,
      fees: fxNow != null ? (Number(a.purchase_fees) || 0) * fxNow : null,
      // frais de gestion annuels (TER) : déjà inclus dans le cours d'un ETF, affichés pour info
      terYear: Number(a.ter) > 0 && value != null ? value * Number(a.ter) / 100 : 0,
      dayChange: prevIdx >= 0 && values[prevIdx] ? (value / values[prevIdx] - 1) * 100 : null,
      periodChange: firstIdx >= 0 && values[firstIdx] ? (value / values[firstIdx] - 1) * 100 : null,
      missing: a.symbol && !hist.series[a.symbol],
    });
  }
  return { days, assets: result, errors };
}

function lastIndex(arr, from = arr.length - 1) {
  for (let i = from; i >= 0; i--) if (arr[i] != null) return i;
  return -1;
}

// Somme point par point ; null si un des membres n'a pas encore de cours ce jour-là
export function sumSeries(list, length) {
  if (!list.length) return Array(length).fill(null);
  return Array.from({ length }, (_, i) => {
    let s = 0;
    for (const v of list) { if (v[i] == null) return null; s += v[i]; }
    return s;
  });
}

export function toPerformance(values) {
  const base = values.find((v) => v != null && v !== 0);
  return values.map((v) => (v == null || base == null ? null : (v / base - 1) * 100));
}

export function seriesStats(values) {
  const first = values.find((v) => v != null);
  const last = values[lastIndex(values)];
  return { first, last, change: first ? (last / first - 1) * 100 : null, delta: first != null && last != null ? last - first : null };
}
