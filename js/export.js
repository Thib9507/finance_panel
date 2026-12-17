// Export Excel : « photo » de toutes les données du compte à un instant donné (portefeuille avec
// les cours du moment, groupes, comptes, mouvements, impôts par année, budget).
import { makeXlsx } from "./xlsx.js";
import { loadPortfolio } from "./market.js";
import { ACCOUNT_TYPES, yearSummary, entryGain, entryFees } from "./accounts.js";
import { findOffer, MARKETS } from "./brokers.js";
import { monthly } from "./pages/budget.js";
import { today } from "./util.js";
import { applyOrders, enrichEntries } from "./positions.js";
import { VERSION } from "./version.js";
import { CONFIG } from "./config.js";

export const ASSET_TYPES = { action: "Action", etf: "ETF / fonds", crypto: "Crypto", obligation: "Obligation", autre: "Autre", matiere: "Matière première", devise: "Devise" };
export const KINDS = { order: "Ordre", fee: "Frais", withdrawal: "Retrait", tax: "Impôt payé", deposit: "Versement", dividend: "Dividende" };
export const BUDGET_KINDS = { income: "Revenu", subscription: "Abonnement", expense: "Charge" };
export const FREQ = { weekly: "Hebdomadaire", monthly: "Mensuel", quarterly: "Trimestriel", yearly: "Annuel" };
const r2 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);

export async function buildExport(backend) {
  const [groups, rawAssets, accounts, rawEntries, budget] = await Promise.all([
    backend.listGroups(), backend.listAssets(), backend.listAccounts(), backend.listAccountEntries(), backend.listBudget(),
  ]);
  // Positions recalculées à partir des ordres (comme dans l'application)
  const assets = applyOrders(rawAssets, rawEntries);
  const entries = enrichEntries(rawEntries, rawAssets);
  let prices = null;
  try { prices = await loadPortfolio(backend, assets, "1mo"); } catch { /* export sans cours plutôt que rien */ }
  const info = (a) => prices?.assets.get(a.id);
  const accName = (id) => accounts.find((c) => c.id === id)?.name ?? "";
  const B = CONFIG.BASE_CURRENCY;

  // ---------- Portefeuille ----------
  let tv = 0, tc = 0;
  const pRows = assets.map((a) => {
    const p = info(a), pl = p?.value != null && p.cost != null ? p.value - p.cost : null;
    if (p?.value != null) tv += p.value;
    if (p?.cost != null) tc += p.cost;
    return [a.name, a.symbol ?? "Sans cotation", a.isin ?? "", ASSET_TYPES[a.asset_type] ?? a.asset_type, accName(a.account_id),
      a.group_ids.map((g) => groups.find((x) => x.id === g)?.name).filter(Boolean).join(", "),
      p?.quantityNow ?? a.quantity, a.currency, a.unit_price, Number(a.purchase_fees) || 0, a.purchase_date,
      p?.price ?? null, r2(p?.cost), r2(p?.value), r2(pl), p?.cost ? pl / p.cost : null,
      a.ter ?? null, a.staking_apy ?? null, a.staking_since ?? null, a.notes ?? "", a.quantity];
  });
  const portfolio = {
    name: "Portefeuille",
    columns: [
      { header: "Actif", width: 28 }, { header: "Symbole", width: 12 }, { header: "ISIN", width: 15 }, { header: "Type", width: 12 },
      { header: "Compte", width: 20 }, { header: "Groupes", width: 20 }, { header: "Quantité", type: "num", width: 12 },
      { header: "Devise", width: 8 }, { header: "Prix d'achat unitaire (devise)", type: "num", width: 16 },
      { header: "Frais d'achat (devise)", type: "num", width: 14 }, { header: "Date d'achat", type: "date", width: 12 },
      { header: "Cours actuel (devise)", type: "num", width: 14 }, { header: `Coût de revient (${B})`, type: "eur", width: 16 },
      { header: `Valeur actuelle (${B})`, type: "eur", width: 16 }, { header: `Plus-value (${B})`, type: "eur", width: 15 },
      { header: "Plus-value (%)", type: "pct", width: 12 }, { header: "TER (%/an)", type: "num", width: 10 },
      { header: "Staking (%/an)", type: "num", width: 12 }, { header: "Staking depuis", type: "date", width: 12 }, { header: "Notes", width: 30 },
      { header: "Quantité hors staking", type: "num", width: 12 },
    ],
    rows: pRows,
    total: pRows.length ? ["Total", "", "", "", "", "", "", "", "", "", "", "", r2(tc), r2(tv), r2(tv - tc), tc ? (tv - tc) / tc : null, "", "", "", "", ""] : null,
  };

  // ---------- Groupes ----------
  const groupSheet = {
    name: "Groupes",
    columns: [{ header: "Groupe", width: 24 }, { header: "Nombre d'actifs", type: "num", width: 14 }, { header: `Coût de revient (${B})`, type: "eur", width: 18 },
      { header: `Valeur actuelle (${B})`, type: "eur", width: 18 }, { header: `Plus-value (${B})`, type: "eur", width: 16 }, { header: "Actifs", width: 50 }],
    rows: groups.map((g) => {
      const list = assets.filter((a) => a.group_ids.includes(g.id));
      const v = list.reduce((s, a) => s + (info(a)?.value ?? 0), 0), c = list.reduce((s, a) => s + (info(a)?.cost ?? 0), 0);
      return [g.name, list.length, r2(c), r2(v), r2(v - c), list.map((a) => a.name).join(", ")];
    }),
  };

  // ---------- Comptes ----------
  const accSheet = {
    name: "Comptes",
    columns: [{ header: "Compte", width: 24 }, { header: "Type", width: 16 }, { header: "Établissement", width: 24 }, { header: "Offre", width: 18 },
      { header: "Ouverture", type: "date", width: 12 }, { header: "Taux d'impôt personnalisé (%)", type: "num", width: 16 }, { header: "Notes", width: 30 }],
    rows: accounts.map((c) => { const f = findOffer(c.broker_offer); return [c.name, ACCOUNT_TYPES[c.account_type]?.long ?? c.account_type, f?.broker.name ?? c.broker ?? "", f?.offer.name ?? "", c.opened_on, c.tax_rate, c.notes ?? ""]; }),
  };
  const entSheet = {
    name: "Mouvements",
    columns: [{ header: "Compte", width: 22 }, { header: "Date", type: "date", width: 12 }, { header: "Type", width: 12 }, { header: "Sens", width: 8 },
      { header: "Libellé", width: 28 }, { header: "Marché", width: 12 }, { header: `Montant (${B})`, type: "eur", width: 14 }, { header: `Frais (${B})`, type: "eur", width: 12 },
      { header: `Prix de revient (${B})`, type: "eur", width: 16 }, { header: `Plus-value (${B})`, type: "eur", width: 14 }, { header: "Catégorie", width: 18 },
      { header: "Année d'imposition", type: "num", width: 12 }, { header: "Actif", width: 24 }, { header: "Symbole", width: 12 },
      { header: "Quantité", type: "num", width: 12 }, { header: "Prix unitaire (devise)", type: "num", width: 14 }, { header: "Notes", width: 30 }],
    rows: entries.slice().sort((a, b) => (a.entry_date || "").localeCompare(b.entry_date || "")).map((e) => {
      const acc = accounts.find((c) => c.id === e.account_id);
      const linked = e.asset_id ? assets.find((a) => a.id === e.asset_id) : null;
      return [acc?.name ?? "", e.entry_date, KINDS[e.kind] ?? e.kind, e.side === "buy" ? "Achat" : e.side === "sell" ? "Vente" : "",
        e.label ?? "", e.market ? (MARKETS[e.market]?.split(" ·")[0] ?? "Autre") : "", e.amount, entryFees(e) || null,
        e.cost_basis, acc ? r2(entryGain(acc, e)) : null, e.category ?? "", e.tax_year,
        linked?.name ?? "", linked?.symbol ?? "", e.quantity ?? null, e.price ?? null, e.notes ?? ""];
    }),
  };
  const taxSheet = {
    name: "Impôts par année",
    columns: [{ header: "Compte", width: 22 }, { header: "Année", type: "num", width: 8 }, { header: `Frais payés (${B})`, type: "eur", width: 14 },
      { header: `Gains (${B})`, type: "eur", width: 13 }, { header: `Pertes (${B})`, type: "eur", width: 13 }, { header: `Net imposable (${B})`, type: "eur", width: 15 },
      { header: `Dividendes (${B})`, type: "eur", width: 13 }, { header: `Versements (${B})`, type: "eur", width: 13 },
      { header: `Impôt estimé (${B})`, type: "eur", width: 15 }, { header: `Impôt payé (${B})`, type: "eur", width: 14 }],
    rows: accounts.flatMap((c) => Object.entries(yearSummary(c, entries)).sort((a, b) => a[0] - b[0])
      .map(([y, r]) => [c.name, +y, r2(r.fees), r2(r.gains), r2(r.losses), r2(r.net), r2(r.dividends), r2(r.deposits), r2(r.tax), r2(r.paid)])),
  };

  // ---------- Budget ----------
  const budSheet = {
    name: "Budget",
    columns: [{ header: "Type", width: 12 }, { header: "Libellé", width: 26 }, { header: "Catégorie", width: 16 }, { header: `Montant (${B})`, type: "eur", width: 13 },
      { header: "Fréquence", width: 13 }, { header: `Par mois (${B})`, type: "eur", width: 13 }, { header: "Début", type: "date", width: 12 },
      { header: "Fin", type: "date", width: 12 }, { header: "Actif", width: 8 }, { header: "Notes", width: 30 }],
    rows: budget.map((b) => [BUDGET_KINDS[b.kind] ?? b.kind, b.label, b.category, b.amount, FREQ[b.frequency] ?? b.frequency, r2(monthly(b)), b.start_date, b.end_date, b.active ? "Oui" : "Non", b.notes ?? ""]),
  };

  const errs = prices ? Object.keys(prices.errors) : null;
  const about = {
    name: "À propos",
    columns: [{ header: "Information", width: 30 }, { header: "Valeur", width: 70 }],
    rows: [
      ["Export du", today()],
      ["Heure", new Date().toLocaleTimeString("fr-FR")],
      ["Compte", backend.getUser()?.email ?? ""],
      ["Version de l'application", VERSION],
      ["Mode", backend.mode === "demo" ? "Démo (cours simulés)" : "Réel"],
      ["Cours", prices ? `Dernier cours connu de chaque actif${errs.length ? ` ; indisponibles : ${errs.join(", ")}` : ""}` : "Cours indisponibles au moment de l'export : valeurs vides"],
      ["Impôts", "Estimations (voir la page Comptes), pas un calcul officiel"],
      ["Restauration", "Ce fichier peut être réimporté tel quel : Paramètres → Importer un fichier Excel"],
    ],
  };
  about.columns[1].type = "text";
  about.rows[0][1] = new Date().toLocaleDateString("fr-FR");

  return makeXlsx([portfolio, groupSheet, accSheet, entSheet, taxSheet, budSheet, about]);
}

// Enregistre le fichier : lien de téléchargement classique, ou capacité « downloads » quand
// l'application tourne dans un artefact Claude (les téléchargements directs y sont bloqués).
export async function downloadExport(backend) {
  const blob = await buildExport(backend);
  const filename = `panel-finance-${today()}.xlsx`;
  const dl = window.claude?.use ? await window.claude.use("downloads").catch(() => null) : null;
  if (dl) { await dl.save({ filename, data: blob }); return filename; }
  const url = URL.createObjectURL(blob);
  const a = Object.assign(document.createElement("a"), { href: url, download: filename });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return filename;
}
