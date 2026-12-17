// Positions calculées à partir des ordres : un actif relié à des ordres (account_entries de type
// "order" avec asset_id) voit sa quantité, son prix de revient et ses frais recalculés.
//
// Méthode du prix moyen pondéré (PMP, celle de l'administration fiscale française) :
//   achat : coût += montant + frais ; quantité += q
//   vente : coût de revient des titres vendus = coût × q / quantité ; le PRU ne change pas.
// Chaque ordre porte `quantity`, `price` (devise de l'actif), `amount` et `fees` (en euros).
// Un actif sans ordre garde ses champs saisis à la main (quantity, unit_price, purchase_fees).
import { parseYmd, today } from "./util.js";

const byDate = (a, b) => (a.entry_date || "").localeCompare(b.entry_date || "") || (a.created_at || "").localeCompare(b.created_at || "");
export const isLinkedOrder = (e) => e.kind === "order" && e.asset_id && Number(e.quantity) > 0;

// Rejoue les ordres d'un actif. Retourne l'état final et, pour chaque vente, son coût de revient.
export function replay(orders, currency) {
  let qty = 0, costCur = 0, feesCur = 0, costEur = 0;
  const steps = [], sellCost = new Map();
  for (const e of orders.slice().sort(byDate)) {
    const q = Number(e.quantity), eur = Number(e.amount) || 0, fees = Number(e.fees) || 0;
    // frais convertis dans la devise de l'actif avec le taux implicite de l'ordre
    const rate = currency === "EUR" || !eur ? 1 : (q * Number(e.price)) / eur;
    if (e.side === "sell") {
      const part = qty > 0 ? Math.min(1, q / qty) : 0;
      sellCost.set(e.id, Math.round(costEur * part * 100) / 100);
      costCur -= costCur * part; feesCur -= feesCur * part; costEur -= costEur * part;
      qty = Math.max(0, qty - q);
    } else {
      costCur += q * Number(e.price) + fees * rate;
      feesCur += fees * rate;
      costEur += eur + fees;
      qty += q;
    }
    if (qty < 1e-9) { qty = 0; costCur = feesCur = costEur = 0; }
    steps.push([e.entry_date, qty]);
  }
  return { qty, costCur, feesCur, costEur, steps, sellCost };
}

// Actifs enrichis : quantité, unit_price (PRU hors frais), purchase_fees, purchase_date (1er achat),
// _steps (quantité après chaque ordre), _orders, _invested (coût en €), _realized (plus-values réalisées)
export function applyOrders(assets, entries) {
  const byAsset = new Map();
  for (const e of entries) if (isLinkedOrder(e)) (byAsset.get(e.asset_id) ?? byAsset.set(e.asset_id, []).get(e.asset_id)).push(e);
  return assets.map((a) => {
    const orders = byAsset.get(a.id);
    if (!orders) return { ...a, _raw: a };
    const r = replay(orders, a.currency);
    let realized = 0;
    for (const e of orders) if (e.side === "sell") realized += (Number(e.amount) || 0) - (Number(e.fees) || 0) - (r.sellCost.get(e.id) ?? 0);
    const firstBuy = orders.filter((e) => e.side !== "sell").sort(byDate)[0];
    return {
      ...a,
      quantity: r.qty,
      unit_price: r.qty ? (r.costCur - r.feesCur) / r.qty : 0,
      purchase_fees: Math.round(r.feesCur * 100) / 100,
      purchase_date: firstBuy?.entry_date ?? a.purchase_date,
      _orders: orders.slice().sort(byDate),
      _steps: r.steps,
      _invested: r.costEur,
      _realized: Math.round(realized * 100) / 100,
      _raw: a,
    };
  });
}

// Mouvements enrichis : le coût de revient des ventes reliées à un actif est toujours recalculé
// (une modification d'un achat antérieur se répercute donc sur la plus-value et l'impôt).
export function enrichEntries(entries, assets) {
  const cost = new Map();
  const byAsset = new Map();
  for (const e of entries) if (isLinkedOrder(e)) (byAsset.get(e.asset_id) ?? byAsset.set(e.asset_id, []).get(e.asset_id)).push(e);
  for (const [id, orders] of byAsset) {
    const cur = assets.find((a) => a.id === id)?.currency ?? "EUR";
    for (const [k, v] of replay(orders, cur).sellCost) cost.set(k, v);
  }
  return entries.map((e) => (cost.has(e.id) ? { ...e, cost_basis: cost.get(e.id) } : e));
}

// Quantité détenue à une date d'après les ordres (null = actif sans ordre)
export function ordersQtyAt(a, day) {
  if (!a._steps) return null;
  let q = 0;
  for (const [d, v] of a._steps) { if (d <= day) q = v; else break; }
  return q;
}

// Quantité disponible à une date, pour vérifier une vente
export function availableAt(orders, day, currency, excludeId) {
  const r = replay(orders.filter((e) => e.id !== excludeId && (e.entry_date || "") <= day), currency);
  return r.qty;
}

export const yearsHeld = (from, to) => (from ? (parseYmd(to) - parseYmd(from)) / 31557600000 : null);

// Ligne d'actif telle qu'en base (sans les champs recalculés), pour l'enregistrer
export function rawAsset(a) {
  const src = a._raw ?? a;
  return Object.fromEntries(Object.entries(src).filter(([k]) => !k.startsWith("_")));
}

// Un actif saisi à la main (sans ordre) qui a une quantité : sa position sert de premier achat
// quand on passe le premier ordre dessus. fx = taux de change actuel (devise -> euro).
export function legacyBuy(a, accountId, fx = 1) {
  const raw = a._raw ?? a;
  if (a._orders || !(Number(raw.quantity) > 0)) return null;
  const q = Number(raw.quantity), pu = Number(raw.unit_price) || 0;
  return {
    account_id: accountId, kind: "order", side: "buy", asset_id: a.id,
    entry_date: raw.purchase_date || today(),
    label: raw.name, quantity: q, price: pu,
    amount: Math.round(q * pu * fx * 100) / 100,
    fees: Math.round((Number(raw.purchase_fees) || 0) * fx * 100) / 100,
    market: null, cost_basis: null, gain: null, category: null, tax_year: null,
    notes: "Position saisie avant le suivi des ordres",
  };
}
